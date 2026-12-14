import {isClosed} from './planner.mjs'
import {HIGH_PRIORITY, isHighTaskPriority} from './native-importance.mjs'
import {widgetCalendarClock} from './widget-calendar.mjs'
import {validDay} from './calendar-date-context.mjs'
import {httpEtag} from './http-etag.mjs'

export const priorityQuadrants = [
  {id:'focus-now', label:'Focus now', cell:0, color:'#d74a4a'},
  {id:'important', label:'Important', cell:1, color:'#c97820'},
  {id:'handle-soon', label:'Handle soon', cell:2, color:'#3687ca'},
  {id:'revisit-later', label:'Revisit later', cell:3, color:'#41935d'},
]
const quadrantMarkers = priorityQuadrants.map(({label,cell,color})=>({label,cell,color}))
const importanceMarker = {label:HIGH_PRIORITY}
const work = record => record?.kind === 'task' || record?.kind === 'card'
const hour = 3600000
export function normalizePriorityUrgencyHours(raw) {
  return typeof raw === 'number' && raw >= 0 && Number.isSafeInteger(raw*hour) ? raw : 48
}
export function isImportant(record) {
  return work(record) && (record.tags?.includes(HIGH_PRIORITY) === true ||
    record.kind === 'card' && record.tagDetails?.some(tag => tag.title === HIGH_PRIORITY) === true ||
    record.kind === 'task' && isHighTaskPriority(record.priority))
}
export function priorityEditReason(record, collection, sourceWritable) {
  if (!work(record)) return 'Select a task or Deck card.'
  if (record.readonly || collection?.readonly) return 'This item or its source is read-only.'
  if (!sourceWritable || !collection || record.collectionId !== collection.id) return 'Refresh the source to check write access.'
  if (record.kind === 'task' && !httpEtag(record.etag)?.startsWith('"')) return 'Refresh the task to get its current version.'
  return ''
}
// Widgets supply a specific device zone. Reuse its daylight-saving-aware date boundaries.
let cachedZone, zonedClock
function urgentFrom(record, hours, timeZone) {
  const due = record.due
  if (!due) return NaN
  let deadline
  if (validDay(due)) {
    if (timeZone) {
      if (cachedZone !== timeZone) {
        zonedClock = widgetCalendarClock(timeZone)
        cachedZone = timeZone
      }
      deadline = +zonedClock.parse(due)
    } else deadline = Date.parse(due+'T00:00:00')
  } else deadline = Date.parse(due)
  return deadline - normalizePriorityUrgencyHours(hours)*hour
}
export function nextPriorityChangeAt(record, now, hours, timeZone) {
  if (!work(record) || isClosed(record)) return null
  const boundary = urgentFrom(record,hours,timeZone)
  return boundary > now ? boundary : null
}
export function priorityQuadrant(record, now, hours, timeZone) {
  if (!work(record) || isClosed(record)) return null
  const urgent = urgentFrom(record,hours,timeZone) <= now
  return priorityQuadrants[(isImportant(record) ? 0 : 2) + (urgent ? 0 : 1)]
}
export function priorityMarker(record, now, hours, showPriorityQuadrant, timeZone) {
  if (showPriorityQuadrant) {
    const quadrant = priorityQuadrant(record,now,hours,timeZone)
    return quadrant ? quadrantMarkers[quadrant.cell] : null
  }
  return isImportant(record) ? importanceMarker : null
}

export function priorityGroups(records,now,hours,timeZone) {
  const groups = priorityQuadrants.map(quadrant=>({...quadrant,records:[]}))
  for (const record of records) {
    const quadrant = priorityQuadrant(record,now,hours,timeZone)
    if (quadrant) groups[quadrant.cell].records.push(record)
  }
  return groups
}

/** Counts use every known edge, even if a prerequisite is outside the visible scope. */
export function priorityRelationships(records, relations) {
  const byId = new Map(records.map(record => [record.id,record]))
  const blockers = new Map(), result = new Map()
  function add(id, record, direction, label) {
    if (!result.has(id)) result.set(id,[])
    result.get(id).push({record,direction,label})
  }
  for (const edge of relations) {
    if (edge.type !== 'depends_on' || !edge.fromId || !edge.toId) continue
    const prerequisite = byId.get(edge.toId)
    if (prerequisite && isClosed(prerequisite)) continue
    if (!blockers.has(edge.fromId)) blockers.set(edge.fromId,new Set())
    blockers.get(edge.fromId).add(edge.toId)
  }
  for (const [dependentId, ids] of blockers) {
    const dependent = byId.get(dependentId)
    if (!dependent || isClosed(dependent)) continue
    for (const id of ids) {
      const prerequisite = byId.get(id)
      if (!prerequisite) continue
      add(dependentId,prerequisite,'incoming','Waiting for')
      add(id,dependent,'outgoing',ids.size === 1 ? 'Unblocks' : 'Needed by')
    }
  }
  return result
}

/** Timelines also count closed and unavailable peers. Preserve direction even
 * when we do not have enough information to claim a work item is unblocked. */
export function dependencySummaries(records,relations){
  const named=priorityRelationships(records,relations)
  const byId=new Map(records.map(record=>[record.id,record]))
  const peers=new Map(),summaries=new Map()
  function add(id,peerId,direction){
    if(!peers.has(id))peers.set(id,new Map())
    peers.get(id).set(peerId,direction)
  }
  for(const {type,fromId,toId} of relations){
    if(type!=='depends_on'||!fromId||!toId||fromId===toId)continue
    add(fromId,toId,'incoming')
    add(toId,fromId,'outgoing')
  }
  for(const [id,links] of peers){
    const labels=new Map(named.get(id)?.map(({record,label})=>[record.id,label]))
    const edges=[],counts={incoming:0,outgoing:0}
    for(const [peerId,direction] of links){
      counts[direction]++
      const title=byId.get(peerId)?.title||'unavailable item'
      const label=labels.get(peerId)||(direction==='incoming'?'Prerequisite':'Dependent')
      edges.push({id:peerId,direction,title,description:label+' '+title})
    }
    summaries.set(id,{...counts,edges,description:edges.map(edge=>edge.description).join(' · ')})
  }
  return summaries
}

export function priorityBookings(records,relations,now) {
  const events = new Map(records.filter(record => record.kind==='event' && !isClosed(record) && record.status?.toUpperCase()!=='CANCELLED').map(record => [record.id,record]))
  const result = new Map()
  const instant = value => validDay(value) ? Date.parse(value+'T00:00:00') : Date.parse(value)
  for (const edge of relations) {
    if (edge.type !== 'scheduled_during') continue
    const event = events.get(edge.fromId) || events.get(edge.toId)
    if (!event?.start) continue
    const start = instant(event.start), end = instant(event.end || event.start)
    if (!Number.isFinite(start) || !Number.isFinite(end) || (start === end ? start < now : end <= now)) continue
    const id = event.id === edge.fromId ? edge.toId : edge.fromId
    if (!result.has(id) || instant(event.start) < instant(result.get(id).start)) result.set(id,event)
  }
  return result
}

export function unresolvedPriorityBookings(records,relations) {
  const known=new Set(records.map(record=>record.id)), missing=new Set()
  for(const edge of relations){
    if(edge.type!=='scheduled_during')continue
    if(!known.has(edge.fromId))missing.add(edge.toId)
    if(!known.has(edge.toId))missing.add(edge.fromId)
  }
  return missing
}
