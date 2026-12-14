import {cacheKey} from './account-cache-keys.mjs'
import {DURABLE_OPERATIONS, canQueueDurableOperation, durableCollection, durableCreationSource, durableEditStatus, durablePendingRow, durableRecord, prepareDurableEdit, sameNativeRecord, isDurableDeletion} from './durable-edits.mjs'
import {matchesReviewedDavDelete} from '@nextspace/core/ordered-edits.mjs'
import {problem,validCollection,validRecord} from './foundation.mjs'
import {nativeKey} from './native-edits.mjs'
import {prepareCardTaskBatch} from '@nextspace/core/card-tasks.mjs'
import {prepareChecklistUpload} from './checklist-upload.mjs'
import {projectPendingView} from './pending-view.mjs'

/** The Activity observes persisted jobs. Only the platform runner sends them. */
export function createDurableController({call, context, current, adopt, changed, reconcilePlanner, timers, now, makeId, captureOnly=()=>false}) {
  let supported=false, rows=[], serial=Promise.resolve(), timer, previousProjection, savedProjection, visibleProjection, revision
  let inspection, queueVersion=0
  let localRows=new WeakMap()
  const partialAdoptions=new Set()
  const empty=(state)=>({records:state.records,collections:state.collections})
  const denied=(state,source,id)=>state.statuses.some(status=>status.source===source&&(status.permissionDenied||status.revokedCollectionIds?.includes(id)))
  const rowsKey = rows => JSON.stringify(rows.map(row=>[row.entry?.id,row.status,row.attempts,row.nextAttemptAt,row.outcome?.code]))
  let lastKey='[]'
  const dispatch=operation=>{
    const work=serial.then(operation)
    serial=work.catch(()=>{})
    return work
  }
  function update(next, supports) {
    const key=rowsKey(next)
    if (key===lastKey && supports===supported) return
    rows=next;lastKey=key;supported=supports;previousProjection=undefined
    changed()
    if (needsPlannerReconciliation()) reconcilePlanner?.()
  }
  function needsPlannerReconciliation() {
    return rows.some(row=>row.entry.checklist && row.outcome?.code==='PLANNER_RECONCILE')
  }
  function schedule(delay) {
    timers.clearTimeout(timer);timer=undefined
    if (!call || !context().active || !context().visible) return
    timer=timers.setTimeout(()=>{timer=undefined;void refresh().catch(()=>{})},delay)
    timer?.unref?.()
  }
  const list=async(active)=>call({operation:'list',accountName:active.name,...(revision?{revision}:{})})
  function prefetch(active) {
    return call?list(active).catch(()=>undefined):undefined
  }
  async function inspect(selected, version, prefetched) {
    const reply=prefetched??await list(selected.active)
    if (!current(selected) || version!==queueVersion) return
    if (!Array.isArray(reply?.entries)) {update(rows,reply?.supported===true);return}
    // The bridge batches large receipts separately. Replay by original
    // sequence so an older confirmation never covers a newer local edit.
    const ordered=reply.entries.slice().sort((a,b)=>(a.sequence??0)-(b.sequence??0))
    const receipts=ordered.filter(row=>row.status==='confirmed'||row.status==='review'&&['PARTIAL_CREATE','NOTE_TAGS_PENDING'].includes(row.outcome?.code))
    const pending=ordered.flatMap(row=>{
      // Keep the local pending projection until its server record has been
      // durably adopted. An adoption failure never replays the native write.
      if(row.status==='confirmed')return [{...row,status:'pending',nextAttemptAt:0}]
      return durablePendingRow(row)?[row]:[]
    })
    revision=receipts.length||typeof reply.revision!=='string'?undefined:reply.revision
    update(pending,reply.supported===true)
    let continueReceipts=false
    const blocked=new Set()
    for (const row of receipts) {
      if (!current(selected)) return continueReceipts
      const id=row.entry.id, confirmed=row.status==='confirmed'
      const target=row.entry.targetKey
      if(blocked.has(target)) continue
      blocked.add(target)
      if (!confirmed&&partialAdoptions.has(id)) continue
      try {
        if (!await adopt(row,selected)||!current(selected)) continue
        if (!confirmed) {partialAdoptions.add(id);continue}
        const ack=await call({operation:'acknowledge',accountName:selected.active.name,id})
        if (ack?.changed===true&&current(selected)) {
          blocked.delete(target)
          update(rows.filter(candidate=>candidate.entry.id!==id),supported)
          continueReceipts=true
        }
      } catch { /* The persisted outcome remains available for the next adoption. */ }
    }
    return continueReceipts
  }
  async function refresh(prefetched) {
    if (!call) return
    if (inspection) return inspection
    const selected=context()
    if (!selected.active||!selected.visible) return
    const version=queueVersion
    let continueReceipts=false
    const work=inspect(selected,version,prefetched).then(value=>{continueReceipts=value}).finally(()=>{
      if (inspection!==work) return
      inspection=undefined
      if (!current(selected)) return
      if (continueReceipts||version!==queueVersion) schedule(50)
      else if (rows.some(row=>row.status!=='review'||['PARTIAL_CREATE','NOTE_TAGS_PENDING'].includes(row.outcome?.code)&&!partialAdoptions.has(row.entry.id)))
        schedule(!supported||rows.some(row=>row.nextAttemptAt>now())?5000:750)
    })
    inspection=work
    return work
  }
  function hasPendingRecord(record) {
    return Boolean(record&&rows.some(row=>durablePendingRow(row)&&row.entry.record&&nativeKey(row.entry.record)===nativeKey(record)))
  }
  function project(state, canEdit, earlyCaptureDestination, indexedEdit = false) {
    if (!supported&&!rows.length) return empty(state)
    canEdit=Boolean(canEdit&&supported)
    if (previousProjection?.rows===rows&&previousProjection.records===state.records&&previousProjection.collections===state.collections&&
        previousProjection.statuses===state.statuses&&previousProjection.aliases===state.recordIdAliases&&previousProjection.canEdit===canEdit&&previousProjection.indexedEdit===indexedEdit&&previousProjection.earlyCaptureDestination===earlyCaptureDestination) return previousProjection.value
    if (savedProjection?.records!==state.records||savedProjection.collections!==state.collections||
        savedProjection.statuses!==state.statuses||savedProjection.supported!==supported||savedProjection.canEdit!==canEdit||savedProjection.indexedEdit!==indexedEdit||savedProjection.earlyCaptureDestination!==earlyCaptureDestination) {
      const collections=state.collections.map(collection=>({...collection,localEdit:Boolean(
        canEdit&&durableCollection(collection)&&!denied(state,collection.source,collection.id) || supported&&earlyCaptureDestination?.(collection))}))
      // A saved calendar destination can accept an ordinary create, but
      // carries no authority to edit an existing event during partial restore.
      const destinations=new Map(state.collections.filter(item=>!captureOnly(item)).map(collection=>[collection.id,collection]))
      const records=state.records.map(record=>{
        const localEdit=Boolean((canEdit||supported&&indexedEdit)&&!denied(state,record.source,record.collectionId)&&
          durableRecord(record,destinations.get(record.collectionId),indexedEdit?state.connection.serverUrl:undefined))
        const previous=localRows.get(record)
        if(previous?.localEdit===localEdit)return previous
        const projected={...record,localEdit}
        localRows.set(record,projected)
        return projected
      })
      const queuedNativeOperations = canEdit ? DURABLE_OPERATIONS : [
        ...(supported&&earlyCaptureDestination ? ['createTask','createEvent'].filter(operation=>
          collections.some(collection=>collection.localEdit && collection.source===durableCreationSource(operation))) : []),
        ...(indexedEdit&&records.some(record=>record.localEdit) ? DURABLE_OPERATIONS.filter(operation=>!durableCreationSource(operation)) : []),
      ]
      savedProjection={records:state.records,collections:state.collections,statuses:state.statuses,supported,canEdit,indexedEdit,earlyCaptureDestination,value:{records,collections,queuedNativeOperations}}
    }
    const pendingRows=rows.filter(durablePendingRow)
    const visible=pendingRows.filter(({entry,status})=>!denied(state,entry.collection.source,entry.collection.id)&&
      (entry.record?status!=='review':!state.recordIdAliases?.[entry.optimistic.id]))
    const projectionKey=visible.map(row=>row.entry.id+(row.status==='review'?'!':'')).join(':')
    if (visibleProjection?.base!==savedProjection||visibleProjection.key!==projectionKey) {
      const records=projectPendingView({...state,records:savedProjection.value.records},visible,cacheKey(context().active),{waitForCreateAlias:true})
      visibleProjection={base:savedProjection,key:projectionKey,records}
    }
    const value={collections:savedProjection.value.collections,records:visibleProjection.records,queuedNativeOperations:savedProjection.value.queuedNativeOperations,
      pendingNativeEdits:pendingRows.map(row=>{
        const edit=durableEditStatus(row,now())
        const {entry}=row
        if(entry.checklist){
          edit.checklistCardId=state.recordIdAliases?.[entry.checklist.card.id]??entry.checklist.card.id
          edit.checklistKey=entry.checklist.entry.key
        }
        if(denied(state,entry.collection.source,entry.collection.id)){
          const {title,conflicts,...visible}=edit
          return {...visible,status:'review',...(entry.optimistic?.title?{title:entry.optimistic.title}:{}),
            message:'Nextcloud denied this edit. Your draft is saved on this device.'}
        }
        return supported||edit.status==='review'?edit:{...edit,status:'waiting',message:'Background upload is unavailable with this Android provider. This edit is still saved on your device.'}
      })}
    previousProjection={rows,records:state.records,collections:state.collections,statuses:state.statuses,aliases:state.recordIdAliases,canEdit,indexedEdit,earlyCaptureDestination,value}
    return value
  }
  async function enqueueChecklist(input,selected,getState,generation) {
    return dispatch(async()=>{
      if(!supported||!call||!current(selected)||!selected.active)throw problem('Reconnect to enable background checklist delivery.','UNAVAILABLE')
      const state=getState()
      const batch=await prepareCardTaskBatch(state,input.cardId,input.entries,input.expectedAccount)
      const card=state.records.find(item=>item.id===batch.cardId)
      if(denied(state,'deck',card.collectionId))throw problem('Access to this Deck card was revoked.','PERMISSION')
      const key=cacheKey(selected.active)
      const entries=batch.entries.map(entry=>{
        const collection=state.collections.find(item=>item.source==='tasks'&&item.id===entry.receipt.collectionId)
        if(!durableCollection(collection)||denied(state,'tasks',collection.id))throw problem('Choose a writable task list.','PERMISSION')
        return prepareChecklistUpload(card,batch.cardKey,entry,collection,selected.active,key,generation)
      })
      if(!current(selected))throw problem('The selected Nextcloud account changed.','CANCELLED')
      const reply=await call({operation:'enqueueChecklist',accountName:selected.active.name,entries})
      if(!Array.isArray(reply?.entries)||reply.entries.length!==entries.length||reply.entries.some((row,i)=>row.entry?.id!==entries[i].id))
        throw problem('The checklist save could not be verified. Reopen the checklist to retry the same requests.','CACHE_WRITE')
      if(!current(selected))throw problem('The selected Nextcloud account changed.','CANCELLED')
      ++queueVersion
      revision=undefined
      const submitted=new Set(entries.map(entry=>entry.id))
      update([...rows.filter(row=>!submitted.has(row.entry.id)),...reply.entries],true)
      schedule(250)
    })
  }
  async function enqueue(operation,input,selected,state,resolveId) {
    if (!supported||!call||!selected.active||input?.requireRemote) return undefined
    return dispatch(async()=>{
      if(!current(selected))throw problem('The selected Nextcloud account changed.','CANCELLED')
      const data=state()
      const source=durableCreationSource(operation)
      // Resolving aliases scans the planner identity table. Do it once per
      // intent rather than once for every record preceding the edited row.
      const canonical=source?undefined:resolveId(input?.id)
      const baseRecord=source?undefined:data.records.find(item=>item.id===canonical)
      const collectionId=source?input?.collectionId:baseRecord?.collectionId
      const sourceKind=source??baseRecord?.source
      let collection=data.collections.find(item=>item.id===collectionId&&item.source===sourceKind)
      if(operation==='createNote'&&!collectionId){
        const choices=data.collections.filter(item=>item.source==='notes'&&durableCollection(item)&&!denied(data,'notes',item.id))
        collection=choices.find(item=>item.remote.category===(input.category??''))??choices[0]
      }
      const chain=baseRecord?rows.filter(row=>durablePendingRow(row)&&row.entry.record&&nativeKey(row.entry.record)===nativeKey(baseRecord)):[]
      if(chain.some(row=>isDurableDeletion(row.entry.operation)))
        throw problem('This item has a pending deletion. Review it before editing again.','CONFLICT')
      if ((!source && captureOnly(collection)) || !canQueueDurableOperation(operation,input,baseRecord,collection)) return undefined
      if (denied(data,collection.source,collection.id)) throw problem('Nextcloud denied access to this source.','PERMISSION')
      if (chain.some(row=>row.status==='review'))
        throw problem('Review the previous edit on this item before saving another change.','CONFLICT')
      if(input?.expectedAccount&&(input.expectedAccount.serverUrl!==selected.active.serverUrl||input.expectedAccount.username!==selected.active.username))
        throw problem('The selected Nextcloud account changed.','CANCELLED')
      const record=chain.reduce((value,row)=>({...value,...row.entry.optimistic}),baseRecord)
      const entry=prepareDurableEdit({id:makeId(),operation,input,record,collection,serverUrl:selected.active.serverUrl,accountKey:cacheKey(selected.active),
        predecessorId:chain.at(-1)?.entry.id})
      const reply=await call({operation:'enqueue',accountName:selected.active.name,entry})
      if (!reply?.entry||reply.entry.entry?.id!==entry.id||!durablePendingRow(reply.entry)) throw problem('Android did not confirm that this edit was saved on the device.','CACHE_WRITE')
      if (!current(selected)) throw problem('The selected Nextcloud account changed.','CANCELLED')
      ++queueVersion
      revision=undefined
      update([...rows.filter(row=>row.entry.id!==entry.id),reply.entry],true)
      schedule(250)
      return entry
    })
  }
  async function action(operation,id) {
    if (!call || !/^[a-f0-9-]{36}$/.test(id||'')) throw problem('Choose a pending edit.','VALIDATION')
    await dispatch(async()=>{
      const selected=context()
      if (!selected.active) throw problem('Choose a Nextcloud account.','AUTH')
      const result=await call({operation,id,accountName:selected.active.name})
      if (!current(selected)) throw problem('The selected Nextcloud account changed.','CANCELLED')
      if (result?.changed!==true) throw problem(operation==='retry'?'This edit cannot safely be retried. Review its current state.':'This edit may be sending. Refresh before discarding it.','CONFLICT')
      ++queueVersion
      revision=undefined
      if (operation==='discard') {partialAdoptions.delete(id);update(rows.filter(row=>row.entry.id!==id),supported)}
      schedule(0)
    })
  }
  function reset() {
    timers.clearTimeout(timer);timer=undefined
    localRows=new WeakMap()
    inspection=undefined; ++queueVersion
    supported=false;rows=[];lastKey='[]';previousProjection=undefined;savedProjection=undefined;visibleProjection=undefined;revision=undefined;partialAdoptions.clear()
  }
  function wake() {
    const {active}=context()
    if (!call||!supported||!active||!rows.some(row=>row.status!=='review')) return
    void call({operation:'kick',accountName:active.name}).catch(()=>{})
    schedule(0)
  }
  return {enqueue,enqueueChecklist,action,needsPlannerReconciliation,project,hasPendingRecord,hasPending:()=>rows.length>0,pendingRows:()=>rows,refresh,prefetch,schedule,wake,reset}
}

export function verifiedDurableOutcome(row, state) {
  const {entry,outcome}=row
  if (!validRecord(outcome?.record)||!validCollection(outcome.collection)||
      outcome.record.source!==entry.collection.source||outcome.collection.id!==entry.collection.id||
      outcome.collection.source!==entry.collection.source||outcome.collection.remote?.href!==entry.collection.remote?.href||
      String(outcome.collection.remote?.nativeId??'')!==String(entry.collection.remote?.nativeId??'')) return undefined
  const record=outcome.record, previous=entry.record
  if (previous&&!sameNativeRecord(previous,record)) return undefined
  if(isDurableDeletion(entry.operation)){
    if(outcome.deleted!==true || !previous || !matchesReviewedDavDelete(previous,record) ||
       !entry.input.predecessorId && previous.etag!==record.etag) return undefined
    return {record,previous,collection:outcome.collection,deleted:true}
  }
  if(outcome.deleted)return undefined
  const current=state.records.find(item=>nativeKey(item)===nativeKey(record))
  // A foreground refresh may already contain the acknowledgement or a later
  // confirmed update. Adoption must never overwrite that later version.
  const alreadyCurrent=Boolean(current&&(record.etag&&current.etag===record.etag ||
    current.updatedAt&&record.updatedAt&&Date.parse(current.updatedAt)>Date.parse(record.updatedAt)))
  return {record,alreadyCurrent,previous,collection:record.source==='notes'?undefined:outcome.collection,tempId:previous?undefined:entry.optimistic?.id}
}
