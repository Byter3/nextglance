import {shiftTimelineDate} from './timeline-edit.mjs'

const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
const parse = value => new Date(isDate(value) ? `${value}T00:00:00` : value)

/** A cached item can gain write authority while a finger is held. Keep the
 * dates the user saw and any native identity/version already available. */
export function matchesDragRecord(pressed, current) {
  return Boolean(current && ['id','source','kind','collectionId','start','end','due','allDay'].every(field=>pressed[field]===current[field])
    && (!pressed.identity?.key || pressed.identity.key===current.identity?.key)
    && (!pressed.etag || pressed.etag===current.etag)
    && (!pressed.updatedAt || pressed.updatedAt===current.updatedAt))
}

export function matchesDragPlan(pressed, current) {
  return Boolean(current && pressed && ['id','recordId','start','end'].every(field=>pressed[field]===current[field]))
}

/** Display geometry can include a minimum height or an implicit end for a point. */
export function calendarCanResize(record) {
  if (!record || !['event', 'task', 'card'].includes(record.kind)) return false
  const end = record.kind === 'event' ? record.end : record.due
  return Boolean(record.start && end && +parse(record.start) < +parse(end))
}

function shiftBoundary(value, days, minutes) {
  const moved = shiftTimelineDate(value, days)
  return moved && !isDate(value) ? new Date(+parse(moved) + minutes * 60000).toISOString() : moved
}

/** A calendar drag separates whole local days from snapped elapsed minutes.
 * This keeps the grabbed wall-clock hour across DST while retaining duration. */
export function calendarMoveEdit(record, days, minutes = 0, edge = 'move') {
  if (!record || !['event', 'task', 'card'].includes(record.kind) || !Number.isInteger(days) || !Number.isFinite(minutes)) return null
  const minuteDelta = record.allDay ? 0 : Math.round(minutes / 15) * 15
  if (!days && !minuteDelta) return null
  const event = record.kind === 'event', lastKey = event ? 'end' : 'due'
  const first = record.start, last = record[lastKey]
  if (!first && !last || [first, last].some(value => value && !Number.isFinite(+parse(value)))) return null
  const edit = {id:record.id, ...(record.etag ? {etag:record.etag} : {})}
  if (edge !== 'move') {
    if (!['start', 'end'].includes(edge) || !calendarCanResize(record)) return null
    edit.start = edge === 'start' ? shiftBoundary(first, days, minuteDelta) : first
    edit[lastKey] = edge === 'end' ? shiftBoundary(last, days, minuteDelta) : last
    const interval = +parse(edit[lastKey]) - +parse(edit.start)
    // Both native VTODO and VEVENT writes require a finish after DTSTART.
    // A work row's inclusive display day is already encoded by calendarItem.
    if (interval <= 0) return null
  } else {
    if (first) edit.start = shiftBoundary(first, days, minuteDelta)
    if (last) edit[lastKey] = shiftBoundary(last, days, minuteDelta)
  }
  if (edge === 'move' && first && last && !isDate(first) && !isDate(last) && !record.allDay) {
    const duration = +parse(last) - +parse(first)
    if (duration < 0) return null
    // An implicit instantaneous event must not acquire a zero-duration DTEND.
    if (event && duration === 0) delete edit.end
    else edit[lastKey] = new Date(+parse(edit.start) + duration).toISOString()
  }
  if (event) edit.allDay = Boolean(record.allDay || isDate(first))
  if (Object.entries(edit).every(([key, value]) => key === 'id' || key === 'etag' || key === 'allDay' || value === record[key])) return null
  return edit
}

export function calendarPlanMove(plan, days, minutes = 0, edge = 'move') {
  const edit = calendarMoveEdit({...plan, kind:'event'}, days, minutes, edge)
  return edit?.start && edit.end ? {id:plan.id,start:edit.start,end:edit.end} : null
}
