const {requireAccount,fields,text}=require('./native-actions.cjs')

/** The renderer may specify a reviewed ETag and scope, never a DAV locator. */
function createCalendarDeleteHandler({getContext,getAccount,state,invalidated=()=>{}}) {
  return async input => {
    if (!fields(input,['id','etag','recurrenceScope','expectedAccount']) || !text(input.id,2048)) throw new Error('Choose an available calendar event.')
    const {etag,recurrenceScope,expectedAccount}=input
    const {client,store,record,collection,checkActive}=getContext(input.id)
    const check=()=>{
      checkActive?.()
      if(record.eventSeries || expectedAccount!==undefined)requireAccount(expectedAccount,getAccount?.())
    }
    check()
    if(record.eventSeries ? !['occurrence','series'].includes(recurrenceScope) || !text(etag,1000) : recurrenceScope!==undefined)
      throw Error('Review the event and choose what to delete.')
    if(etag!==undefined && (!text(etag,1000) || etag!==record.etag))
      throw Object.assign(Error('This event changed. Refresh and review it again.'),{code:'CONFLICT'})
    const result = await client.deleteEvent({id:record.id,etag,recurrenceScope},record,collection)
    check()
    if (result?.deleted !== true) throw new Error('Nextcloud did not confirm that this event was deleted. Refresh before trying again.')
    if (record.eventSeries) {
      if(Boolean(result.occurrence)!==(recurrenceScope==='occurrence'))throw Error('Nextcloud did not confirm the selected scope.')
      const {afterEventDeletion}=await import('@nextspace/core/native-operations.mjs')
      await store.updateCache(cache=>{
        check()
        const records=afterEventDeletion(cache.records,record,result)
        const count=records.reduce((sum,row)=>sum+Number(row.source==='calendar'),0)
        const statuses=cache.statuses.map(status=>status.source==='calendar'?{...status,count}:status)
        const checkpoint=cache.davCheckpoint
        const davCheckpoint=Array.isArray(checkpoint?.collections)
          ? {...checkpoint,collections:checkpoint.collections.filter(row=>row.href!==collection.remote.href)} : undefined
        return {...cache,records,statuses,...(davCheckpoint?{davCheckpoint}:{})}
      },{returnSnapshot:false,purgeBackup:true})
    } else await store.removeConfirmedDavRecord(record, collection)
    check()
    invalidated()
    return state()
  }
}
module.exports = {createCalendarDeleteHandler}
