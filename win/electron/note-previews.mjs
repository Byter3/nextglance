import {isDeepStrictEqual as equal} from 'node:util'
import {deniedSource} from './security.cjs'

/** Enrich the visible Notes windows in one account-local commit. Cache verified
 * tag memberships only until the Notes source or local tag selection changes. */
export function createNoteWindowPreviews({getClient,getStore,hydrate,changed}) {
  const memberships=new WeakMap()
  function invalidate(client){if(client) memberships.delete(client)}
  async function prepare(owner,state,configs,options,visibleIds,visible) {
    const client=getClient()
    if (!client || !visible() || owner!==getStore())return
    const cache=owner.value.cache
    const status=cache.statuses.find(row=>row.source==='notes')
    if (!status || status.permissionDenied || !state.connection?.connected || state.statuses.find(row=>row.source==='notes')?.state!=='connected')return
    const signature=JSON.stringify([status.lastSyncedAt,status.revokedCollectionIds,[...new Set(configs.flatMap(config=>config.tagNames||[]))].sort()])
    let session=memberships.get(client)
    if (!session || session.signature!==signature){session={signature};memberships.set(client,session)}
    function checkActive(){
      const current=owner.value.cache.statuses.find(row=>row.source==='notes')
      if (!visible() || owner!==getStore() || client!==getClient() || memberships.get(client)!==session || !current || current.permissionDenied ||
        status.lastSyncedAt!==current.lastSyncedAt || !equal(status.revokedCollectionIds,current.revokedCollectionIds)) throw Error('The active Notes view changed.')
    }
    const records=cache.records.filter(row=>row.source==='notes' && !deniedSource(cache.statuses,'notes',row.collectionId))
    const result=await hydrate({client,state,records,configs,options,visibleIds:visibleIds.length?visibleIds:undefined,tagMembership:session.tagMembership,checkActive})
    checkActive()
    session.tagMembership=result.tagMembership
    if (!result.patches.length)return
    const changes=new Map(result.patches.map(row=>[row.id,row]))
    const before=new Map(records.map(row=>[row.id,row]))
    function merge(current) {
      checkActive()
      let dirty=false
      const records=current.records.map(row=>{
        const patch=changes.get(row.id),prior=before.get(row.id)
        if (!patch || !prior || row.source!=='notes' || String(row.remote?.nativeId)!==String(patch.fileId) || row.etag!==patch.etag ||
          deniedSource(current.statuses,'notes',row.collectionId))return row
        let next=row
        if (typeof patch.noteExcerpt==='string' && row.body===undefined &&
          (row.noteExcerpt!==patch.noteExcerpt || row.noteExcerptFormat!==patch.noteExcerptFormat))
          next={...row,noteExcerpt:patch.noteExcerpt,noteExcerptFormat:patch.noteExcerptFormat}
        // A concurrent picker save or an authoritative per-note read wins.
        if (patch.fileTags && equal(row.fileTags,prior.fileTags) && !equal(row.fileTags,patch.fileTags))
          next={...next,fileTags:patch.fileTags,tagDetails:patch.fileTags,tags:[...new Set([...(row.favorite===true?['Favorite']:[]),...patch.fileTags.map(tag=>tag.title)])]}
        if(next!==row)dirty=true
        return next
      })
      return dirty?{...current,records}:current
    }
    if (merge(owner.value.cache)===owner.value.cache)return
    await owner.updateCache(merge,{returnSnapshot:false})
    if (visible() && owner===getStore())changed()
  }
  return {prepare,invalidate}
}
