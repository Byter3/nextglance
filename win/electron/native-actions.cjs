const {deniedSource}=require('./security.cjs')

const fields=(value,allowed)=>value && typeof value==='object' && !Array.isArray(value) && Object.keys(value).every(key=>allowed.includes(key))
const text=(value,max)=>typeof value==='string' && value.trim() && value.length<=max && !/[\u0000-\u001f\u007f]/.test(value)
function requireAccount(expected,active) {
  if(!fields(expected,['serverUrl','username']) || !text(expected.serverUrl,4096) || !text(expected.username,512) ||
      !active?.connected || active.serverUrl!==expected.serverUrl || active.username!==expected.username)
    throw Error('The active account changed. Review the item again.')
}

function createNativeActions({getAccount,getContext,validateFolder,state,notesChanged}) {
  const remove=async(source,input)=>{
    const note=source==='notes'
    if(!fields(input,note?['id','expectedAccount','etag']:['id','expectedAccount','etag','updatedAt','stackId']) ||
      !text(input.id,2048) || (input.etag!==undefined && !text(input.etag,1000)) ||
      (input.updatedAt!==undefined && !text(input.updatedAt,80)))throw Error('Choose an item and review its current version.')
    const {id,expectedAccount,etag,stackId,updatedAt}=input
    requireAccount(expectedAccount,getAccount())
    const {store,client,record,collection,checkActive}=getContext(source,id)
    const verify=()=>{
      checkActive()
      requireAccount(expectedAccount,getAccount())
      if(deniedSource(store.statusSnapshot(),source,record.collectionId)) throw Error('Access to this source changed. Refresh first.')
    }
    verify()
    if(record.source!==source || record.kind!==(note?'note':'card') || record.readonly || !collection || collection.readonly ||
      collection.source!==source || collection.id!==record.collectionId ||
      (note ? !etag || record.etag!==etag : !text(stackId,2048) || record.stackId!==stackId || !(etag || updatedAt) ||
        record.etag!==etag || record.updatedAt!==updatedAt))
      throw Object.assign(Error('This item changed. Refresh and review it again.'),{code:'CONFLICT'})
    const result=note ? await client.deleteNote({id:record.id,etag},record)
      : await client.archiveCard({id:record.id,stackId,etag,updatedAt},record,collection)
    verify()
    if((note?result?.deleted:result?.archived)!==true)throw Error('Nextcloud did not confirm the change. Refresh before trying again.')
    await store.updateCache(cache=>{
      verify()
      const currentId=store.resolveRecordId(record.id)
      const records=cache.records.filter(row=>{
        if(row.source!==source || row.id!==currentId)return true
        if(row.collectionId!==record.collectionId || row.remote?.nativeId!==record.remote?.nativeId || row.identity?.key!==record.identity?.key)
          throw Error('The saved item changed. Refresh to see the current list.')
        return false
      })
      const count=records.reduce((sum,row)=>sum+Number(row.source===source),0)
      const statuses=cache.statuses.map(status=>status.source===source?{...status,count}:status)
      return {...cache,records,statuses}
    },{returnSnapshot:false,purgeBackup:true})
    verify()
    if(note)notesChanged()
    return state()
  }
  const folders=async(input,create)=>{
    if(!fields(input,create?['category','expectedAccount']:['category']) ||
      (input.category!=='' || create) && !text(input.category,200))throw Error('Choose a valid Notes folder.')
    const {category,expectedAccount}=input
    validateFolder(category)
    if(create)requireAccount(expectedAccount,getAccount())
    const {client,store,checkActive}=getContext('notes')
    const available=id=>!deniedSource(store.statusSnapshot(),'notes',id)
    const destination=client.id('notes','category:'+category)
    const parent=create?client.id('notes','category:'+category.split('/').slice(0,-1).join('/')):undefined
    const verify=()=>{
      checkActive()
      if(create)requireAccount(expectedAccount,getAccount())
      if(!available(destination) || create && (!available(parent) || store.collectionSnapshot(parent,'notes')?.readonly))
        throw Error('This Notes folder is unavailable.')
    }
    verify()
    if(!create) {
      const result=await client.listNoteFolders({category})
      verify()
      // Only public collection metadata crosses IPC, never a private DAV path.
      return result.filter(row=>row.source==='notes' && available(row.id))
        .map(({id,source,title,readonly})=>({id,source,title,readonly}))
    }
    const folder=await client.createNoteFolder({category})
    verify()
    if(folder?.source!=='notes' || folder.id!==destination || folder.remote?.category!==category)throw Error('Nextcloud did not confirm this Notes folder.')
    await store.updateCache(cache=>{
      verify()
      const exists=cache.collections.some(row=>row.source==='notes' && row.id===destination)
      return exists?cache:{...cache,collections:[...cache.collections,folder]}
    },{returnSnapshot:false})
    verify()
    return state()
  }
  return {
    deleteNote:input=>remove('notes',input),archiveCard:input=>remove('deck',input),
    createNoteFolder:input=>folders(input,true),listNoteFolders:input=>folders(input,false),
  }
}

module.exports={createNativeActions,requireAccount,fields,text}
