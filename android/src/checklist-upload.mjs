import {completeCardTaskReceipt, prepareCardTaskBatch, readCardTaskEntry, sameCardTaskReservation} from '@nextspace/core/card-tasks.mjs'
import {promoteNativeIdentities, projectNativeIdentities} from '@nextspace/core/identity.mjs'
import {createPlannerWorkspace} from '@nextspace/core/planner.mjs'
import {prepareDurableEdit, runDurableEdit} from './durable-edits.mjs'
import {problem} from './foundation.mjs'

export function prepareChecklistUpload(card, cardKey, entry, collection, account, accountKey, generation) {
  const {receipt,tags}=entry
  if (!receipt.checklist || receipt.taskIdentityKey || card.identity?.key!==cardKey || !card.remote?.boardId || !card.remote?.stackId || !card.remote?.nativeId)
    throw problem('Reopen this Deck checklist before creating its tasks.','VALIDATION')
  const {id,source,kind,identity}=card
  const {boardId,stackId,nativeId}=card.remote
  const target={id,source,kind,identity,remote:{boardId,stackId,nativeId}}
  const {collectionId,title,description,start,due,completed,requestId}=receipt
  const upload=prepareDurableEdit({id:requestId,operation:'createTask',input:{collectionId,title,description,start,due,completed,tags},
    collection,serverUrl:account.serverUrl,accountKey})
  return {...upload,checklist:{card:target,entry,...(generation?{generation}:{})}}
}

const conflict=message=>problem(message,'CONFLICT')
const stableId=()=>{throw conflict('The native identity of the checklist item could not be resolved.')}

export function checklistFailure(error) {
  const code=error?.code??'CONFLICT'
  const transient=['NETWORK','TIMEOUT','NEXTCLOUD','RATE_LIMIT','CANCELLED','AUTH','CACHE_WRITE','CACHE_READ','PLANNER_RECONCILE','PLANNER_WRITE_CHANGED','PLANNER_READ_CHANGED'].includes(code)
    || error?.status>=500 || error?.status===429 || error?.status===412
  return {status:transient?'waiting':'review',code}
}

async function plannerCall(run) {
  try { return await run() }
  catch (error) {
    // Folder reads can race a collaborator and conditional writes can lose
    // their ETag. Immutable checklist/draft conflicts are checked separately.
    if(error?.code==='CONFLICT' || error?.status===412) throw problem('Planner versions changed. Retrying the checklist.','PLANNER_WRITE_CHANGED')
    throw error
  }
}

/** Each row owns its native request. The graph, identities and card property are
 * shared documents; publish each only once per bounded set of same-card claims. */
export async function deliverChecklistUploads({rows,accountKey,folder,verifyCard}) {
  const first=rows[0].entry.checklist
  const {card}=first
  const outcomes=new Map(),confirmed=new Map()
  const generations=new Set()
  for(const {entry,stage,client} of rows){
    const {entry:request,generation,card:target}=entry.checklist
    const {receipt}=request
    if(!receipt.checklist || receipt.requestId!==entry.id || receipt.collectionId!==entry.collection.id ||
       entry.accountKey!==accountKey || target.identity?.key!==card.identity?.key ||
       target.remote.boardId!==card.remote.boardId || target.remote.nativeId!==card.remote.nativeId || target.remote.stackId!==card.remote.stackId)
      throw problem('Invalid saved checklist selection.','VALIDATION')
    const expected=prepareChecklistUpload(target,card.identity.key,request,entry.collection,client,accountKey,generation)
    const fields=Object.keys(expected.input)
    if(Object.keys(entry.input).length!==fields.length || fields.some(key=>JSON.stringify(entry.input[key])!==JSON.stringify(expected.input[key])) || entry.href!==expected.href)
      throw problem('The saved native task differs from its checklist reservation.','VALIDATION')
    if(stage?.generation)generations.add(stage.generation)
    if(generation)generations.add(generation)
  }
  if(generations.size>1)throw conflict('The selected tasks belong to different planner generations.')
  await verifyCard(card)
  if(generations.size)folder.setCheckpoint({generation:[...generations][0]})
  let read=await plannerCall(()=>folder.readWorkspace())
  const local=read.workspace??createPlannerWorkspace()
  const {workspace:initial,records:[parent]}=projectNativeIdentities(local,[card],stableId)
  let reserved=initial
  for(const {entry,stage} of rows) {
    try {
      const request=entry.checklist.entry
      if(stage&&!readCardTaskEntry(reserved,parent.id,request.key))throw conflict('The confirmed checklist reservation was removed.')
      const next=await prepareCardTaskBatch({workspace:reserved,records:[parent]},parent.id,[request])
      if(next.added)reserved=next.workspace
    }catch(error){outcomes.set(entry.id,checklistFailure(error))}
  }
  if(reserved!==initial) {
    const promoted=promoteNativeIdentities(reserved,[parent],stableId)
    read=await plannerCall(()=>folder.writeWorkspace(promoted.workspace,read.etag))
  }
  if(outcomes.size===rows.length)return outcomes
  const checkpoint=folder.checkpointValue()
  if(!checkpoint?.generation)throw conflict('The selected planner folder could not be verified.')
  folder.setCheckpoint(checkpoint)
  for(const {entry,stage,saveStage,client,mayHaveSent,wasSent} of rows) {
    if(outcomes.has(entry.id))continue
    try {
      const request=entry.checklist.entry,saved=readCardTaskEntry(read.workspace,parent.id,request.key)
      if(!saved||!sameCardTaskReservation(saved,request))throw conflict('The server checklist reservation changed.')
      if(!stage)await saveStage({generation:checkpoint.generation,phase:'reserved'})
      let result
      if(stage?.phase==='created'||stage?.phase==='publishing'||saved.receipt.taskIdentityKey){
        const found=await client.readCreatedTask(entry.input,entry.collection)
        result={status:'confirmed',record:found.record,collection:entry.collection}
      }else{
        result=await runDurableEdit({entry,accountKey,mayHaveSent,client,wasSent})
        if(result.status==='waiting' && wasSent() && ['NETWORK','TIMEOUT','UNAVAILABLE'].includes(result.code)) {
          // One read-only probe can settle a lost response before publishing all
          // sibling links together. An inconclusive probe preserves the retry.
          try {
            const found=await client.readCreatedTask(entry.input,entry.collection)
            result={status:'confirmed',record:found.record,collection:entry.collection}
          } catch { /* A later scheduled attempt verifies the deterministic ID. */ }
        }
        if(result.status==='confirmed')await saveStage({generation:checkpoint.generation,phase:'created'})
      }
      if(result.status==='confirmed')confirmed.set(entry.id,result)
      else outcomes.set(entry.id,result)
    }catch(error){outcomes.set(entry.id,checklistFailure(error))}
  }
  if(!confirmed.size)return outcomes

  // Resolve concurrent unlinks, deletions, remaps and graph changes against the
  // current remote versions after native delivery, before publishing this group.
  const latest=await plannerCall(()=>folder.readWorkspace())
  const projected=projectNativeIdentities(latest.workspace,[parent,...Array.from(confirmed.values(),item=>item.record)],stableId)
  const [currentCard,...tasks]=projected.records
  const taskForRow=new Map([...confirmed.keys()].map((id,index)=>[id,tasks[index]]))
  let completed=projected.workspace
  const promote=[currentCard]
  for(const {entry,stage,saveStage} of rows){
    if(!confirmed.has(entry.id))continue
    const task=taskForRow.get(entry.id)
    try {
      const result=completeCardTaskReceipt(completed,projected.records,currentCard.id,entry.checklist.entry,task)
      if(result.workspace!==completed){
        // New subtasks publish their parent and completed receipt in the same
        // document. Only an older queued dependency can be partly published
        // across two files and explicitly unlinked before recovery.
        if(!entry.checklist.entry.subtask) {
          const graphVersion=folder.last?.versions?.get('dependencies.json')
          if(stage?.phase==='publishing' && result.linked && graphVersion!==stage.graphVersion)
            throw conflict('The dependency graph changed during publication. Review the saved task and its link.')
          if(stage?.phase!=='publishing')await saveStage({generation:checkpoint.generation,phase:'publishing',graphVersion})
        }
        completed=result.workspace
        promote.push(task)
      }
    }catch(error){outcomes.set(entry.id,checklistFailure(error))}
  }
  let saved=latest
  if(completed!==projected.workspace){
    const final=promoteNativeIdentities(completed,promote,stableId)
    saved=await plannerCall(()=>folder.writeWorkspace(final.workspace,latest.etag))
  }
  for(const {entry} of rows){
    if(!confirmed.has(entry.id))continue
    const task=taskForRow.get(entry.id)
    if(outcomes.has(entry.id))continue
    const request=entry.checklist.entry,final=readCardTaskEntry(saved.workspace,currentCard.id,request.key)
    if(final?.receipt.taskIdentityKey!==task.identity.key || !sameCardTaskReservation(final,request))
      outcomes.set(entry.id,{status:'waiting',code:'PLANNER_WRITE_CHANGED'})
    else outcomes.set(entry.id,confirmed.get(entry.id))
  }
  return outcomes
}
