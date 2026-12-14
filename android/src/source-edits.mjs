import {jsonValue} from '@nextspace/core/planner-schema.mjs'
import {validRecord, validCollection, problem, compactCopy} from './foundation.mjs'
import {nativeKey} from './native-edits.mjs'
import {collectionLocator} from './read-denials.mjs'
import {validResourceLocator} from '@nextspace/nextcloud-client/resource-cache-policy.mjs'

export const SOURCE_EDIT_LIMIT = 128
export const SOURCE_EDIT_BYTES = 16 * 1024 * 1024
const bytes = value => new TextEncoder().encode(JSON.stringify(value)).length
const integer = value => Number.isSafeInteger(value) && value >= 0
const nativeId = value => /^[1-9]\d*$/.test(String(value)) && Number.isSafeInteger(Number(value))
const fail = () => {throw problem('Saved native edits could not be recovered. Their files are preserved; native editing is disabled.', 'CACHE_FORMAT')}
const recoverableReadErrors = ['TIMEOUT', 'CANCELLED', 'UNAVAILABLE', 'CACHE_WRITE']

export function checkedSourceEdits(input, accountKey, serverUrl) {
  jsonValue(input, 0, 24, 4 * 1024 * 1024)
  if (input?.version !== 1 || input.accountKey !== accountKey || !integer(input.sequence) || !Array.isArray(input.entries) || input.entries.length > SOURCE_EDIT_LIMIT || bytes(input) > SOURCE_EDIT_BYTES || Object.keys(input).some(key => !['version','accountKey','sequence','entries'].includes(key))) fail()
  const keys = new Set(), sequences = new Set()
  for (const entry of input.entries) {
    const {record, collection} = entry || {}
    if (!entry || Object.keys(entry).some(key => !['sequence','record','collection','deleted'].includes(key)) || !integer(entry.sequence) || !entry.sequence || entry.sequence > input.sequence || sequences.has(entry.sequence)) fail()
    if (!validRecord(record) || !validCollection(collection) || record.source !== collection.source || record.collectionId !== collection.id || record.identity?.source !== record.source || typeof record.identity?.key !== 'string' || !record.identity.key || !record.remote || !['tasks','calendar','deck','notes'].includes(record.source)) fail()
    if ({tasks:'task',calendar:'event',deck:'card',notes:'note'}[record.source] !== record.kind) fail()
    if (['tasks','calendar'].includes(record.source)) {
      if (typeof record.remote.raw !== 'string' || !record.remote.raw.startsWith('BEGIN:VCALENDAR') || typeof record.remote.uid !== 'string' || !record.remote.uid || !validResourceLocator({kind:'dav',collection:collection.remote?.href,href:record.remote.href},serverUrl)) fail()
      if (record.identity.locator !== undefined && record.identity.locator !== record.remote.href) fail()
    } else if (record.source === 'notes') {
      if (!nativeId(record.remote.nativeId) || typeof record.body !== 'string' || typeof record.remote.category !== 'string' || record.remote.category !== collection.remote?.category || record.fileId !== undefined && String(record.fileId) !== String(record.remote.nativeId)) fail()
      if (record.identity.locator !== undefined && record.identity.locator !== `${serverUrl}/index.php/apps/notes/api/v1/notes/${record.remote.nativeId}`) fail()
    } else if (record.source === 'deck') {
      const remote=record.remote,snapshot=remote.snapshot
      if (![remote.nativeId,remote.boardId,remote.stackId,collection.remote?.nativeId].every(nativeId) || String(remote.boardId)!==String(collection.remote.nativeId) || String(record.stackId)!==String(remote.stackId) || !collection.stacks?.some(stack=>String(stack.id)===String(remote.stackId)) || !snapshot || String(snapshot.id)!==String(remote.nativeId) || String(snapshot.stackId)!==String(remote.stackId) || typeof snapshot.title!=='string' || typeof snapshot.description!=='string') fail()
      if (record.identity.locator !== undefined && record.identity.locator !== `${serverUrl}/index.php/apps/deck/api/v1.0/boards/${remote.boardId}/stacks/${remote.stackId}/cards/${remote.nativeId}`) fail()
    }
    if (entry.deleted !== undefined && entry.deleted !== true) fail()
    const key = nativeKey(record)
    if (keys.has(key)) fail()
    keys.add(key); sequences.add(entry.sequence)
  }
  return structuredClone(input)
}

/** Acknowledged native rows are small durable edits, never a cloud metadata store. */
export function createSourceEdits({cache, key, accountKey, serverUrl}) {
  let value = {version:1,accountKey,sequence:0,entries:[]}, invalid = false
  const validate = input => checkedSourceEdits(input, accountKey, serverUrl)
  validate.requireIntact = true
  async function saveBatch(records, collection, minimumSequence, {isCurrent, fold, withFold = work => work(), deleted = false}) {
    if (invalid) fail()
    const previousSequence = Math.max(value.sequence, minimumSequence || 0)
    const sequence = previousSequence + records.length
    if (!records.length || !integer(sequence)) throw problem('Native edit history reached its sequence limit.', 'CACHE_GENERATION')
    const keys = new Set(records.map(nativeKey))
    const retained = value.entries.filter(entry => !keys.has(nativeKey(entry.record)))
    const next = retained.length + records.length > SOURCE_EDIT_LIMIT ? null : compactCopy({
      version: 1, accountKey, sequence,
      entries: [...retained, ...records.map((record, index) => ({sequence: previousSequence + index + 1, record, collection, ...(deleted===true || deleted instanceof Set && deleted.has(record.id) ? {deleted:true} : {})}))],
    })
    if (!next || bytes(next) > SOURCE_EDIT_BYTES) {
      // Both archive generations must cover these edits before the overlay can
      // be cleared. A failed second rotation leaves existing recovery intact.
      return withFold(async () => {
        await fold(sequence); await fold(sequence)
        const empty = {version:1,accountKey,sequence,entries:[]}
        await cache.save(key,empty,{isCurrent}); value=empty; return sequence
      })
    }
    const checked = validate(next)
    await cache.save(key,checked,{isCurrent}); value=checked; return sequence
  }
  return {
    get invalid() {return invalid},
    coversWatermark(watermark) {
      if (value.sequence <= (watermark ?? 0)) return true
      // Older entries may have been folded into the two source archives and
      // removed from this log. A display index predating that fold needs one.
      return watermark !== undefined && value.entries.some(entry=>entry.sequence<=watermark+1)
    },
    get sequence() {return value.sequence},
    async removeDenied(denials) {
      if(invalid)fail()
      const entries=value.entries.filter(({collection})=>!denials.some(denial=>denial.source===collection.source &&
        (denial.collectionId ? denial.collectionId===collection.id :
          denial.collection===null || !collectionLocator(collection,serverUrl) || collectionLocator(collection,serverUrl)===denial.collection)))
      const cleaned={...value,entries}
      // The backup can still contain a denied edit after the newest slot was folded.
      await cache.save(key,cleaned);value=cleaned;await cache.save(key,cleaned)
    },
    excludes(record){return value.entries.some(entry=>entry.deleted&&(entry.record.id===record.id||record.identity?.key&&nativeKey(entry.record)===nativeKey(record)))},
    async load() {
      try {
        const saved = await cache.load(key, validate)
        if (saved) value = cache.validatedLoads ? saved : validate(saved)
        invalid = false
      } catch (error) {
        if (!recoverableReadErrors.includes(error?.code)) invalid = true
        throw error
      }
    },
    apply(archive) {
      if (invalid) fail()
      const watermark = archive.acknowledgedSequence || 0
      value.sequence = Math.max(value.sequence, watermark)
      const entries = value.entries.filter(entry => entry.sequence > watermark)
      if (!entries.length) return {...archive,acknowledgedSequence:value.sequence}
      const records = new Map(archive.records.map(record => [nativeKey(record),record]))
      const keysById = new Map(archive.records.map(record => [record.id, nativeKey(record)]))
      const collections = new Map(archive.collections.map(collection => [collection.id,collection]))
      const affected = new Set()
      for (const {record,collection,deleted} of entries) {
        const key = nativeKey(record), previous = keysById.get(record.id)
        if (previous && previous !== key) records.delete(previous)
        if (deleted) records.delete(key)
        else records.set(key, structuredClone(record))
        collections.set(collection.id, structuredClone(collection))
        affected.add(collection.remote?.href)
      }
      return {...archive, records:[...records.values()],collections:[...collections.values()],acknowledgedSequence:value.sequence,
        ...(archive.davCheckpoint ? {davCheckpoint:{...archive.davCheckpoint,collections:archive.davCheckpoint.collections.filter(collection=>!affected.has(collection.href))}} : {})}
    },
    save: (record, collection, minimumSequence, options) => saveBatch([record], collection, minimumSequence, options),
    saveBatch,
    async clear() {await cache.remove(key);value={version:1,accountKey,sequence:0,entries:[]};invalid=false},
  }
}
