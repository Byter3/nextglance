/** Host implementation and authenticated runtime capabilities must both permit a write.
 * A scoped host requires an explicit runtime list; legacy reference hosts keep
 * their established global capability when neither list is supplied. */
export function canUseNativeOperation({operation, implemented, canMutateNative=true, hostOperations, runtimeOperations}={}) {
  if(typeof operation!=='string'||!operation||implemented!==true)return false
  const scoped=hostOperations!==undefined
  const hostAllowed=scoped?Array.isArray(hostOperations)&&hostOperations.includes(operation):canMutateNative===true
  if(!hostAllowed)return false
  if(runtimeOperations!==undefined)return Array.isArray(runtimeOperations)&&runtimeOperations.includes(operation)
  return !scoped
}

/** Fresh permission discovery can unlock writes before a bulk refresh finishes.
 * The host-provided list is ephemeral authorization evidence, never cached data. */
export function canWriteNativeSource({source,connected,online,busy=false,loginWaiting=false,statuses=[],nativeWriteSources}={}) {
  if(connected!==true||online!==true||busy||loginWaiting||!['tasks','calendar','deck','notes','collectives'].includes(source))return false
  if(statuses.some(status=>status.source===source&&status.permissionDenied))return false
  return nativeWriteSources!==undefined
    ? Array.isArray(nativeWriteSources)&&nativeWriteSources.includes(source)
    : statuses.some(status=>status.source===source&&status.state==='connected'&&!status.cached)
}

/** Select the existing native completion operation without broadening other
 * status capabilities. Source availability and host authorization are separate. */
export function completionOperation(record,collections=[]) {
  if(!record||record.readonly)return null
  const operation=record.kind==='task'&&record.source==='tasks'?'setTaskCompleted':record.kind==='card'&&record.source==='deck'?'setCardCompleted':null
  if(!operation||collections.some(collection=>collection.id===record.collectionId&&collection.source===record.source&&collection.readonly))return null
  return operation
}

/** Remove only the reviewed occurrence or the exact verified series resource. */
export function afterEventDeletion(records,record,result){
  if(!result?.deleted)throw new Error('The calendar did not confirm deletion.')
  if(!record.eventSeries)return records.filter(item=>item.id!==record.id)
  const {href,uid}=record.remote||{}
  if(!href||!uid||result.occurrence&&(!result.raw||!result.etag))throw new Error('Refresh the series to verify this deletion.')
  const kept=[]
  for(const item of records){
    if(item.source!=='calendar'||item.collectionId!==record.collectionId||item.remote?.href!==href||item.remote.uid!==uid||
       item.etag&&item.etag!==record.etag&&item.etag!==result.etag){kept.push(item);continue}
    if(item.id===record.id)continue
    if(result.occurrence)kept.push({...item,etag:result.etag,remote:{...item.remote,raw:result.raw}})
  }
  return kept
}

export function eventDeleteOperation(record,collections=[]) {
  if(!record||record.kind!=='event'||record.source!=='calendar')return null
  // Older caches predate occurrence deletion. The host still validates the
  // original slot, version and calendar access immediately before mutation.
  if(record.eventSeries){
    if(!record.eventSeries.occurrenceId||!record.eventAccess?.editDetails||record.eventScheduling?.role!=='none'||!record.etag)return null
  }else if(record.eventAccess?!record.eventAccess.delete:record.readonly)return null
  const collection=collections.find(item=>item.id===record.collectionId&&item.source==='calendar')
  return collection&&!collection.readonly?'deleteEvent':null
}
export function eventEditOperation(record,collections=[]) {
  if(!record||record.kind!=='event'||record.source!=='calendar'||(record.eventAccess ? !record.eventAccess.editDetails&&!record.eventAccess.editReminders&&!record.eventAccess.editAttendees : record.readonly))return null
  const collection=collections.find(item=>item.id===record.collectionId&&item.source==='calendar')
  return collection&&!collection.readonly?'updateEvent':null
}
export function eventRespondOperation(record,collections=[]) {
  if(!record?.eventAccess?.respond||record.kind!=='event'||record.source!=='calendar')return null
  const collection=collections.find(item=>item.id===record.collectionId&&item.source==='calendar')
  return collection&&!collection.readonly?'respondToEvent':null
}
export function eventDeleteFingerprint(record) {
  return record ? JSON.stringify([record.id,record.collectionId,record.etag,record.title,record.start,record.end,Boolean(record.allDay)]) : ''
}

export function taskDeleteOperation(record,collections=[]) {
  if(record?.kind!=='task'||record.source!=='tasks'||record.readonly||typeof record.etag!=='string'||record.etag.length>1000||!/^"[\x21\x23-\x7e\x80-\xff]*"$/.test(record.etag))return null
  const collection=collections.find(item=>item.id===record.collectionId&&item.source==='tasks')
  return collection&&!collection.readonly?'deleteTask':null
}

export function taskDeleteFingerprint(record) {
  return record ? JSON.stringify([record.id,record.collectionId,record.etag,record.title,record.start,record.due]) : ''
}

/** Native Deck attachments require the matching loaded writable board. */
export function deckAttachmentOperation(record,collections=[],operation='attachDeckFile') {
  if(!['attachDeckFile','removeDeckAttachment','uploadDeckAttachment'].includes(operation)||!record||record.kind!=='card'||record.source!=='deck'||record.readonly)return null
  const collection=collections.find(item=>item.id===record.collectionId&&item.source==='deck')
  return collection&&!collection.readonly?operation:null
}

export function attachmentRemovalPending(pending, account, cardId) {
  return pending.some(removal => removal.account === account && removal.cardId === cardId)
}
