/** Platform services only. Shared business rules remain in @nextspace/core. */
import {jsonValue} from '@nextspace/core/planner-schema.mjs'
import {parseScopePreferences} from '@nextspace/core/scope-preferences.mjs'
import {normalizeServerUrl} from '@nextspace/nextcloud-client'
import {checkedDavCheckpoint} from '@nextspace/nextcloud-client/dav-checkpoint-policy.mjs'
import {normalizeTheme} from '@nextspace/core/theme-cache.mjs'
import {projectNativeIdentities,publicTaskIdentity} from '@nextspace/core/identity.mjs'
import {validEventDetails, validCalendarScheduling} from '@nextspace/core/source-refresh.mjs'
export {validRecord, validCollection, mergeSourceRefresh} from '@nextspace/core/source-refresh.mjs'
import {jsonEqual,sha256} from '@nextspace/nextcloud-client/runtime.mjs'

export const SOURCES = Object.freeze(['tasks', 'calendar', 'deck', 'notes', 'collectives'])
export const REFRESH_INTERVAL_MS = 60_000
export const RESUME_REFRESH_MS = 30_000
export const STALE_AFTER_MS = 125_000
export const METADATA_DEBOUNCE_MS = 1_200
export const problem = (message, code) => Object.assign(new Error(message), {code})
const clone = value => structuredClone(value)
const id = value => typeof value === 'string' && value.length > 0 && value.length <= 2048 && !value.includes('\0')
const safeId = value => id(value) && !['__proto__', 'prototype', 'constructor'].includes(value)

export function checkedAccount(value) {
  if (value === null) return null
  if (!value || !['name', 'serverUrl', 'username'].every(key => typeof value[key] === 'string' && value[key].trim() && value[key].length <= (key === 'username' ? 512 : 4096) && !/[\u0000-\u001f\u007f]/.test(value[key]))) throw problem('Nextcloud returned an invalid account identity.', 'FORMAT')
  return {name: value.name, serverUrl: normalizeServerUrl(value.serverUrl), username: value.username}
}

function sourceAccess(state) {
  const explicit = Array.isArray(state.nativeWriteSources)
  return {explicit, verified: new Set(explicit ? state.nativeWriteSources : state.statuses.filter(status => status.state === 'connected' && status.cached !== true).map(status => status.source))}
}
function projectRecord({remote, identity, ...record}, forceReadOnly) {
  const publicIdentity = publicTaskIdentity({source:record.source, identity})
  if (publicIdentity) record.identity = publicIdentity
  if (record.source === 'notes' && typeof remote?.category === 'string') record.remote = {category:remote.category}
  if (forceReadOnly) record.readonly = true
  return record
}
function projectRecords(records, collections, {explicit, verified}, workerCache) {
  const collectionsById = explicit ? new Map(collections.map(collection => [collection.id, collection])) : null
  const pending = [], positions = []
  const visible = records.map((record,index) => {
    const collection = collectionsById?.get(record.collectionId)
    const forceReadOnly = !verified.has(record.source) || explicit && (collection?.source !== record.source || Boolean(collection?.readonly))
    if (!workerCache) return projectRecord(record,forceReadOnly)
    const cached = workerCache.get(record)
    if (cached?.forceReadOnly === forceReadOnly) return cached.visible
    // Drop private fields before crossing the clone boundary. Batch the new rows
    // so first paint still takes a single copy even with thousands of records.
    positions.push([index,forceReadOnly])
    pending.push(projectRecord(record,forceReadOnly))
  })
  if (pending.length) {
    const detached = clone(pending)
    positions.forEach(([index,forceReadOnly],i) => {
      visible[index] = detached[i]
      workerCache.set(records[index],{forceReadOnly,visible:detached[i]})
    })
  }
  return visible
}
function projectCollections(collections, {verified}) {
  return collections.map(({remote, ...collection}) => {
    if (!verified.has(collection.source)) collection.readonly = true
    return collection
  })
}
function snapshotFields({records, collections, ...fields}) {
  if (fields.metadata) fields.metadata = {ready: fields.metadata.ready}
  return fields
}

/** Private adapter/cache data is never returned to presentation consumers. */
export function publicSnapshot(state) {
  const access = sourceAccess(state)
  const records = projectRecords(state.records, state.collections, access)
  const collections = projectCollections(state.collections, access)
  return clone({...snapshotFields(state), records, collections})
}

/** Trusted worker port. Private rows are replaced on restore, refresh and edit.
 * The detached projections stay in the worker until postMessage copies them.
 */
export function createWorkerSnapshot() {
  let previous, rowCache
  return state => {
    const access = sourceAccess(state), serverUrl = state.connection?.serverUrl, username = state.connection?.username
    const sameAccess = previous && previous.serverUrl === serverUrl && previous.username === username && previous.access.explicit === access.explicit &&
      previous.access.verified.size === access.verified.size && [...access.verified].every(source => previous.access.verified.has(source))
    const sameCollections = sameAccess && previous.privateCollections === state.collections
    const sameRecords = sameCollections && previous.privateRecords === state.records
    const sameAccount=previous && previous.serverUrl===serverUrl && previous.username===username
    if (!sameAccount) rowCache = new WeakMap()
    const records = sameRecords ? previous.records : projectRecords(state.records, state.collections, access, rowCache)
    const collections = sameCollections ? previous.collections : clone(projectCollections(state.collections, access))
    // Both maps are immutable controller publications. A status tick should
    // not clone the full account identity registry before sending its delta.
    const {workspace,recordIdAliases,...rest}=snapshotFields(state)
    const detachedWorkspace=sameAccount && previous.workspace===workspace ? previous.detachedWorkspace : clone(workspace)
    const detachedAliases=sameAccount && previous.recordIdAliases===recordIdAliases ? previous.detachedAliases : clone(recordIdAliases)
    previous = {access, serverUrl, username, privateRecords:state.records, privateCollections:state.collections, records, collections,
      workspace,recordIdAliases,detachedWorkspace,detachedAliases}
    return {...clone(rest), ...(workspace!==undefined?{workspace:detachedWorkspace}:{}),
      ...(recordIdAliases!==undefined?{recordIdAliases:detachedAliases}:{}), records, collections}
  }
}

function validateSourceCache(value, accountKey) {
  if (![1, 2].includes(value?.version) || value.accountKey !== accountKey || !['records', 'collections', 'statuses'].every(key => Array.isArray(value[key]))) throw problem('The saved source cache is invalid. Its files are preserved.', 'CACHE_FORMAT')
  if(value.records.some(record=>record?.source==='calendar'&&!validEventDetails(record)))throw problem('The saved event details are invalid. Its files are preserved.','CACHE_FORMAT')
  if(value.collections.some(collection=>!validCalendarScheduling(collection)))throw problem('The saved calendar authority is invalid. Its files are preserved.','CACHE_FORMAT')
  if (value.acknowledgedSequence !== undefined && (!Number.isSafeInteger(value.acknowledgedSequence) || value.acknowledgedSequence < 0)) throw problem('The saved native edit watermark is invalid.', 'CACHE_FORMAT')
  if (value.version === 2) {
    if (!Array.isArray(value.rawDocuments) || value.rawDocuments.length > 50_000) throw problem('The saved native document table is invalid.', 'CACHE_FORMAT')
    for (const document of value.rawDocuments) {
      if (!document || !['tasks', 'calendar'].includes(document.source) || typeof document.href !== 'string' || !document.href || typeof document.raw !== 'string' || !Number.isSafeInteger(document.bytes) || document.bytes < 0 || document.bytes > 2 * 1024 * 1024 || new TextEncoder().encode(document.raw).length !== document.bytes) throw problem('A saved native document is invalid.', 'CACHE_FORMAT')
    }
    for (const record of value.records) {
      if (record.remote?.rawRef === undefined) continue
      const reference = record.remote.rawRef
      if (!Number.isSafeInteger(reference) || reference < 0 || reference >= value.rawDocuments.length || record.remote.raw !== undefined) throw problem('A saved native document reference is invalid.', 'CACHE_FORMAT')
      const document = value.rawDocuments[reference]
      if (document.source !== record.source || document.href !== record.remote.href) throw problem('A saved native document belongs to another source.', 'CACHE_FORMAT')
    }
  }
  return value
}

function hydrateSourceCache(value, accountKey, serverUrl) {
  const result = clone(value)
  if (result.version === 2) {
    result.records = result.records.map(record => {
      if (record.remote?.rawRef === undefined) return record
      const document = result.rawDocuments[record.remote.rawRef]
      const {rawRef, ...remote} = record.remote
      return {...record, remote: {...remote, raw: document.raw}}
    })
    delete result.rawDocuments
    result.version = 1
  }
  const checkpoint = serverUrl ? checkedDavCheckpoint(result.davCheckpoint, {accountKey, serverUrl, records: result.records, collections: result.collections}) : null
  if (checkpoint) result.davCheckpoint = checkpoint
  else delete result.davCheckpoint
  const theme = normalizeTheme(result.theme)
  if (theme) result.theme = theme
  else delete result.theme
  return result
}

export function checkedSourceCache(value, accountKey, serverUrl) {
  jsonValue(value, 0, 24, 4 * 1024 * 1024)
  if (new TextEncoder().encode(JSON.stringify(value)).length > 50 * 1024 * 1024) throw problem('The saved source cache exceeds 50 MiB.', 'CACHE_LIMIT')
  return hydrateSourceCache(validateSourceCache(value, accountKey), accountKey, serverUrl)
}

/** Slot cache already bounds and validates JSON. Check semantic integrity on
 * every save without hydrating the previous native documents again. */
export function sourceCacheValidator(accountKey, serverUrl, onHydrated) {
  const observe = (input, hydrated) => {onHydrated?.(input); return hydrated}
  const validate = value => observe(value, checkedSourceCache(value, accountKey, serverUrl))
  validate.check = value => validateSourceCache(value, accountKey)
  validate.hydrate = value => observe(value, hydrateSourceCache(value, accountKey, serverUrl))
  return validate
}

/** Same disk-change identity without expanding and re-compacting native bodies.
 * Only call after validation; an invalid/discarded slot grants no cache authority. */
export function sourceCacheFingerprint(value) {
  const prepared = {...value, acknowledgedSequence:value.acknowledgedSequence || 0}
  const compact = value.version === 2 ? prepared : compactSourceCache(prepared)
  return sha256(JSON.stringify({...compact,statuses:compact.statuses.map(({lastSyncedAt,...status})=>status)}))
}

// The on-disk JSON omits optional undefined object fields and stores an
// undefined array element as null, just like compactCopy.
export function diskEqual(a,b) {
  if (Object.is(a,b)) return true
  if (!a || !b || typeof a!=='object' || typeof b!=='object') return false
  if (Array.isArray(a) || Array.isArray(b))
    return Array.isArray(a) && Array.isArray(b) && a.length===b.length && a.every((v,i)=>diskEqual(v??null,b[i]??null))
  const keys=Object.keys(a).filter(k=>a[k]!==undefined)
  return keys.length===Object.keys(b).filter(k=>b[k]!==undefined).length && keys.every(k=>Object.hasOwn(b,k)&&diskEqual(a[k],b[k]))
}

// Foreground publications replace native rows. Compare the last durable
// values directly before allocating and hashing the compact archive again.
// The small launch header records the latest successful refresh timestamps.
export function sameSourceArchive(previous, next) {
  if (!previous || !next || previous.accountKey !== next.accountKey ||
      (previous.acknowledgedSequence || 0) !== (next.acknowledgedSequence || 0) ||
      previous.calendarHistoryDays !== next.calendarHistoryDays) return false
  const statuses = value => value.statuses.map(({lastSyncedAt,...status}) => status)
  return diskEqual(previous.theme,next.theme) && diskEqual(statuses(previous),statuses(next)) &&
    diskEqual(previous.davCheckpoint,next.davCheckpoint) && diskEqual(previous.collections,next.collections) &&
    diskEqual(previous.records,next.records)
}

function projectIndependentRows(state, source, records) {
  if (!state.metadata?.ready || !state.workspace?.identities || records.some(row =>
    row.identity?.source!==source || !row.identity.key || row.nativeDependencies?.length || row.nativeDependents?.length || row.nativeRelatedIds?.length)) return
  // Cross-family links and new legacy identities require the full registry pass.
  try {
    const identities=state.workspace.identities.filter(row=>row.source===source)
    return projectNativeIdentities({identities},records,()=>{throw problem('New source identity.','UNAVAILABLE')}).records
  } catch {return undefined}
}

// A verified read often returns the same native row under its connector ID.
// In that case, keep the already displayed version with its canonical ID.
// Any change outside those two identity fields requires normal projection.
function sameNativeContent(saved,incoming) {
  if(saved===incoming)return true
  const identity=incoming.identity, prior=saved?.identity
  if(!identity?.key||identity.source!==incoming.source||prior?.source!==identity.source||
    prior.key!==identity.key||prior.locator!==identity.locator||
    saved.id!==incoming.id&&!prior.aliases?.includes(incoming.id)||
    identity.aliases?.some(alias=>!prior.aliases?.includes(alias))||
    prior.aliases?.some(alias=>alias!==incoming.id&&!identity.aliases?.includes(alias)))return false
  const fields=Object.keys(incoming).filter(k=>k!=='id'&&k!=='identity'&&incoming[k]!==undefined)
  return fields.length===Object.keys(saved).filter(k=>k!=='id'&&k!=='identity'&&saved[k]!==undefined).length&&
    fields.every(key=>Object.hasOwn(saved,key)&&diskEqual(incoming[key],saved[key]))
}

// Keep canonical IDs during a partial source publication while the rest of the
// workspace is loading. Relationships that need other families wait for the full
// reconciliation. The incoming rows always own content, deletions and access.
export function projectContentPublication(previous, merged, selected) {
  const rows=new Map()
  for (const source of selected) {
    const incoming=merged.records.filter(row=>row.source===source)
    const saved=previous.records.filter(row=>row.source===source)
    const registry=new Map((previous.workspace?.identities??[]).filter(entry=>entry.source===source).map(entry=>[entry.key,entry.id]))
    if(previous.metadata?.ready&&incoming.length===saved.length&&incoming.every((row,i)=>
      (registry.size?registry.get(row.identity?.key)===saved[i].id:/^native-[a-f0-9]{64}$/.test(saved[i].id))&&sameNativeContent(saved[i],row))){
      incoming.forEach((row,i)=>rows.set(row,saved[i]))
      continue
    }
    const projected=projectIndependentRows(previous,source,incoming)
    if (projected?.length===incoming.length) {
      const byId=new Map(saved.map(row=>[row.id,row]))
      incoming.forEach((row,index)=>{
        const next=projected[index],old=byId.get(next.id)
        rows.set(row,diskEqual(old,next)?old:next)
      })
    }
  }
  const records=merged.records.map(row=>rows.get(row)??row)
  return {...merged,records:diskEqual(previous.records,records)?previous.records:records,
    collections:diskEqual(previous.collections,merged.collections)?previous.collections:merged.collections}
}

export function sameStoredFamily(previous, next, source) {
  const rows = entries => entries.filter(item=>item.source===source)
  const status = archive => rows(archive.statuses).map(({lastSyncedAt,cached,...values})=>values)
  if(!diskEqual(status(previous),status(next)) || !diskEqual(rows(previous.collections),rows(next.collections)))return false
  const saved=rows(previous.records),incoming=rows(next.records)
  if(diskEqual(saved,incoming))return true
  if(saved.length!==incoming.length)return false
  // The connector returns native IDs; committed rows have passed through the
  // planner's identity registry. Project only this family's isolated rows.
  // A new identity or a link needing another family waits for the full commit.
  return diskEqual(saved,projectIndependentRows(next,source,incoming))
}

// A Deck, planner or interrupted read does not own every DAV collection.
// Retain the last certified membership only with exactly the same private
// rows and collection authority that were stored alongside it.
export function retainedArchiveCheckpoint(previous, next) {
  const prior = previous?.davCheckpoint, live = next.davCheckpoint
  if (!prior?.collections?.length || previous.accountKey !== next.accountKey || prior.accountKey !== next.accountKey ||
      previous.calendarHistoryDays !== next.calendarHistoryDays ||
      live && (live.accountKey !== prior.accountKey || live.projectionVersion !== prior.projectionVersion)) return live
  const fresh = new Set(live?.collections.map(entry=>entry.href))
  const missing = prior.collections.filter(entry=>!fresh.has(entry.href))
  if (!missing.length) return live
  const candidates = new Set(missing.map(entry=>entry.href))
  const byCollection = archive => {
    const groups = new Map(), owners = new Map()
    for (const collection of archive.collections) {
      const href = collection.remote?.href
      if (!candidates.has(href) || !['tasks','calendar'].includes(collection.source)) continue
      if (archive.statuses.some(status => status.source === collection.source &&
          (status.permissionDenied || status.revokedCollectionIds?.includes(collection.id) || status.errorCode === 'AUTH' ||
           status.errorCode === 'PERMISSION' && !Array.isArray(status.revokedCollectionIds)))) {
        candidates.delete(href)
        continue
      }
      if (!groups.has(href)) groups.set(href,{collections:new Map(),records:new Map()})
      const group = groups.get(href)
      group.collections.set(collection.id,collection)
      owners.set(collection.id,group)
    }
    for (const row of archive.records) owners.get(row.collectionId)?.records.set(row.id,row)
    return groups
  }
  const before = byCollection(previous), after = byCollection(next)
  const same = (left,right) => left.size === right.size && [...left].every(([id,value])=>right.has(id)&&jsonEqual(value,right.get(id)))
  let count=0, resources=0, tasks=0, events=0
  const reserve = members => {
    const additionalTasks=members.reduce((sum,row)=>sum+row.taskKeys.length,0)
    const additionalEvents=members.reduce((sum,row)=>sum+row.eventKeys.length,0)
    if (count>=64 || resources+members.length>50_000 || tasks+additionalTasks>10_000 || events+additionalEvents>10_000) return false
    ++count;resources+=members.length;tasks+=additionalTasks;events+=additionalEvents
    return true
  }
  for (const entry of live?.collections || []) if (!reserve(entry.resources)) return live
  const retained = missing.filter(({href,resources:members})=>{
    const a=before.get(href), b=after.get(href)
    if (!candidates.has(href) || !a || !b || !same(a.collections,b.collections) || !same(a.records,b.records)) return false
    return reserve(members)
  })
  return retained.length ? {...(live || prior),collections:[...(live?.collections || []),...retained]} : live
}

const restoreMessages = {
  TIMEOUT:'Saved source data is still loading. The saved view remains available.',
  CACHE_UNREADABLE:'Saved source data could not be read. Refresh to retry.',
}
export function sourceRestoreFailure(status, code) {
  if (status.permissionDenied || status.revokedCollectionIds?.length || status.state==='error' && afterSourceArchiveRead(status)===status) return status
  return {...status,state:status.state==='connected'?'connected':'error',errorCode:code,errorStage:'local-cache',message:restoreMessages[code]}
}
export function afterSourceArchiveRead(status) {
  // An older archive or launch header can contain a transient *read* error.
  // A successful read proves recovery of that operation only. Preserve a
  // previous write failure, network failure or denial until its own retry.
  if (status.errorStage!=='local-cache' || !Object.hasOwn(restoreMessages,status.errorCode) ||
      status.message!==restoreMessages[status.errorCode] || status.permissionDenied || status.revokedCollectionIds?.length) return status
  const {errorStage,errorCode,message,...rest} = status
  return {...rest,state:Number.isFinite(Date.parse(status.lastSyncedAt))?'connected':'unavailable'}
}

export const compactCopy = (value, depth = 0) => {
  if (depth > 24) throw problem('The source cache is nested too deeply.', 'CACHE_FORMAT')
  if (Array.isArray(value)) return value.map(item => item === undefined ? null : compactCopy(item, depth + 1))
  if (value && typeof value === 'object') {
    if (![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw problem('The source cache contains a non-JSON object.', 'CACHE_FORMAT')
    return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined).map(([key, item]) => [key, compactCopy(item, depth + 1)]))
  }
  if (['function', 'symbol', 'bigint'].includes(typeof value)) throw problem('The source cache contains a non-JSON value.', 'CACHE_FORMAT')
  return value
}

/** Preserve verified document ordinals across insertions. Only current edit bases
 * enter the new generation, including distinct versions of the same resource. */
export function compactSourceCache(value, previous) {
  const priorByHref = new Map(), currentByHref = new Map(), wanted = []
  if (previous?.version === 2 && previous.accountKey === value.accountKey) {
    previous.rawDocuments.forEach((doc,index) => {
      const key = doc.source + '\0' + doc.href
      if (!priorByHref.has(key)) priorByHref.set(key,[])
      priorByHref.get(key).push({doc,index})
    })
  }
  const encoder = new TextEncoder()
  const references = value.records.map(record => {
    const raw = record.remote?.raw, href = record.remote?.href
    if (!['tasks','calendar'].includes(record.source) || typeof raw !== 'string' || typeof href !== 'string') return
    const key = record.source + '\0' + href
    if (!currentByHref.has(key)) currentByHref.set(key,[])
    const versions = currentByHref.get(key)
    let ref = versions.find(item => item.doc.raw === raw)
    if (!ref) {
      const prior = priorByHref.get(key)?.find(item => item.doc.raw === raw)
      ref = {key, index:prior?.index, doc:prior?.doc ?? {source:record.source,href,raw,bytes:encoder.encode(raw).length}}
      wanted.push(ref)
      versions.push(ref)
    }
    return ref
  })

  const rawDocuments = new Array(wanted.length)
  for (const ref of wanted) {
    if (ref.index < rawDocuments.length) rawDocuments[ref.index] = ref.doc
    else ref.index = undefined
  }
  // When an edit replaces the old body, the same href can normally keep its slot.
  for (const ref of wanted) {
    if (ref.index !== undefined) continue
    const old = priorByHref.get(ref.key)?.find(({index}) => index < rawDocuments.length && !rawDocuments[index])
    if (old) {ref.index = old.index; rawDocuments[ref.index] = ref.doc}
  }
  let free = 0
  for (const ref of wanted) {
    if (ref.index !== undefined) continue
    while (rawDocuments[free]) free++
    ref.index = free
    rawDocuments[free++] = ref.doc
  }
  const records = value.records.map((record,i) => {
    if (!references[i]) return record
    const {raw,...remote} = record.remote
    return {...record,remote:{...remote,rawRef:references[i].index}}
  })
  return compactCopy({...value,version:2,records,rawDocuments})
}

/** Corrupt view preferences must never make valid shared metadata unreadable. */
export function normalizeDeviceState(value) {
  let parsed
  try { parsed = parseScopePreferences(JSON.stringify({version: value?.scopePreferencesVersion === 2 ? 2 : 1, scopes: value?.scopes})) }
  catch { parsed = parseScopePreferences('') }
  return {scopeId: safeId(value?.scopeId) ? value.scopeId : 'all', scopePreferencesVersion: 2, scopes: {...parsed.scopes}}
}


export function syncHealth(state, {online = true, refreshing = false, syncing = false, authorizing = false, lastSuccessfulRefresh = null, now = Date.now()} = {}) {
  if (!online || !state?.connection.connected) return 'offline'
  if (refreshing || syncing || authorizing) return 'syncing'
  if (['error', 'conflict', 'recovery'].includes(state.storage.syncStatus)) return 'error'
  if (lastSuccessfulRefresh === null || now - lastSuccessfulRefresh > STALE_AFTER_MS || state.statuses.some(status => status.state === 'error' || status.metadataStale || status.state === 'unavailable' && status.count > 0)) return 'stale'
  if (state.storage.syncStatus !== 'synced') return 'pending'
  return 'synced'
}

export function refreshDue(lastSuccessfulRefresh, now, trigger) {
  return trigger === 'online' || trigger === 'manual' || lastSuccessfulRefresh === null || now - lastSuccessfulRefresh > (trigger === 'resume' ? RESUME_REFRESH_MS : REFRESH_INTERVAL_MS - 1)
}
