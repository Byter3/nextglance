import {cacheKey} from './account-cache-keys.mjs'
import {DURABLE_OPERATIONS, canQueueDurableOperation, durableCollection, durableCreationSource, durableEditStatus, durablePendingRow, durableRecord, prepareDurableEdit, sameNativeRecord} from './durable-edits.mjs'
import {problem,validCollection,validRecord} from './foundation.mjs'
import {nativeKey} from './native-edits.mjs'

/** The Activity observes persisted jobs. Only the platform runner sends them. */
export function createDurableController({call, context, current, adopt, changed, timers, now, makeId}) {
  let supported=false, rows=[], serial=Promise.resolve(), timer, previousProjection, savedProjection, visibleProjection, revision
  let inspection, queueVersion=0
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
  }
  function schedule(delay) {
    timers.clearTimeout(timer);timer=undefined
    if (!call || !context().active || !context().visible) return
    timer=timers.setTimeout(()=>{timer=undefined;void refresh().catch(()=>{})},delay)
    timer?.unref?.()
  }
  async function inspect(selected, version) {
    const reply=await call({operation:'list',accountName:selected.active.name,...(revision?{revision}:{})})
    if (!current(selected) || version!==queueVersion) return
    if (!Array.isArray(reply?.entries)) {update(rows,reply?.supported===true);return}
    const receipts=reply.entries.filter(row=>row.status==='confirmed'||row.status==='review'&&row.outcome?.code==='PARTIAL_CREATE')
    const pending=reply.entries.flatMap(row=>{
      // Keep the local pending projection until its server record has been
      // durably adopted. An adoption failure never replays the native write.
      if(row.status==='confirmed')return [{...row,status:'pending',nextAttemptAt:0}]
      return durablePendingRow(row)?[row]:[]
    })
    revision=receipts.length||typeof reply.revision!=='string'?undefined:reply.revision
    update(pending,reply.supported===true)
    let continueReceipts=false
    for (const row of receipts) {
      if (!current(selected)) return continueReceipts
      const id=row.entry.id, confirmed=row.status==='confirmed'
      if (!confirmed&&partialAdoptions.has(id)) continue
      try {
        if (!await adopt(row,selected)||!current(selected)) continue
        if (!confirmed) {partialAdoptions.add(id);continue}
        const ack=await call({operation:'acknowledge',accountName:selected.active.name,id})
        if (ack?.changed===true&&current(selected)) {
          update(rows.filter(candidate=>candidate.entry.id!==id),supported)
          continueReceipts=true
        }
      } catch { /* The persisted outcome remains available for the next adoption. */ }
    }
    return continueReceipts
  }
  async function refresh() {
    if (!call) return
    if (inspection) return inspection
    const selected=context()
    if (!selected.active||!selected.visible) return
    const version=queueVersion
    let continueReceipts=false
    const work=inspect(selected,version).then(value=>{continueReceipts=value}).finally(()=>{
      if (inspection!==work) return
      inspection=undefined
      if (!current(selected)) return
      if (continueReceipts||version!==queueVersion) schedule(50)
      else if (rows.some(row=>row.status!=='review'||row.outcome?.code==='PARTIAL_CREATE'&&!partialAdoptions.has(row.entry.id)))
        schedule(!supported||rows.some(row=>row.nextAttemptAt>now())?5000:750)
    })
    inspection=work
    return work
  }
  function hasPendingRecord(record) {
    return Boolean(record&&rows.some(row=>durablePendingRow(row)&&row.entry.record&&nativeKey(row.entry.record)===nativeKey(record)))
  }
  function project(state, canEdit) {
    if (!supported&&!rows.length) return empty(state)
    canEdit=Boolean(canEdit&&supported)
    if (previousProjection?.rows===rows&&previousProjection.records===state.records&&previousProjection.collections===state.collections&&
        previousProjection.statuses===state.statuses&&previousProjection.aliases===state.recordIdAliases&&previousProjection.canEdit===canEdit) return previousProjection.value
    if (savedProjection?.records!==state.records||savedProjection.collections!==state.collections||
        savedProjection.statuses!==state.statuses||savedProjection.canEdit!==canEdit) {
      const collections=state.collections.map(collection=>({...collection,localEdit:Boolean(canEdit&&durableCollection(collection)&&!denied(state,collection.source,collection.id))}))
      const destinations=new Map(collections.map(collection=>[collection.id,collection]))
      const records=state.records.map(record=>({...record,localEdit:Boolean(canEdit&&!denied(state,record.source,record.collectionId)&&durableRecord(record,destinations.get(record.collectionId)))}))
      savedProjection={records:state.records,collections:state.collections,statuses:state.statuses,canEdit,value:{records,collections}}
    }
    const pendingRows=rows.filter(durablePendingRow)
    const visible=pendingRows.filter(({entry,status})=>!denied(state,entry.collection.source,entry.collection.id)&&
      (entry.record?status!=='review':!state.recordIdAliases?.[entry.optimistic.id]))
    const projectionKey=visible.map(row=>row.entry.id).join(':')
    if (visibleProjection?.base!==savedProjection||visibleProjection.key!==projectionKey) {
      const pending=new Map(), provisional=[]
      for (const {entry} of visible) {
        if (!entry.record) provisional.push(entry.optimistic)
        else {
          const key=nativeKey(entry.record)
          pending.set(key,{...pending.get(key),...entry.optimistic})
        }
      }
      const records=pending.size?savedProjection.value.records.map(record=>{
        const patch=pending.get(nativeKey(record))
        return patch?{...record,...patch}:record
      }):savedProjection.value.records
      visibleProjection={base:savedProjection,key:projectionKey,records:provisional.length?[...records,...provisional]:records}
    }
    const value={collections:savedProjection.value.collections,records:visibleProjection.records,queuedNativeOperations:canEdit?DURABLE_OPERATIONS:[],
      pendingNativeEdits:pendingRows.map(row=>{
        const edit=durableEditStatus(row,now())
        const {entry}=row
        if(denied(state,entry.collection.source,entry.collection.id)){
          const {title,conflicts,...visible}=edit
          return {...visible,status:'review',...(entry.optimistic?.title?{title:entry.optimistic.title}:{}),
            message:'Nextcloud denied this edit. Your draft is saved on this device.'}
        }
        return supported||edit.status==='review'?edit:{...edit,status:'waiting',message:'Background upload is unavailable with this Android provider. This edit is still saved on your device.'}
      })}
    previousProjection={rows,records:state.records,collections:state.collections,statuses:state.statuses,aliases:state.recordIdAliases,canEdit,value}
    return value
  }
  async function enqueue(operation,input,selected,state,resolveId) {
    if (!supported||!call||!selected.active||input?.requireRemote) return undefined
    return dispatch(async()=>{
      if(!current(selected))throw problem('The selected Nextcloud account changed.','CANCELLED')
      const data=state()
      const source=durableCreationSource(operation)
      const baseRecord=source?undefined:data.records.find(item=>item.id===resolveId(input?.id))
      const collectionId=source?input?.collectionId:baseRecord?.collectionId
      const sourceKind=source??baseRecord?.source
      let collection=data.collections.find(item=>item.id===collectionId&&item.source===sourceKind)
      if(operation==='createNote'&&!collectionId)collection=data.collections.find(item=>item.source==='notes'&&item.remote?.category==='')
      if (!canQueueDurableOperation(operation,input,baseRecord,collection)) return undefined
      if (denied(data,collection.source,collection.id)) throw problem('Nextcloud denied access to this source.','PERMISSION')
      if (baseRecord&&rows.some(row=>row.status==='review'&&row.entry.record&&nativeKey(row.entry.record)===nativeKey(baseRecord)))
        throw problem('Review the previous edit on this item before saving another change.','CONFLICT')
      if(input?.expectedAccount&&(input.expectedAccount.serverUrl!==selected.active.serverUrl||input.expectedAccount.username!==selected.active.username))
        throw problem('The selected Nextcloud account changed.','CANCELLED')
      const record=baseRecord&&rows.filter(row=>durablePendingRow(row)&&row.entry.record&&nativeKey(row.entry.record)===nativeKey(baseRecord))
        .reduce((value,row)=>({...value,...row.entry.optimistic}),baseRecord)
      const entry=prepareDurableEdit({id:makeId(),operation,input,record,collection,serverUrl:selected.active.serverUrl,accountKey:cacheKey(selected.active)})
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
    inspection=undefined; ++queueVersion
    supported=false;rows=[];lastKey='[]';previousProjection=undefined;savedProjection=undefined;visibleProjection=undefined;revision=undefined;partialAdoptions.clear()
  }
  function wake() {
    const {active}=context()
    if (!call||!supported||!active||!rows.some(row=>row.status!=='review')) return
    void call({operation:'kick',accountName:active.name}).catch(()=>{})
    schedule(0)
  }
  return {enqueue,action,project,hasPendingRecord,refresh,schedule,wake,reset}
}

export function verifiedDurableOutcome(row, state) {
  const {entry,outcome}=row
  if (!validRecord(outcome?.record)||!validCollection(outcome.collection)||
      outcome.record.source!==entry.collection.source||outcome.collection.id!==entry.collection.id||
      outcome.collection.source!==entry.collection.source||outcome.collection.remote?.href!==entry.collection.remote?.href||
      String(outcome.collection.remote?.nativeId??'')!==String(entry.collection.remote?.nativeId??'')) return undefined
  const record=outcome.record, previous=entry.record
  if (previous&&!sameNativeRecord(previous,record)) return undefined
  const current=state.records.find(item=>nativeKey(item)===nativeKey(record))
  // A foreground refresh may already contain the acknowledgement or a later
  // confirmed update. Adoption must never overwrite that later version.
  const alreadyCurrent=Boolean(current&&(record.etag&&current.etag===record.etag ||
    current.updatedAt&&record.updatedAt&&Date.parse(current.updatedAt)>Date.parse(record.updatedAt)))
  return {record,alreadyCurrent,previous,collection:record.source==='notes'?undefined:outcome.collection,tempId:previous?undefined:entry.optimistic?.id}
}
