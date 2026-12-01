const { isDeepStrictEqual } = require('node:util')

function safeUrl(raw, server = false) {
  if (typeof raw !== 'string' || raw.length > 4096) throw new Error('Enter a valid Nextcloud HTTPS address.')
  let url
  try { url = new URL(raw) } catch { throw new Error('Enter a valid Nextcloud HTTPS address.') }
  if (url.username || url.password || !['https:', 'http:'].includes(url.protocol)) throw new Error('Use an HTTPS address without embedded credentials.')
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('HTTPS is required except for a local test server.')
  if (server && (url.search || url.hash)) throw new Error('The server address must not contain a query or fragment.')
  return url
}

function trustedSender(event, webContents, entryUrl) {
  try {
    if (!webContents || event.sender !== webContents || event.senderFrame !== webContents.mainFrame) return false
    const actual = new URL(event.senderFrame.url), expected = new URL(entryUrl)
    return actual.protocol === expected.protocol && actual.host === expected.host && actual.pathname === expected.pathname && actual.search === expected.search
  } catch { return false }
}

class LoginFlowRegistry {
  constructor({ now = () => Date.now() } = {}) { this.now = now; this.generation = 0; this.entries = new Map() }
  begin() { this.entries.clear(); return ++this.generation }
  publish(id, flow, generation) {
    if (generation !== this.generation) throw new Error('This sign-in request was cancelled or replaced.')
    const entry = { id, flow, generation, expires: this.now() + 10 * 60 * 1000, committing: false }
    this.entries.set(id, entry)
    return entry
  }
  get(id) {
    const entry = this.entries.get(id)
    this.assertCurrent(entry)
    return entry
  }
  assertCurrent(entry) {
    if (!entry || this.entries.get(entry.id) !== entry || entry.generation !== this.generation || entry.expires < this.now()) throw new Error('This sign-in request expired, was cancelled, or was replaced. Start sign-in again.')
  }
  beginCommit(entry) { this.assertCurrent(entry); entry.committing = true }
  cancel(id) {
    const entry = this.entries.get(id)
    // Once the encrypted credentials are being atomically committed, return the
    // resulting state instead of claiming that an already-finished login stopped.
    if (entry?.committing) return false
    this.entries.delete(id)
    return true
  }
  finish(entry) { if (this.entries.get(entry.id) === entry) this.entries.delete(entry.id) }
}

function sourceRecordCounts(records) {
  const counts = new Map()
  for (const record of records) counts.set(record.source, (counts.get(record.source) || 0) + 1)
  return counts
}

function reconcileCache(before, incoming, sourceNames) {
  const statuses = sourceNames.map(source => {
    const status = incoming.statuses.find(status => status.source === source) || { source, state: 'error', count: 0, message: 'This source did not return a status.' }
    const previous = before.statuses?.find(status => status.source === source)
    // A failed refresh is not a new success, but it must not erase the date of
    // the last complete refresh. Current error/permission gates remain intact.
    const retained = { ...status }
    if (status.state !== 'connected') {
      delete retained.lastSyncedAt
      if (status.permissionDenied !== true && typeof previous?.lastSyncedAt === 'string' && Number.isFinite(Date.parse(previous.lastSyncedAt))) retained.lastSyncedAt = previous.lastSyncedAt
    }
    return retained
  })
  const successful = new Set(statuses.filter(status => status.state === 'connected' && status.permissionDenied !== true).map(status => status.source))
  const denied = new Set(statuses.filter(status => status.permissionDenied === true).map(status => status.source))
  const revoked = new Set(statuses.flatMap(status => Array.isArray(status.revokedCollectionIds) ? status.revokedCollectionIds : []))
  const retainRecord = record => !denied.has(record.source) && !revoked.has(record.collectionId)
  const retainCollection = collection => !denied.has(collection.source) && !revoked.has(collection.id)
  const recordKey = record => record.identity?.key ? `${record.source}\0${record.identity.key}` : record.id
  const records = new Map(before.records.filter(record => !successful.has(record.source) && retainRecord(record)).map(record => [recordKey(record), record]))
  const collections = new Map(before.collections.filter(collection => !successful.has(collection.source) && retainCollection(collection)).map(collection => [collection.id, collection]))
  for (const record of incoming.records) if (sourceNames.includes(record.source) && retainRecord(record)) records.set(recordKey(record), record)
  for (const collection of incoming.collections) if (sourceNames.includes(collection.source) && retainCollection(collection)) collections.set(collection.id, collection)
  const counts = sourceRecordCounts(records.values())
  for (const status of statuses) {
    status.count = counts.get(status.source) || 0
    if (denied.has(status.source)) status.message = `${status.message || 'Access to this source was denied.'} Its cached content was removed from this device.`
    else if (!successful.has(status.source) && status.count) status.message = `${status.message || 'This source is unavailable.'} Showing ${status.count} available or cached items; editing waits for a successful refresh.`
  }
  const theme = Object.hasOwn(incoming, 'theme') ? incoming.theme : before.theme
  return { cache: { records: [...records.values()], collections: [...collections.values()], statuses, ...(Object.hasOwn(incoming, 'theme') || Object.hasOwn(before, 'theme') ? { theme } : {}) }, successful, purgeBackup: denied.size > 0 || revoked.size > 0 }
}

/** Ignore stale permission results if an overlapping source read just revoked access. */
function fenceConcurrentDenials(before, current, incoming) {
  const previous = new Map((before.statuses || []).map(status => [status.source, status]))
  const latest = new Map((current.statuses || []).map(status => [status.source, status]))
  const statuses = incoming.statuses.map(status => {
    const last = latest.get(status.source)
    const start = previous.get(status.source)
    if (last?.permissionDenied && !start?.permissionDenied) return last
    const added = last?.revokedCollectionIds?.filter(id => !start?.revokedCollectionIds?.includes(id))
    return added?.length ? {...status, revokedCollectionIds:[...new Set([...(status.revokedCollectionIds || []), ...added])]} : status
  })
  return {...incoming, statuses}
}

/** Do not replace an item edited/created locally while a refresh was in flight.
 * Explicit access revocation still wins over any cached or edited content. */
function preserveConcurrentCacheChanges(before, current, cache, incoming) {
  const key = record => record.identity?.key ? `${record.source}\0${record.identity.key}` : record.id
  const previous = new Map(before.records.map(record => [key(record), record]))
  const retained = new Set(current.records.map(key))
  const records = new Map(cache.records.map(record => [key(record), record]))
  // Confirmed deletion while this read was in flight wins over its stale rows,
  // including a changed canonical app UUID for the same native identity.
  for (const identity of previous.keys()) if (!retained.has(identity)) records.delete(identity)
  const denied = new Set(incoming.statuses.filter(status => status.permissionDenied === true).map(status => status.source))
  const revoked = new Set(incoming.statuses.flatMap(status => status.revokedCollectionIds || []))
  const allowed = item => !denied.has(item.source) && !revoked.has(item.collectionId || item.id)
  for (const record of current.records) {
    const identity = key(record)
    if (allowed(record) && !isDeepStrictEqual(previous.get(identity), record)) records.set(identity, record)
  }
  const previousCollections = new Map(before.collections.map(item => [item.id, item]))
  const collections = new Map(cache.collections.map(item => [item.id, item]))
  for (const collection of current.collections) {
    if (allowed(collection) && !isDeepStrictEqual(previousCollections.get(collection.id), collection)) collections.set(collection.id, collection)
  }
  const mergedRecords = [...records.values()]
  const counts = sourceRecordCounts(mergedRecords)
  return {...cache, records:mergedRecords, collections:[...collections.values()], statuses:cache.statuses.map(status => ({...status, count:counts.get(status.source) || 0}))}
}

function reconcileRefreshedCache(before, current, incoming, sourceNames) {
  const fenced = fenceConcurrentDenials(before, current, incoming)
  const result = reconcileCache(current, fenced, sourceNames)
  result.cache = preserveConcurrentCacheChanges(before, current, result.cache, fenced)
  return result
}

function deniedSource(statuses, source, collectionId) {
  return statuses.some(status => status.source === source && (status.permissionDenied || status.revokedCollectionIds?.includes(collectionId)))
}

module.exports = { safeUrl, trustedSender, LoginFlowRegistry, reconcileCache, reconcileRefreshedCache, fenceConcurrentDenials, preserveConcurrentCacheChanges, deniedSource }
