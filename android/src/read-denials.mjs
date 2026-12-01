import {mergeSourceRefresh} from '@nextspace/core/source-refresh.mjs'
import {SOURCES, problem} from './foundation.mjs'

export function collectionLocator(item,serverUrl) {
  if(item?.source==='deck' && /^[1-9]\d*$/.test(String(item.remote?.nativeId)))
    return serverUrl+'/index.php/apps/deck/api/v1.0/boards/'+item.remote.nativeId
  return typeof item?.remote?.href==='string' && item.remote.href.startsWith(serverUrl+'/') ? item.remote.href : undefined
}

export function readDenialsForStatuses(statuses,collections,serverUrl) {
  const out=[]
  for(const status of statuses) {
    if(status.errorCode==='AUTH')return SOURCES.map(source=>({source,code:'AUTH',collection:null}))
    const ids=status.revokedCollectionIds||[]
    if(status.permissionDenied || status.errorCode==='PERMISSION'&& !Array.isArray(status.revokedCollectionIds))
      out.push({source:status.source,code:'PERMISSION',collection:null})
    else for(const collectionId of ids){
      const collection=collectionLocator(collections.find(c=>c.id===collectionId&&c.source===status.source),serverUrl)??null
      out.push({source:status.source,code:'PERMISSION',collection,collectionId})
    }
  }
  return out
}

function removeDeniedBookmarks(result, denial) {
  const checkpoint = result.davCheckpoint
  if (!checkpoint) return
  if (denial.code === 'AUTH') { delete result.davCheckpoint; return }
  const component = {tasks:'VTODO', calendar:'VEVENT'}[denial.source]
  if (!component) return
  const collections = checkpoint.collections.filter(entry => denial.collection !== null
    ? entry.href !== denial.collection
    : !entry.components.includes(component))
  if (collections.length === checkpoint.collections.length) return
  if (collections.length) result.davCheckpoint = {...checkpoint, collections}
  else delete result.davCheckpoint
}

/** Account-scoped denial fences apply before read data can be restored or published. */
export function applyReadDenials(snapshot, input, serverUrl) {
  if (input === undefined) return snapshot
  if (!Array.isArray(input) || input.length > 10000) throw problem('Saved source access restrictions could not be read.', 'CACHE_UNREADABLE')
  let result = snapshot
  for (const denial of input) {
    if (!denial || !SOURCES.includes(denial.source) || !['AUTH','PERMISSION'].includes(denial.code) || denial.collection !== null && (typeof denial.collection !== 'string' || !denial.collection.startsWith(`${serverUrl}/`)) ||
        denial.collectionId!==undefined && (typeof denial.collectionId!=='string' || !denial.collectionId.length || denial.collectionId.length>2048 || denial.collectionId.includes('\0'))) throw problem('Saved source access restrictions could not be read.', 'CACHE_UNREADABLE')
    const locator=denial.collection??(denial.collectionId && collectionLocator(result.collections.find(item=>item.id===denial.collectionId&&item.source===denial.source),serverUrl))
    const revoked = denial.collectionId ? [denial.collectionId] : result.collections.filter(item => item.source === denial.source &&
      (!collectionLocator(item,serverUrl) || collectionLocator(item,serverUrl)===denial.collection)).map(item => item.id)
    // Public launch checkpoints intentionally omit native locators. Until the
    // private archive resolves the exact collection, hide this source's preview.
    const publicOnly = denial.collection !== null && !result.collections.some(item=>item.source===denial.source && collectionLocator(item,serverUrl))
    const previous=result.statuses.find(item=>item.source===denial.source)
    const denyAll=denial.code==='AUTH' || previous?.permissionDenied || !denial.collectionId && (denial.collection===null || publicOnly)
    const status = {source:denial.source,state:'error',errorCode:denial.code,message:'Nextcloud denied access. Refresh to verify this source again.',...(denyAll ? {permissionDenied:true} : {revokedCollectionIds:[...new Set([...(previous?.revokedCollectionIds||[]),...revoked])]})}
    result = {...result,...mergeSourceRefresh(result,{records:[],collections:[],statuses:[status]},[denial.source])}
    if(!denial.collectionId || locator)removeDeniedBookmarks(result,{...denial,collection:locator??null})
  }
  return result
}
