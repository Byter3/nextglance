import {validResourceLocator, httpEtag} from './resource-cache-policy.mjs';
import {byteLength} from './runtime.mjs';
import {normalizeCalendarHistoryDays, normalizeCalendarWindow} from '@nextspace/core/history.mjs';
import {DAV_SCAN_LIMITS} from './dav-scan-policy.mjs';

const DAY = 86_400_000;
export const DAV_PROJECTION_VERSION = 6;
const sources = {VTODO: 'tasks', VEVENT: 'calendar'};
const keyField = {tasks: 'taskKeys', calendar: 'eventKeys'};
const text = value => typeof value === 'string' && value.length > 0 && value.length <= 16384 && !/[\u0000-\u001f]/.test(value);
const unique = values => new Set(values).size === values.length;
export function davProjectionWindow(now, {calendarHistoryDays = 14, calendarWindow} = {}) {
  if (!Number.isFinite(now) || !Number.isFinite(new Date(now).getTime())) throw new TypeError('A valid projection instant is required.');
  if (calendarWindow !== undefined) {
    const window = normalizeCalendarWindow(calendarWindow);
    if (!window) throw new TypeError('A bounded Calendar date range is required.');
    return window;
  }
  const day = Math.floor(now / DAY) * DAY;
  const days = normalizeCalendarHistoryDays(calendarHistoryDays), earliest = Date.parse('0001-01-01T00:00:00Z');
  return {from: days === null ? earliest : Math.max(earliest, day - days * DAY), to: day + 91 * DAY};
}
export function checkedDavToken(value) {
  return value && ['sync-token', 'ctag'].includes(value.kind) && typeof value.value === 'string' && value.value.trim() && value.value.length <= 4096 && !/[\u0000-\u001f]/.test(value.value) ? {kind: value.kind, value: value.value} : null;
}
export function davCheckpointCompatible(checkpoint, calendar, window, selected = ['tasks', 'calendar']) {
  return davInventoryCompatible(checkpoint, calendar, selected) && (!calendar.components.includes('VEVENT') || !selected.includes('calendar') || checkpoint.from === window.from && checkpoint.to === window.to);
}

/** Decide membership in a changed window for already verified event projections.
 * A mixed resource may contain a previously invisible event, and a recurring
 * one may acquire a new occurrence. Both need their original document. */
export function reuseTimedDavEvent(records, window) {
  if (records.length !== 1 || !Number.isFinite(window?.from) || !Number.isFinite(window?.to) || window.from >= window.to) return null;
  const [event] = records;
  if (event?.allDay !== false || !Array.isArray(event.eventScheduling?.attendees) || typeof event.remote?.raw !== 'string' || event.remote.eventStructure || event.remote.recurrenceId) return null;
  if (typeof event.start !== 'string' || !event.start.endsWith('Z') || typeof event.end !== 'string' || !event.end.endsWith('Z')) return null;
  // Normalized rows use UTC even when the source time floats with the device.
  // Re-evaluate those documents in the current timezone on a window change.
  const stamps = event.remote.raw.replace(/\r?\n[ \t]/g, '').match(/^DT(?:START|END)[;:][^\r\n]*/gim);
  if (!stamps?.some(line => /^DTSTART:/i.test(line)) || !stamps.every(line => /^DT(?:START|END):\d{8}T\d{6}Z$/i.test(line))) return null;
  const start = Date.parse(event.start), end = Date.parse(event.end);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  return start < window.to && (end === start ? start >= window.from : end > window.from);
}
/** An unchanged collection token certifies resource membership independently
 * of the display horizon; only the projected occurrences need regenerating. */
export function davInventoryCompatible(checkpoint, calendar, selected = ['tasks', 'calendar']) {
  const token = checkedDavToken(calendar?.token);
  const required = (calendar?.components || []).filter(component => sources[component] && selected.includes(sources[component]));
  return Boolean(checkpoint && token && checkpoint.href === calendar.href && checkpoint.token?.kind === token.kind && checkpoint.token.value === token.value && checkpoint.readonly === Boolean(calendar.readonly) && required.length && required.every(component => checkpoint.components.includes(component)) && checkpoint.components.every(component => calendar.components.includes(component)));
}

/** Validate a private checkpoint against the exact durable rows it certifies.
 * No parsing, network or framework dependencies. Invalid acceleration metadata
 * is discarded independently of valid user records and drafts.
 */
export function checkedDavCheckpoint(value, {accountKey, serverUrl, records = [], collections = []} = {}) {
  if (!value || value.version !== 1 || ![5,DAV_PROJECTION_VERSION].includes(value.projectionVersion) || value.accountKey !== accountKey || !text(accountKey) || !Array.isArray(value.collections) || value.collections.length > 64 || !Array.isArray(records) || !Array.isArray(collections)) return null;
  const recordMap = new Map(), duplicates = new Set(), collectionRecords = new Map();
  for (const record of records) if (record && ['tasks', 'calendar'].includes(record.source) && text(record.identity?.key)) {
    if (recordMap.has(record.identity.key)) duplicates.add(record.identity.key);
    recordMap.set(record.identity.key, record);
    const rows=collectionRecords.get(record.collectionId)||[];rows.push(record);collectionRecords.set(record.collectionId,rows);
  }
  const collectionMap = new Map(collections.map(collection => [collection.id, collection]));
  // Reject ambiguous identities and oversized envelopes globally before
  // recovering individual collections from missing or stale durable rows.
  const hrefs = new Set(), claimedKeys = new Set();
  let total = 0;const keyCounts={tasks:0,calendar:0};
  for (const entry of value.collections) {
    if (text(entry?.href)) {
      if (hrefs.has(entry.href)) return null;
      hrefs.add(entry.href);
    }
    if (!Array.isArray(entry?.resources)) continue;
    if ((total += entry.resources.length) > 50000) return null;
    for (const resource of entry.resources) for (const source of ['tasks', 'calendar']) {
      const keys = resource?.[keyField[source]];
      if (!Array.isArray(keys)) continue;
      if ((keyCounts[source] += keys.length) > 10000) return null;
      for (const key of keys) {
        if (claimedKeys.has(key)) return null;
        claimedKeys.add(key);
      }
    }
  }
  const checkCollection = entry => {
    const token = checkedDavToken(entry?.token);
    if (!entry || !text(entry.href) || !entry.href.endsWith('/') || !validResourceLocator({kind:'dav',collection:entry.href,href:entry.href+'checkpoint-validation'},serverUrl) || !token || typeof entry.readonly !== 'boolean' || !Array.isArray(entry.components) || !entry.components.length || entry.components.length > 2 || !entry.components.every(component => Object.hasOwn(sources, component)) || !unique(entry.components) || !Number.isFinite(entry.from) || !Number.isFinite(entry.to) || entry.from >= entry.to || !Number.isFinite(new Date(entry.from).getTime()) || !Number.isFinite(new Date(entry.to).getTime()) || !Array.isArray(entry.resources) || entry.resources.length > 10000) return null;
    for (const component of entry.components) if (!collections.some(collection => collection.source === sources[component] && collection.remote?.href === entry.href && Boolean(collection.readonly) === entry.readonly)) return null;
    const resourceHrefs = new Set(), allKeys = new Set(), resources = [];
    for (const resource of entry.resources) {
      const locator = {kind: 'dav', collection: entry.href, href: resource?.href};
      if (!validResourceLocator(locator, serverUrl) || resourceHrefs.has(resource.href) || !httpEtag(resource.etag) || resource.etag.startsWith('W/')) return null;
      resourceHrefs.add(resource.href);
      let raw;
      for (const source of ['tasks', 'calendar']) {
        const keys = resource[keyField[source]];
        if (!Array.isArray(keys) || !keys.every(text) || (!entry.components.includes(source === 'tasks' ? 'VTODO' : 'VEVENT') && keys.length)) return null;
        for (const key of keys) {
          const record = recordMap.get(key), collection = collectionMap.get(record?.collectionId);
          if (duplicates.has(key) || allKeys.has(key) || !record || record.source !== source || record.identity?.source !== source || record.identity?.locator !== resource.href || record.remote?.href !== resource.href || collection?.source !== source || collection.remote?.href !== entry.href || record.etag !== resource.etag || typeof record.remote?.raw !== 'string' || typeof record.readonly !== 'boolean' || entry.readonly && !record.readonly || raw !== undefined && raw !== record.remote.raw) return null;
          if (raw === undefined && (!record.remote.raw || byteLength(record.remote.raw) > 2 * 1024 * 1024 || !/^\uFEFF?BEGIN:VCALENDAR(?:\r?\n)/i.test(record.remote.raw) || !/(?:\r?\n)END:VCALENDAR\s*$/i.test(record.remote.raw))) return null;
          raw = record.remote.raw; allKeys.add(key);
        }
      }
      resources.push({href: resource.href, etag: resource.etag, taskKeys: [...resource.taskKeys], eventKeys: [...resource.eventKeys]});
    }
    const revisions=new Map(resources.map(resource=>[resource.href,resource.etag]));
    for(const collection of collections)if(collection.remote?.href===entry.href&&entry.components.includes(collection.source==='tasks'?'VTODO':'VEVENT'))for(const record of collectionRecords.get(collection.id)||[]){
      if(revisions.get(record.remote?.href)===record.etag&&!allKeys.has(record.identity.key))return null;
    }
    return {href: entry.href, token, components: [...entry.components], readonly: entry.readonly, from: entry.from, to: entry.to, resources};
  };
  const checked = value.collections.map(checkCollection).filter(Boolean);
  if (value.collections.length && !checked.length) return null;
  return {version: 1, projectionVersion: value.projectionVersion, accountKey, collections: checked};
}

/** Metadata is only a scheduling hint; remote inventory remains authoritative. */
export function checkedDavResourceIndex(value, collection, serverUrl) {
  const result = new Map();
  if (!Array.isArray(value)) return result;
  for (const entry of value.slice(0, 10000)) if (validResourceLocator({kind: 'dav', collection, href: entry?.href}, serverUrl) && httpEtag(entry.etag) && !entry.etag.startsWith('W/')) result.set(entry.href, entry.etag);
  return result;
}

/** A private archive may still contain the original bodies after an interrupted
 * pass invalidated its collection checkpoints. A fresh inventory must establish
 * access, membership and a matching strong ETag before any body is consumed. */
export function* restoredDavBodies(records, collections, serverUrl) {
  if (!Array.isArray(records) || records.length > DAV_SCAN_LIMITS.inventoryResources) return;
  const candidates = new Map(), identities = new Map();
  for (const record of records) {
    const collection = collections.get(record?.collectionId), href = record?.remote?.href;
    if (!collection || collection.source !== record.source || typeof href !== 'string') continue;
    const identity = record.identity, raw = record.remote.raw, etag = httpEtag(record.etag);
    if (!text(identity?.key) || identity.source !== record.source || identity.locator !== href ||
        !etag || etag.startsWith('W/') || typeof raw !== 'string' || !raw || raw.length > DAV_SCAN_LIMITS.fileBytes) {
      candidates.set(href, null);
      continue;
    }
    if (identities.has(identity.key)) {
      candidates.set(identities.get(identity.key), null);
      candidates.set(href, null);
      continue;
    }
    identities.set(identity.key, href);
    if (candidates.has(href)) {
      const previous = candidates.get(href);
      if (previous && (previous.collection !== collection.remote.href || previous.etag !== etag || previous.raw !== raw)) candidates.set(href, null);
    } else candidates.set(href, {collection: collection.remote.href, href, etag, raw});
  }
  for (const body of candidates.values()) {
    if (!body || !validResourceLocator({kind:'dav',collection:body.collection,href:body.href}, serverUrl) ||
        !/^\uFEFF?BEGIN:VCALENDAR\r?\n/i.test(body.raw) || !/\r?\nEND:VCALENDAR\s*$/i.test(body.raw)) continue;
    const bytes = byteLength(body.raw);
    if (bytes <= DAV_SCAN_LIMITS.fileBytes) yield {...body, bytes};
  }
}
