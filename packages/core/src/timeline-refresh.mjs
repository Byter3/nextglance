import {normalizeCalendarWindow} from './history.mjs'
import {optionalMetadata, validCollection, validRecord} from './source-refresh.mjs'

export const TIMELINE_SOURCES = Object.freeze(['tasks', 'calendar', 'deck'])

export function normalizeTimelineScope(value) {
  const window = normalizeCalendarWindow(value)
  if (!window) return null
  const ids = value.collectionIds
  if (ids === null) return {...window, collectionIds:null}
  if (!Array.isArray(ids) || ids.length > 256 || !ids.every(id => typeof id === 'string' && id.length > 0 && id.length <= 2048 && !id.includes('\0'))) return null
  return {...window, collectionIds:[...new Set(ids)].sort()}
}

export function timelineRevisionChanged(baseline, observed) {
  return Boolean(baseline && observed && baseline !== observed)
}

export function timelineManualRefreshAvailable({sessionHost, canCheck, canRefresh}) {
  return Boolean(sessionHost && canCheck && canRefresh)
}

/** Anchor by row identity across publications. If removed, retain a nearby survivor. */
export function preserveTimelineScroll(before, after, rowHeight, scroll) {
  if (!before.length || !after.length || rowHeight <= 0 || scroll < 0) return scroll
  const first = Math.min(before.length - 1, Math.floor(scroll / rowHeight))
  const offset = scroll % rowHeight
  const positions = new Map(after.map((id, index) => [id, index]))
  const anchor = before.slice(first).find(id => positions.has(id)) ?? before.slice(0, first).reverse().find(id => positions.has(id))
  return anchor === undefined ? scroll : positions.get(anchor) * rowHeight + offset
}

const selectedSource = source => TIMELINE_SOURCES.includes(source)
const recordKey = record => record.identity ? JSON.stringify([record.identity.source, record.identity.key]) : record.id
const dateValue = value => new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value)
export function inTimelineWindow(event, {from, to}) {
  if (!event.start) return false
  const start = +dateValue(event.start)
  const end = event.end ? +dateValue(event.end) : start
  return start < to && Math.max(end, start + 1) > from
}

/** Merge only verified scope coverage. The full-source timestamp belongs to the full refresh. */
export function mergeTimelineRefresh(current, result, scope) {
  const ids = scope.collectionIds === null ? null : new Set(scope.collectionIds)
  const selected = ({source, collectionId, id}) => selectedSource(source) && (ids === null || ids.has(collectionId ?? id))
  const statuses = new Map(result.statuses.filter(status => selectedSource(status.source)).map(status => [status.source, status]))
  const incomingCollections = new Map(result.collections.filter(item => selected(item) && validCollection(item)).map(item => [item.id, item]))
  const revoked = new Set([...statuses.values()].flatMap(status => status.revokedCollectionIds ?? []))
  const denied = (source, id) => revoked.has(id) || statuses.get(source)?.permissionDenied
  const complete = source => statuses.get(source)?.state === 'connected' && !statuses.get(source)?.metadataStale
  const old = new Map(current.records.map(record => [recordKey(record), record]))
  const incomingRecords = new Map(result.records.filter(record => validRecord(record) && selected(record) && !denied(record.source, record.collectionId) && (record.source !== 'calendar' || inTimelineWindow(record, scope))).map(record => [recordKey(record), record]))
  const records = current.records.flatMap(record => {
    if (statuses.get(record.source)?.permissionDenied || revoked.has(record.collectionId)) return []
    const incoming = incomingRecords.get(recordKey(record))
    if (incoming) return [optionalMetadata(record, {...incoming,id:record.id})]
    if (!selected(record)) return [record]
    if (denied(record.source, record.collectionId) || complete(record.source) && !incomingCollections.has(record.collectionId)) return []
    if (!complete(record.source) || record.source === 'calendar' && !inTimelineWindow(record, scope)) return [incomingCollections.get(record.collectionId)?.readonly && !record.readonly ? {...record,readonly:true} : record]
    return []
  })
  for (const [id, record] of incomingRecords) if (!old.has(id)) records.push(record)
  const collections = current.collections.filter(item => !denied(item.source, item.id) && (!selected(item) || !complete(item.source) || incomingCollections.has(item.id))).map(item => incomingCollections.get(item.id) ?? item)
  const known = new Set(collections.map(item => item.id))
  for (const item of incomingCollections.values()) if (!known.has(item.id) && !denied(item.source, item.id)) collections.push(item)
  const counts = new Map()
  for (const record of records) counts.set(record.source, (counts.get(record.source) ?? 0) + 1)
  const updatedStatuses = (current.statuses ?? []).map(status => {
    const update = statuses.get(status.source)
    if (!update) return status
    const carried = (status.revokedCollectionIds ?? []).filter(id => !incomingCollections.has(id))
    const revokedCollectionIds = [...new Set([...carried, ...(update.revokedCollectionIds ?? [])])]
    const {revokedCollectionIds:previous, ...remaining} = status
    if (scope.collectionIds === null && complete(status.source) && remaining.permissionDenied) {
      delete remaining.permissionDenied
      delete remaining.errorCode
      delete remaining.message
      remaining.state = 'connected'
    }
    return {...remaining, count:counts.get(status.source) ?? 0, ...(revokedCollectionIds.length ? {revokedCollectionIds} : {}), ...(update.permissionDenied ? {permissionDenied:true,state:'error',message:update.message,errorCode:update.errorCode} : {})}
  })
  return {records, collections, statuses:updatedStatuses}
}
