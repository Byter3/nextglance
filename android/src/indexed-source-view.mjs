import {inTimelineWindow} from '@nextspace/core/timeline-refresh.mjs'
import {plannerSettings,scopeMembership} from '@nextspace/core/planner.mjs'
import {organizationMembership} from '@nextspace/core/organization-tags.mjs'
import {jsonEqual,sha256} from '@nextspace/nextcloud-client/runtime.mjs'
import {httpEtag, validResourceLocator} from '@nextspace/nextcloud-client/resource-cache-policy.mjs'
import {cacheKey} from './account-cache-keys.mjs'
import {compactCopy, problem, validRecord} from './foundation.mjs'
import {durableCollection, isOrdinaryDurableEvent} from './durable-edits.mjs'
import {calendarHistoryEvidence} from './calendar-history.mjs'
import {checkedLaunchCheckpoint, launchCheckpoint, launchRecord} from './launch-cache.mjs'
import {createIndexedHeaderFields, sourceViewDigest} from './indexed-source-header.mjs'

const DAY = 86_400_000
const PAGE_ROWS = 256
const CHANGE_BYTES = 384 * 1024
const MAX_ROWS = 200_000
const encoder = new TextEncoder()
const dates = value => /^\d{4}-\d{2}-\d{2}$/.test(value) ? +new Date(value + 'T00:00:00') : Date.parse(value)
const invalid = () => problem('The saved source view could not be read.', 'CACHE_FORMAT')
export const sourceDenied = (statuses, source, id) => statuses.some(status => status.source === source && (status.permissionDenied || status.revokedCollectionIds?.includes(id)))

// The first anchor opens on today. Include enough room for the saved
// Calendar/Timeline zoom, with narrower browsing requests thereafter.
export function initialSourceViewRange(now) {
  const today = new Date(now)
  const from = new Date(today.getFullYear(),today.getMonth(),today.getDate()-7)
  const to = new Date(today.getFullYear(),today.getMonth(),today.getDate()+94)
  return {from:+from,to:+to}
}

function hasDavDetail(record) {
  const remote=record.remote
  return httpEtag(record.etag) && !record.etag.startsWith('W/') && typeof remote?.href==='string' &&
    typeof remote.uid==='string' && remote.uid.length>0 && typeof remote.raw==='string' && remote.raw.length>0 &&
    record.identity?.source===record.source && record.identity.locator===remote.href && Boolean(record.identity.key)
}

function hasEventDetail(record) {
  const scheduling=record.eventScheduling
  return isOrdinaryDurableEvent(record) && !record.readonly && scheduling?.role==='none' && !scheduling.organizer &&
    Array.isArray(scheduling.attendees) && !scheduling.attendees.length && hasDavDetail(record)
}

function hasDeckDetail(record, serverUrl) {
  const {nativeId,stackId,boardId,snapshot,lastModified}=record.remote??{}
  if (record.kind!=='card' || ![nativeId,stackId,boardId].every(id=>/^[1-9]\d*$/.test(String(id))) ||
      String(snapshot?.id)!==String(nativeId) || String(snapshot?.stackId)!==String(stackId) || String(record.stackId)!==String(stackId) ||
      [snapshot.boardId,snapshot.relatedBoard?.id].some(id=>id!=null && String(id)!==String(boardId))) return false
  const path=`/index.php/apps/deck/api/v1.0/boards/${boardId}/stacks/${stackId}/cards/${nativeId}`
  const version=typeof record.etag==='string' && record.etag.length>0 && (!snapshot.ETag || String(snapshot.ETag)===record.etag) ||
    Number.isSafeInteger(lastModified) && lastModified>0 && snapshot.lastModified===lastModified
  return record.identity?.source==='deck' && Boolean(record.identity.key) && record.identity.locator===serverUrl.replace(/\/$/,'')+path &&
    version
}

function forDisk(record, position) {
  const value = {id:record.id,position,record:launchRecord(record)}
  if ((['deck','tasks'].includes(record.source) && record.remote) || hasEventDetail(record)) {
    // Only a targeted native lookup can return these account-private edit
    // details. Keep unusually large rows in the existing validated archive.
    const detail = compactCopy(record)
    if (encoder.encode(JSON.stringify(detail)).length <= 192*1024) value.detail=detail
  }
  if (record.source !== 'calendar') return value
  const start = dates(record.start)
  const end = record.end ? dates(record.end) : start
  if (!Number.isFinite(start) || !Number.isFinite(end)) return value
  return {...value,starts:start,ends:Math.max(start+1,end)}
}

const orderedKeys = (_, value) => value && typeof value === 'object' && !Array.isArray(value)
  ? Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]])) : value
const rowDigest = row => sha256(JSON.stringify([row.record,row.starts,row.ends,row.detail],orderedKeys))

function validTaskDestination(collection, serverUrl) {
  return collection?.source === 'tasks' && durableCollection(collection) &&
    validResourceLocator({kind:'dav',collection:collection.remote.href,href:collection.remote.href.replace(/\/?$/,'/')+'saved-view.ics'},serverUrl)
}

// Fetch candidates for the shared planner selector, including work needed to
// resolve dependencies and explicit project membership across collections.
function scopeCandidates(workspace, collections, scopeId, view) {
  const includeResources = view === 'list'
  if (scopeId === 'all') return {includeResources}
  const {collectionIds,explicit:recordIds}=scopeMembership(workspace,scopeId,collections.map(item=>item.id))
  return {includeResources,linkedNotes:includeResources,collectionIds:[...collectionIds],recordIds:[...recordIds]}
}

/** One worker owns writes. SQLite verifies the revision on every page and
 * publishes the changes atomically, so completed windows cannot cross epochs. */
export function createIndexedSourceView(call) {
  let prior, known
  const fields=createIndexedHeaderFields()
  const invoke = (active, operation, input={}) => call({accountName:active.name,operation,...input})
  const fenced=(active,descriptor)=> (op,input)=>invoke(active,op,{
    stamp:descriptor.stamp,...(descriptor.revision?{revision:descriptor.revision}:{}),...input,
  })
  async function read(active, window, {calendarOnly=false, collectionIds=null, scopeId, view, scopeWorkspace, scopeRecords=[], isCurrent=()=>true}={}) {
    const key = cacheKey(active), descriptor = await invoke(active,'header')
    if (!isCurrent()) return null
    if (!calendarOnly && !known && typeof descriptor?.stamp==='string') known = {key,...descriptor}
    if (!descriptor?.revision) return null
    const stored=descriptor.header
    if (stored?.accountKey !== key || !Array.isArray(stored.taskDestinations) || stored.taskDestinations.length > 2048 ||
        !stored.taskDestinations.every(item=>validTaskDestination(item,active.serverUrl))) throw invalid()
    if(known?.key!==key)fields.clear()
    const header = await fields.decode(stored,fenced(active,descriptor),isCurrent)
    const {taskDestinations,rowDigest,calendarHistoryDays,acknowledgedSequence,sourceRevision,...checkpoint} = header
    const validated = checkedLaunchCheckpoint({...checkpoint,state:{...checkpoint.state,records:[]}},key)
    const workspace = scopeWorkspace || validated.state.workspace
    const planner = plannerSettings(workspace.planner)
    const selectedView=view??planner.view
    const selectedScope=scopeId??planner.scopeId
    const scoped=!calendarOnly||scopeId!==undefined
    const candidates = scoped ? scopeCandidates(workspace,validated.state.collections,selectedScope,selectedView) : {collectionIds}
    // List is an undated view. Explicitly opening it requests the stored
    // Calendar rows for that scope, including history outside today's window.
    const listHistory=selectedView==='list' && (!calendarOnly||scopeId!==undefined)
    const records = [], ids = new Set(), collectionScope = collectionIds && new Set(collectionIds)
    async function readPages(query,includeRelated=false) {
      const candidateCollections = query.collectionIds && new Set(query.collectionIds)
      const related = new Set(query.recordIds), pageIds=new Set()
      let after = -1
      for (;;) {
        // Projected all-day records use local dates. Padding admits the former
        // timezone's saved index entries and the portable predicate trims them.
        const page = await invoke(active,'rows',{revision:descriptor.revision,from:listHistory?-8_640_000_000_000_000:window.from-DAY,to:listHistory?8_640_000_000_000_000:window.to+DAY,after,includeWork:!calendarOnly,...query})
        if (!isCurrent()) return
        if (!Array.isArray(page?.records) || page.records.length > PAGE_ROWS || pageIds.size+page.records.length > MAX_ROWS) throw invalid()
        for (const record of page.records) {
          if (!validRecord(record) || pageIds.has(record.id) || record.identity !== undefined ||
              record.remote && !(record.source==='notes' && Object.keys(record.remote).length===1 && typeof record.remote.category==='string')) throw invalid()
          pageIds.add(record.id)
          if (ids.has(record.id) || candidateCollections && !candidateCollections.has(record.collectionId) && !related.has(record.id) && !(query.linkedNotes&&record.source==='notes')) continue
          if (record.source==='calendar' && ((!includeRelated&&collectionScope&&!collectionScope.has(record.collectionId))||!listHistory&&!inTimelineWindow(record,window))) continue
          ids.add(record.id)
          records.push({...record,readonly:true})
        }
        if (page.after === undefined) break
        if (!page.records.length || !Number.isSafeInteger(page.after) || page.after <= after || page.after >= MAX_ROWS) throw invalid()
        after = page.after
      }
    }
    await readPages(candidates)
    if (!isCurrent()) return null
    if (scoped && selectedScope!=='all') {
      // Only pull direct context for this Space, including linked events in
      // other calendars. Unrelated Spaces can have thousands of their own links.
      const baseRows=calendarOnly?[...scopeRecords,...records]:records
      const base=organizationMembership(workspace,baseRows).scopes.get(selectedScope) || new Set()
      const missing=new Set()
      const add=id=>{if(id&&!ids.has(id))missing.add(id)}
      for(const edge of workspace.relations){
        if(base.has(edge.fromId))add(edge.toId)
        if(base.has(edge.toId))add(edge.fromId)
      }
      for(const record of baseRows)if(base.has(record.id))for(const id of record.nativeDependencies??record.nativeDependents??record.nativeRelatedIds??[])add(id)
      const related=[...missing]
      for(let offset=0;offset<related.length;offset+=700){
        await readPages({collectionIds:[],recordIds:related.slice(offset,offset+700),includeResources:true},true)
        if (!isCurrent()) return null
      }
    }
    // Source freshness/status counts describe the committed source snapshot,
    // not just the intersecting indexed Calendar rows.
    const counts = new Map(header.state.statuses.map(status=>[status.source,Number.isSafeInteger(status.count)&&status.count>=0?status.count:0]))
    return {
      state:{...validated.state,records,
        statuses:validated.state.statuses.map(status=>({...status,count:status.permissionDenied?0:counts.get(status.source)||0}))},
      taskDestinations,calendarHistoryDays:calendarHistoryEvidence(calendarHistoryDays),
    }
  }
  async function save(active, state, {isCurrent=()=>true,calendarHistoryDays=undefined,acknowledgedSequence=undefined,sourceRevision=undefined}={}) {
    const key = cacheKey(active)
    if (!isCurrent() || state.records.length > MAX_ROWS) return false
    if (prior && prior.key !== key) prior = undefined
    if (known?.key!==key) {
      fields.clear()
      const descriptor = await invoke(active,'header')
      if (!isCurrent()) return false
      if (typeof descriptor?.stamp!=='string') throw invalid()
      known = {key,...descriptor}
    }
    const taskRead = state.statuses.some(status=>status.source==='tasks'&&status.state==='connected'&&Number.isFinite(Date.parse(status.lastSyncedAt)))
    const taskDestinations = taskRead
      ? state.collections.filter(collection=>validTaskDestination(collection,active.serverUrl)&&!sourceDenied(state.statuses,'tasks',collection.id))
      : []
    const history=calendarHistoryEvidence(calendarHistoryDays)
    const headerFor=rowDigest=>fields.encode({...launchCheckpoint({...state,records:[],workspace:undefined,theme:undefined},key),taskDestinations:compactCopy(taskDestinations),rowDigest,
      ...(history!==undefined?{calendarHistoryDays:history}:{}),...(Number.isSafeInteger(acknowledgedSequence)&&acknowledgedSequence>=0?{acknowledgedSequence}:{}),
      ...(sourceRevision?{sourceRevision}:{})},{workspace:state.workspace,theme:state.theme},known.header,fenced(active,known),isCurrent)
    // Both headers were committed against the same immutable private generation.
    // An acknowledged individual row patch invalidates this proof in SQLite.
    if(sourceRevision && known.header?.sourceRevision===sourceRevision && known.header.rowDigest && known.revision){
      const header=await headerFor(known.header.rowDigest)
      if(!jsonEqual(header,known.header)){
        const reply=await invoke(active,'updateHeader',{revision:known.revision,stamp:known.stamp,header})
        if(!isCurrent() || typeof reply?.revision!=='string')return false
        known={...known,header,revision:reply.revision}
      }
      return true
    }
    let previous = prior
    // Foreground state replaces the source array on publication. A planner
    // navigation, status or theme update only changes the index header.
    const sourceRows = state.records
    const sameRows = previous?.sourceRows === sourceRows
    const next = sameRows ? previous.records : new Map()
    if (!sameRows) for (const record of sourceRows) {
      const old = previous?.records.get(record.id)
      // A full refresh can publish equivalent rows in new objects. Reuse
      // the indexed data and its digest when the actual contents match.
      if (old?.record && jsonEqual(old.record,record)) {
        next.set(record.id,old.record===record?old:{...old,record})
        continue
      }
      const row = forDisk(record,0)
      const digest = rowDigest(row)
      next.set(record.id,{record,position:old?.position,row:{...row,digest},digest})
    }
    const fingerprint = sameRows ? previous.fingerprint : await sourceViewDigest([...next.values()].map(entry=>entry.digest).join(''))
    const header=await headerFor(fingerprint)
    let changes = [], nextPosition = previous?.nextPosition
    if (fingerprint === known.header?.rowDigest && known.revision) {
      if (!jsonEqual(header,known.header)) {
        const result = await invoke(active,'updateHeader',{revision:known.revision,stamp:known.stamp,header})
        if (!isCurrent() || typeof result?.revision!=='string') return false
        known = {...known,header,revision:result.revision}
      }
      prior = {...previous,key,records:next,sourceRows,fingerprint}
      return true
    } else {
      // On the first changed publication after a restart, read only native
      // row IDs, positions and digests. The matching bodies stay in SQLite.
      if (known.revision && nextPosition===undefined) {
        const manifest = new Map()
        let after = -1
        for (;;) {
          const page = await invoke(active,'manifest',{revision:known.revision,after})
          if (!isCurrent()) return false
          if (!Array.isArray(page?.entries) || page.entries.length>PAGE_ROWS) throw invalid()
          for (const [id,position,digest] of page.entries) {
            if (typeof id!=='string' || manifest.has(id) || !Number.isSafeInteger(position) || position<=after || position>MAX_ROWS) throw invalid()
            manifest.set(id,{position,digest})
            after=position
          }
          if (!page.more) break
          if (!page.entries.length) throw invalid()
        }
        previous={records:manifest}
        nextPosition=after+1
      }
      const added = previous ? [...next.keys()].reduce((n,id)=>n+Number(!previous.records.has(id)),0) : next.size
      const preservePositions = nextPosition!==undefined && nextPosition+added<=MAX_ROWS
      if (!preservePositions) nextPosition=0
      for (const [id,entry] of next) {
        const old=previous?.records.get(id)
        const position=(preservePositions?old?.position:undefined)??nextPosition++
        next.set(id,{...entry,position})
        if (position!==old?.position || entry.digest!==old?.digest) changes.push({...entry.row,position})
      }
      if (previous) for (const id of previous.records.keys()) if (!next.has(id)) changes.push({id})
    }
    async function write(changes, revision) {
      const begin = await invoke(active,'begin',{header,stamp:known.stamp,...(revision?{revision}:{})})
      if (typeof begin?.token !== 'string') throw invalid()
      const token = begin.token
      let chunk = [], size = 0
      for (const change of changes) {
        if (!isCurrent()) return false
        const bytes = encoder.encode(JSON.stringify(change)).length
        if (chunk.length && (size+bytes > CHANGE_BYTES || chunk.length >= PAGE_ROWS)) {await invoke(active,'append',{token,changes:chunk});chunk=[];size=0}
        chunk.push(change);size+=bytes
      }
      if (chunk.length) await invoke(active,'append',{token,changes:chunk})
      if (!isCurrent()) return false
      const result = await invoke(active,'commit',{token})
      if (!isCurrent() || typeof result?.revision !== 'string') return false
      known={key,stamp:known.stamp,revision:result.revision,header}
      prior = {records:next,key,nextPosition,sourceRows,fingerprint}
      return true
    }
    return write(changes,known.revision)
  }
  async function patch(active, records, {deleted=false,isCurrent=()=>true}={}) {
    // When this process already holds a complete per-row diff baseline, let
    // normal view publication update both its stored rows and its header.
    if (prior?.key === cacheKey(active) || !isCurrent()) return false
    const changes = records.map(record=>{
      if (deleted) return {id:record.id}
      const row=forDisk(record,0)
      return {...row,digest:rowDigest(row)}
    })
    const result = await invoke(active,'patchRows',{changes})
    if (result?.revision && known?.key===cacheKey(active)) known={...known,revision:result.revision,header:undefined}
    return isCurrent() && typeof result?.revision === 'string'
  }
  async function saveNavigation(active,state,{isCurrent=()=>true}={}) {
    const key=cacheKey(active)
    if (known?.key!==key || !isCurrent()) return false
    const current=await invoke(active,'header')
    if (!isCurrent() || !current.revision || current.stamp!==known.stamp || current.header?.accountKey!==key) return false
    const saved=current.header
    const header=await fields.encode({...saved,state:{...saved.state,revision:state.revision,deviceState:state.deviceState}},
      {workspace:state.workspace},saved,fenced(active,current),isCurrent)
    if (jsonEqual(header,saved)) return true
    const result=await invoke(active,'updateHeader',{revision:current.revision,stamp:current.stamp,header})
    if (!isCurrent() || typeof result?.revision!=='string') return false
    known={key,header,revision:result.revision,stamp:current.stamp}
    return true
  }
  async function readDetail(active,preview,isCurrent) {
    if (known?.key!==cacheKey(active) || !isCurrent()) return null
    const descriptor=await invoke(active,'header')
    if (!descriptor.revision || descriptor.stamp!==known.stamp || !isCurrent()) return null
    const {record}=await invoke(active,'detail',{id:preview.id,revision:descriptor.revision})
    if (!isCurrent() || !record) return null
    if (!validRecord(record) || !(['tasks','deck'].includes(record.source) || hasEventDetail(record)) || record.id!==preview.id ||
        record.source!==preview.source || record.kind!==preview.kind || record.collectionId!==preview.collectionId) throw invalid()
    if (!jsonEqual({...launchRecord(record),readonly:true},{...launchRecord(preview),readonly:true})) return null
    if (record.readonly) return record
    const href=record.remote?.href
    const writable=record.source==='deck' ? hasDeckDetail(record,active.serverUrl)
      : hasDavDetail(record) && validResourceLocator({kind:'dav',collection:href.slice(0,href.lastIndexOf('/')+1),href},active.serverUrl)
    return writable ? record : {...record,readonly:true}
  }
  const reset = () => {prior=undefined;known=undefined;fields.clear()}
  async function clear(active) {
    reset()
    await invoke(active,'clear')
  }
  const certifiesSource=(active,revision)=>Boolean(revision && known?.key===cacheKey(active) && known.revision && known.header?.rowDigest && known.header.sourceRevision===revision)
  return {read,readDetail,save,saveNavigation,patch,clear,reset,certifiesSource}
}
