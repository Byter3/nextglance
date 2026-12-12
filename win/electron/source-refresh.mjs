import {isDeepStrictEqual} from 'node:util'
import {mergeTimelineRefresh} from '@nextspace/core/timeline-refresh.mjs'
import {reconcileRefreshedCache, fenceConcurrentDenials, preserveConcurrentCacheChanges} from './security.cjs'

/** Source work runs outside the commit lock; history/account changes fence publication. */
export async function refreshNativeSources({store,client,session,current,selected,sources,resourceCache,onVerified}) {
  const ticket=session.ticket(),active=()=>current()&&ticket.current(),before=store.cacheSnapshot()
  client.primeFileMetadata(before.records)
  let incoming,warning
  try {incoming=await client.readAll({sources:selected,calendarHistoryDays:ticket.days,isActive:active})}
  catch(error){
    if(!active()||error.code==='CANCELLED')return false
    incoming={records:[],collections:[],statuses:selected.map(source=>({source,state:'error',count:0,...(['AUTH','PERMISSION'].includes(error.code)?{permissionDenied:true,message:'Nextcloud denied access. Reconnect to verify your access.'}:{message:'Could not refresh this source. Check your connection.'})}))}
  } finally {
    try {await resourceCache?.flush()} catch(error){if(error.code!=='CANCELLED')warning='Source cache could not be saved. The next refresh may need to download resources again.'}
  }
  warning ||= incoming.cacheWarning?.message
  return session.publish(async()=>{
    if(!active())return false
    let successful
    await store.updateCache(cache=>{
      if(!active())throw Object.assign(new Error('The source session changed.'),{code:'CANCELLED'})
      const byId=new Map(cache.records.map(item=>[item.id,item]))
      const byIdentity=new Map(cache.records.filter(item=>item.identity?.key).map(item=>[`${item.source}\0${item.identity.key}`,item]))
      incoming.records=incoming.records.map(record=>{
        const previous=byId.get(record.id)||(record.identity?.key?byIdentity.get(`${record.source}\0${record.identity.key}`):undefined)
        if(!previous)return record
        if (record.source==='notes' && previous.source==='notes') {
          const sameRevision=record.etag && record.etag===previous.etag && record.remote?.nativeId!=null && String(record.remote.nativeId)===String(previous.remote?.nativeId)
          return {...record,...(sameRevision && record.body===undefined && previous.body!==undefined ? {body:previous.body} : {}),
            ...(sameRevision && record.body===undefined && record.noteExcerpt===undefined && previous.noteExcerpt!==undefined ? {noteExcerpt:previous.noteExcerpt,noteExcerptFormat:previous.noteExcerptFormat} : {}),
            ...(record.fileTags===undefined && previous.fileTags ? {fileTags:previous.fileTags,tagDetails:previous.fileTags,tags:[...new Set([...(record.tags||[]),...previous.fileTags.map(tag=>tag.title)])]} : {})}
        }
        return record.source==='deck' && record.attachmentFileIds===undefined && previous.attachmentFileIds ? {...record,attachmentFileIds:previous.attachmentFileIds} : record
      })
      const reconciled=reconcileRefreshedCache(before,cache,incoming,selected)
      successful=reconciled.successful
      const statuses=new Map(cache.statuses.map(status=>[status.source,status]))
      for(const status of reconciled.cache.statuses)statuses.set(status.source,warning?{...status,message:`${status.message||''} ${warning}`.trim()}:status)
      return {...cache,...reconciled.cache,statuses:sources.map(source=>statuses.get(source)).filter(Boolean),...(incoming.davCheckpoint?{davCheckpoint:incoming.davCheckpoint}:{})}
    },{purgeBackup:incoming.statuses.some(status=>status.permissionDenied===true||status.revokedCollectionIds?.length),returnSnapshot:false})
    if (selected.includes('calendar')) session.calendarHorizon=successful.has('calendar')?{days:ticket.days,status:incoming.statuses.find(status=>status.source==='calendar')}:undefined
    onVerified(successful,selected)
    return true
  })
}

/** A Timeline read leaves the full-refresh checkpoint and unverified families alone. */
export async function refreshTimelineSources({store,client,session,current,scope,sources,resourceCache}) {
  const ticket=session.ticket(), active=()=>current()&&ticket.current(), before=store.cacheSnapshot()
  let incoming
  try { incoming=await client.readTimeline(scope,{isActive:active,...(sources?{sources}:{})}) }
  // Resource indexes are disposable acceleration, not the committed view. A
  // concurrent archive writer must not extend this scoped read's response time.
  finally { void resourceCache?.flush().catch(()=>{}) }
  return session.publish(async()=>{
    if(!active()) return {applied:false,complete:false}
    const complete=incoming.statuses.every(status=>status.state==='connected'&&!status.metadataStale||status.permissionDenied===true)
    // Elide unchanged reads before invoking the store's atomic envelope writer.
    // When a concurrent save wins the lock, recompute against its new cache.
    function merge(cache) {
      const fenced=fenceConcurrentDenials(before,cache,incoming)
      const projected=mergeTimelineRefresh(cache,fenced,scope)
      return {...cache,...preserveConcurrentCacheChanges(before,cache,projected,fenced)}
    }
    const currentCache=store.cacheSnapshot()
    if(isDeepStrictEqual(currentCache,merge(currentCache))) return {applied:false,complete}
    await store.updateCache(cache=>{
      if(!active()) throw Object.assign(new Error('The source session changed.'),{code:'CANCELLED'})
      return merge(cache)
    },{purgeBackup:incoming.statuses.some(status=>status.permissionDenied===true||status.revokedCollectionIds?.length),returnSnapshot:false})
    return {applied:true,complete}
  })
}
