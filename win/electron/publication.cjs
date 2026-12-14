const {deniedSource}=require('./security.cjs')
const {projectNativeEdits}=require('./native-edit-queue.cjs')
const {davDeleteCandidate}=require('./dav-edits.cjs')

// The store replaces its envelope on commit. The journal separately replaces
// its entries after an atomic save. Reuse only a matching pair, never a revision
// number alone (account, permissions and queue state can differ). Callers are
// read-only host code or an IPC structured-clone boundary.
function createPublicationReader() {
  const projections=new WeakMap()
  return (store,queue)=>{
    const generation=store.value,entries=queue.entries(store),canEdit=queue.ready(store)
    const cached=projections.get(generation)
    if(cached && cached.entries===entries && cached.canEdit===canEdit)return cached.result
    const current=cached?.result.current??store.publicProjectionForIpc()
    const {records,collections,statuses}=current.cache
    const destinations=new Set(collections.filter(collection=>!collection.readonly &&
      !deniedSource(statuses,collection.source,collection.id)).map(collection=>collection.id))
    const collectionAllowed=id=>destinations.has(id)
    // Reuse the unchanged public rows on journal-only publications. Object
    // identity drives the sparse floating-window diff, including on restores.
    const editable=cached?.editable??[]
    const queued=projectNativeEdits(entries,records,collections,{
      canEdit,collectionAllowed,
      noteAllowed:id=>!deniedSource(statuses,'notes',id),
      readable:entry=>!deniedSource(statuses,entry.source,entry.collectionId),
      matches:(entry,index)=>{
        if(!entry.dav)return true
        const native=generation.cache.records[index], reviewed=entry.dav.reviewed
        return native.remote.href===reviewed.remote.href && native.remote.uid===reviewed.remote.uid && native.identity.key===reviewed.identity.key
      },
      baseRecord:(record,index)=>editable[index]??={...record,localEdit:true},
      recordAllowed:(record,index)=>{
        if(editable[index])return true
        if(record.readonly || !collectionAllowed(record.collectionId))return false
        if(record.source==='deck')return record.kind==='card'
        const native=generation.cache?.records[index]
        return native?.id===record.id && native.remote?.uid && native.remote.href && native.remote.raw && native.identity?.key && davDeleteCandidate(native)
      },
      resolveRecordId:id=>store.resolveRecordId(id),
    })
    const result={current,queued}
    projections.set(generation,{entries,canEdit,result,editable})
    return result
  }
}
module.exports={createPublicationReader}
