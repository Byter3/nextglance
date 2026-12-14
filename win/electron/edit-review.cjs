const {isDeepStrictEqual} = require('node:util')
const {deniedSource} = require('./security.cjs')

function sameTarget(left, right) {
  if (!left || !right || left.collectionId !== right.collectionId || left.source !== right.source || left.kind !== right.kind) return false
  const a = left.remote, b = right.remote
  if (left.source === 'deck') return a?.boardId != null && a.nativeId != null && String(a.boardId) === String(b?.boardId) && String(a.nativeId) === String(b?.nativeId)
  return left.source === 'tasks' && Boolean(a?.href && a.uid && a.href === b?.href && a.uid === b?.uid)
}

function sameNativeRevision(left,right) {
  return left.etag === right.etag && isDeepStrictEqual(left.remote,right.remote)
}

// Use the original private locator. Publish the exact read under the cache
// lock so another refresh cannot resurrect a removed item or replace its revision.
async function refreshEditRecord({client,store,record,collection,checkActive,confirmedDependency,expectedDependency}) {
  const assertAccess = statuses => {
    checkActive()
    if (deniedSource(statuses,record.source,record.collectionId)) throw new Error('Access to this source changed. Refresh before editing again.')
  }
  assertAccess(store.statusSnapshot())
  let {record:fresh, verifiedCollection} = confirmedDependency
    ? {record:await client.savedRecord(record,collection,confirmedDependency)}
    : await client.refreshRecordForEdit(record,collection,{checkActive})
  if (!sameTarget(record,fresh)) throw new Error('The original item is no longer available for edit review.')
  if(expectedDependency) {
    // A competing refresh can force a second read after Deck acknowledged the
    // write. A lagging GET must not replace the edge with a stale list.
    const confirmed=row=>{
      const links=row.remote?.snapshot?.dependentCards
      return sameTarget(record,row) && Array.isArray(links) &&
        links.every(id=>['number','string'].includes(typeof id) && /^\d+$/.test(String(id)) && Number.isSafeInteger(Number(id)) && Number(id)>0) &&
        links.some(id=>String(id)===String(expectedDependency.nativeId))!==expectedDependency.remove
    }
    if(!confirmed(fresh)) {
      assertAccess(store.statusSnapshot())
      ;({record:fresh,verifiedCollection}=await client.refreshRecordForEdit(record,collection,{checkActive}))
      if(!confirmed(fresh))throw Error('The dependency changed during refresh. Review the current card and retry your edit.')
    }
  }
  const changed = new Error('The item changed during review. Retry to read its current version.')
  const publish = cache => {
    assertAccess(cache.statuses)
    const id = store.resolveRecordId(record.id)
    const current = cache.records.find(item => item.id === id)
    const latestCollection = cache.collections.find(item => item.id === collection.id && item.source === collection.source)
    if (!latestCollection || latestCollection.readonly || !sameTarget(current,record) || current.readonly) throw new Error('The original item is no longer available for editing.')
    if (!sameNativeRevision(current,record) && !sameNativeRevision(current,fresh)) throw changed
    let collections = cache.collections
    if (record.source === 'deck' && verifiedCollection?.stacks && !isDeepStrictEqual(latestCollection.stacks,verifiedCollection.stacks)) {
      if (!isDeepStrictEqual(latestCollection.stacks,collection.stacks)) throw new Error('The Deck stacks changed during review. Retry to read the current card.')
      collections = collections.map(item => item === latestCollection ? {...item,stacks:verifiedCollection.stacks} : item)
    }
    return {...cache,collections,records:cache.records.map(item => item === current ? {...fresh,id,...(current.attachmentFileIds ? {attachmentFileIds:current.attachmentFileIds} : {})} : item)}
  }
  try { await store.updateCache(publish,{returnSnapshot:false}) }
  catch (error) {
    if (!confirmedDependency || error!==changed) throw error
    // A refresh published a different revision during the write. Re-read once
    // outside the commit lock, without replaying the POST or DELETE.
    checkActive()
    const current=store.recordSnapshot(record.id,'deck')
    const board=store.collectionSnapshot(collection.id,'deck')
    if (!sameTarget(current,record) || current.readonly || !board || board.readonly) throw changed
    return refreshEditRecord({client,store,record:current,collection:board,checkActive,expectedDependency})
  }
  checkActive()
}

module.exports = {refreshEditRecord}
