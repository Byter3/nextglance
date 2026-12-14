import {alignWorkspaceIdentities,mergeWorkspaces} from './workspace-merge.mjs'
import {equalSnapshot as equal} from './snapshot-equality.mjs'
const copy=value=>structuredClone(value)
const account=state=>JSON.stringify([state.connection.serverUrl,state.connection.username])

function share(previous,next){
  if(previous===next)return previous
  if(!previous||!next||typeof previous!=='object'||typeof next!=='object'||Array.isArray(previous)!==Array.isArray(next))return next
  if(equal(previous,next))return previous
  const keys=Object.keys(next),result=Array.isArray(next)?[]:{}
  for(const key of keys)result[key]=share(previous[key],next[key])
  return result
}
/** Keep unchanged UI objects stable so a sync timestamp does not repaint every view.
 * The returned tree shares unchanged branches; callers must treat snapshots as readonly. */
export function reuseUnchangedState(previous,next){
  const result={...next}
  for(const field of ['records','collections']){
    if(previous[field]===next[field])continue
    // Most native saves replace a single row in place. Index only on a reorder.
    let byId
    const items=next[field].map((item,i)=>{
      if(previous[field][i]?.id===item.id)return share(previous[field][i],item)
      byId??=new Map(previous[field].map(row=>[row.id,row]))
      return share(byId.get(item.id),item)
    })
    result[field]=items.length===previous[field].length&&items.every((item,index)=>item===previous[field][index])?previous[field]:items
  }
  for(const key of Object.keys(next))if(key!=='records'&&key!=='collections')result[key]=share(previous[key],next[key])
  return Object.keys(previous).length===Object.keys(result).length&&Object.keys(result).every(key=>Object.hasOwn(previous,key)&&result[key]===previous[key])?previous:result
}

function canonicalRecordIds(before,current,incoming) {
  const aliases=new Map(),key=identity=>JSON.stringify([identity.source,identity.key])
  for(const state of [before,current,incoming])for(const [id,target] of Object.entries(state.recordIdAliases||{}))if(typeof target==='string'&&target&&id!==target)aliases.set(id,target)
  const canonical=new Map(incoming.workspace.identities.map(identity=>[key(identity),identity.id]))
  const canonicalIds=new Set(canonical.values())
  // The registry also covers older bridge replies without an explicit alias map.
  for(const state of [before,current])for(const identity of state.workspace.identities){const target=canonical.get(key(identity));if(target&&target!==identity.id)aliases.set(identity.id,target)}
  const resolve=id=>{
    if(!aliases.has(id)||canonicalIds.has(id))return id
    let target=id;const seen=new Set()
    while(aliases.has(target)&&!canonicalIds.has(target)){if(seen.has(target))return id;seen.add(target);target=aliases.get(target)}
    return target
  }
  const record=value=>{
    const id=resolve(value.id)
    let result=id===value.id?value:{...value,id}
    for(const field of ['nativeDependencies','nativeDependents','nativeRelatedIds'])if(Array.isArray(value[field])){
      const normalized=[...new Set(value[field].map(resolve))]
      if(!equal(value[field],normalized))result={...result,[field]:normalized}
    }
    return result
  }
  return {resolve,record,aliases:Object.fromEntries([...aliases.keys()].map(id=>[id,resolve(id)]).filter(([id,target])=>id!==target))}
}

function recordMap(records,normalize,rank=(original,record)=>original.id===record.id?1:0) {
  const result=new Map(),ranks=new Map()
  for(const original of records){
    const record=normalize(original),score=rank(original,record)
    if(score<0)continue
    if(!result.has(record.id)||score>(ranks.get(record.id)||0)){result.set(record.id,record);ranks.set(record.id,score)}
  }
  return result
}

/** A late network response must not replace a newer local edit or editor draft. */
function sameRegistry(a,b){
  return a===b||a.length===b.length&&a.every((row,i)=>row.id===b[i].id&&row.source===b[i].source&&row.key===b[i].key)
}

// Same-order native snapshots can be reconciled in one pass. Any ambiguity
// (including an ID remap, duplicate or unnormalised edge) uses the full merge.
function alignedRows(before,current,incoming,protectedIds){
  const count=incoming.records.length,registry=incoming.workspace.identities
  if(count!==before.records.length||count!==current.records.length||
    [before,current,incoming].some(s=>Object.keys(s.recordIdAliases||{}).length||!sameRegistry(s.workspace.identities,registry))||
    incoming.statuses.some(s=>s.permissionDenied||s.revokedCollectionIds?.length))return
  const sources=new Map()
  for(const entry of registry){
    let keys=sources.get(entry.source)
    if(!keys)sources.set(entry.source,keys=new Set())
    if(keys.has(entry.key))return
    keys.add(entry.key)
  }
  const seen=new Set(),pending=new Set(protectedIds),rows=[]
  const duplicate=list=>Array.isArray(list)&&list.length>1&&new Set(list).size!==list.length
  for(let i=0;i<count;i++){
    const row=incoming.records[i],live=current.records[i],base=before.records[i]
    if(row.id!==base.id||row.id!==live.id||seen.has(row.id))return
    seen.add(row.id)
    if(duplicate(row.nativeDependencies)||duplicate(row.nativeDependents)||duplicate(row.nativeRelatedIds)||
       duplicate(live.nativeDependencies)||duplicate(live.nativeDependents)||duplicate(live.nativeRelatedIds)||
       duplicate(base.nativeDependencies)||duplicate(base.nativeDependents)||duplicate(base.nativeRelatedIds))return
    rows.push(pending.has(row.id)||!equal(live,base)?live:row)
  }
  return rows
}

export function mergeBackgroundState(before,current,incoming,protectedIds=[],{reuseUnchanged=false}={}) {
  if(account(current)!==account(before)||account(incoming)!==account(before))return {state:reuseUnchanged?current:copy(current),conflicts:[]}
  if(incoming.revision<current.revision)return {state:reuseUnchanged?current:copy(current),conflicts:[]}
  const aligned=reuseUnchanged&&alignedRows(before,current,incoming,protectedIds)
  if(aligned){
    const merged=mergeWorkspaces(before.workspace,current.workspace,incoming.workspace,{reuseUnchanged:true})
    const workspace=merged.conflicts.length?alignWorkspaceIdentities(current.workspace,incoming.workspace):merged.workspace
    return {state:reuseUnchangedState(current,{...incoming,records:aligned,workspace}),conflicts:merged.conflicts}
  }
  const ids=canonicalRecordIds(before,current,incoming)
  const stableIds=Object.keys(ids.aliases).length===0
  const originalProtected=new Set(protectedIds),protectedSet=new Set(protectedIds.map(ids.resolve))
  const prior=recordMap(before.records,ids.record)
  // A queued creation is read-only until its host supplies the saved identity.
  // A read started before the create can otherwise mistake the temporary row
  // for a local edit and preserve it under the saved ID indefinitely.
  let savedById,queuedIds
  const local=stableIds&&before.records===current.records?prior:recordMap(current.records,ids.record,(original,record)=>{
    if(original.id!==record.id&&original.id.startsWith('pending:')&&Object.hasOwn(incoming.recordIdAliases||{},original.id)&&!originalProtected.has(original.id)){
      savedById??=new Map(incoming.records.map(row=>[row.id,row]))
      queuedIds??=new Set((incoming.pendingNativeEdits||[]).map(edit=>ids.resolve(edit.recordId)))
      const saved=savedById.get(record.id)
      if(saved&&saved.kind===original.kind&&saved.source===original.source&&!queuedIds.has(record.id))return -1
    }
    return (originalProtected.has(original.id)?8:0)+(!equal(record,prior.get(record.id))?4:0)+(original.id===record.id?1:0)
  })
  const remote=stableIds&&incoming.records===current.records?local:incoming.records===before.records?prior:recordMap(incoming.records,ids.record)
  const deniedSources=new Set(incoming.statuses.filter(status=>status.permissionDenied).map(status=>status.source)),deniedCollections=new Set(incoming.statuses.flatMap(status=>status.revokedCollectionIds||[]))
  const denied=record=>deniedSources.has(record.source)||deniedCollections.has(record.collectionId)
  const records=[...remote.values()].map(record=>{
    const latest=local.get(record.id)
    return latest&&(protectedSet.has(record.id)||!equal(latest,prior.get(record.id)))?latest:record
  }).filter(record=>!denied(record))
  const incomingIds=new Set(remote.keys())
  // Keep newly created/edited items if the fetch started before that edit.
  for(const record of local.values())if(!denied(record)&&!incomingIds.has(record.id)&&(protectedSet.has(record.id)||!equal(record,prior.get(record.id))))records.push(record)
  const merged=mergeWorkspaces(before.workspace,current.workspace,incoming.workspace)
  const state={...incoming,revision:Math.max(current.revision,incoming.revision),workspace:merged.conflicts.length?alignWorkspaceIdentities(current.workspace,incoming.workspace):merged.workspace,records,...(Object.keys(ids.aliases).length?{recordIdAliases:ids.aliases}:{})}
  return {state:reuseUnchanged?reuseUnchangedState(current,state):copy(state),conflicts:merged.conflicts}
}
