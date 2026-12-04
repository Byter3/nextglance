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
async function refreshEditRecord({client,store,record,collection,checkActive}) {
  const assertAccess = statuses => {
    checkActive()
    if (deniedSource(statuses,record.source,record.collectionId)) throw new Error('Access to this source changed. Refresh before editing again.')
  }
  assertAccess(store.statusSnapshot())
  const {record:fresh, verifiedCollection} = await client.refreshRecordForEdit(record,collection,{checkActive})
  if (!sameTarget(record,fresh)) throw new Error('The original item is no longer available for edit review.')
  await store.updateCache(cache => {
    assertAccess(cache.statuses)
    const id = store.resolveRecordId(record.id)
    const current = cache.records.find(item => item.id === id)
    const latestCollection = cache.collections.find(item => item.id === collection.id && item.source === collection.source)
    if (!latestCollection || latestCollection.readonly || !sameTarget(current,record) || current.readonly) throw new Error('The original item is no longer available for editing.')
    if (!sameNativeRevision(current,record) && !sameNativeRevision(current,fresh)) throw new Error('The item changed during review. Retry to read its current version.')
    let collections = cache.collections
    if (record.source === 'deck' && verifiedCollection?.stacks && !isDeepStrictEqual(latestCollection.stacks,verifiedCollection.stacks)) {
      if (!isDeepStrictEqual(latestCollection.stacks,collection.stacks)) throw new Error('The Deck stacks changed during review. Retry to read the current card.')
      collections = collections.map(item => item === latestCollection ? {...item,stacks:verifiedCollection.stacks} : item)
    }
    return {...cache,collections,records:cache.records.map(item => item === current ? {...fresh,id,...(current.attachmentFileIds ? {attachmentFileIds:current.attachmentFileIds} : {})} : item)}
  },{returnSnapshot:false})
  checkActive()
}

module.exports = {refreshEditRecord}
