const DAY = 86_400_000
export const DEFAULT_COMPLETED_DAYS = 14

export function normalizeCalendarHistoryDays(value) {
  return Number.isInteger(value) && value >= 0 && value <= 36_500 ? value : null
}

export function normalizeCompletedDays(value) {
  return value === null ? null : normalizeCalendarHistoryDays(value) ?? DEFAULT_COMPLETED_DAYS
}

export function normalizeCalendarWindow(value) {
  const {from, to} = value || {}
  return Number.isSafeInteger(from) && Number.isSafeInteger(to) && from >= Date.parse('0001-01-01T00:00:00Z') && to <= Date.parse('9999-12-31T00:00:00Z') && to > from && to - from <= 120 * DAY ? {from, to} : null
}

export function paddedCalendarWindow(from, to) {
  return normalizeCalendarWindow({from:from - 7 * DAY,to:to + 7 * DAY}) ?? normalizeCalendarWindow({from,to})
}

/** Read whole local weeks with one week of runway on either side of the visible days. */
export function savedCalendarPanWindow(firstDay, lastDay, daysPerSecond=0) {
  const first=new Date(firstDay),last=new Date(lastDay)
  if (!Number.isFinite(+first)||!Number.isFinite(+last)||+last<+first) return null
  const ordinal=date=>Date.UTC(date.getFullYear(),date.getMonth(),date.getDate())/DAY
  const visibleWeeks=Math.max(1,Math.ceil((ordinal(last)-ordinal(first))/7))
  first.setHours(0,0,0,0)
  first.setDate(first.getDate()-(first.getDay()+6)%7-7)
  const end=new Date(first)
  // The leftmost date can be any day of its week. Reserve that full week,
  // the visible span, and a neighboring week at each edge.
  end.setDate(end.getDate()+(3+visibleWeeks)*7)
  // Two slow page reads can occupy about two seconds. Request extra whole
  // weeks only in the direction of travel, within the normal host range cap.
  const room=Math.max(0,Math.floor((119-(3+visibleWeeks)*7)/7))
  const extra=Math.min(room,7,Math.max(0,Math.ceil(Math.abs(daysPerSecond)*2.5/7)-1))
  if(Number.isFinite(extra)&&extra>0){
    if(daysPerSecond>0)end.setDate(end.getDate()+extra*7)
    else first.setDate(first.getDate()-extra*7)
  }
  return normalizeCalendarWindow({from:+first,to:+end})
}

export function workCompletionVisible(record, days, now, showCancelled = false) {
  if (record.kind === 'task' && String(record.status || '').toUpperCase() === 'CANCELLED') return showCancelled
  if (!['task', 'card'].includes(record.kind) || !record.completed) return true
  const retention = normalizeCompletedDays(days)
  if (retention === null) return true
  if (retention === 0) return false
  const completed = typeof record.completedAt === 'string' ? Date.parse(record.completedAt) : NaN
  return !Number.isFinite(completed) || completed >= now - retention * DAY
}

// Selection uses the civil day and an inclusive elapsed retention cutoff.
// The minute clock itself still drives current-time indicators and priorities.
export function completionSelectionClock(records, days, now, previous) {
  const at = +now
  const day = now.toDateString()
  const offset = now.getTimezoneOffset()
  if (previous && previous.records === records && previous.days === days &&
      previous.day === day && previous.offset === offset &&
      at >= previous.at && at <= previous.validThrough) return previous
  let validThrough = Infinity
  if (days > 0) {
    for (const row of records) {
      if (!row.completed || (row.kind !== 'task' && row.kind !== 'card') ||
          typeof row.completedAt !== 'string') continue
      const expiry = Date.parse(row.completedAt) + days * DAY
      if (expiry >= at && expiry < validThrough) validThrough = expiry
    }
  }
  return {records, days, at, day, offset, validThrough}
}
