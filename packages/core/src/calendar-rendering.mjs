import {calendarAllDayLayout, calendarItem, calendarTimedItems, localCalendarClock} from './calendar-items.mjs'
/** Index each timed item into its intersecting local days once, then pack overlaps.
 * Points and exclusive midnight ends retain the calendar's existing semantics. */
export function calendarTimedLayout(items, days, {minimumMinutes = 27.5, minimumDuration = 0, clock = localCalendarClock} = {}) {
  const starts = days.map(Number), ends = days.map(day => +clock.tomorrow(day))
  const result = new Map(starts.map(start => [start, []]))
  for (const item of items) {
    let low = 0, high = ends.length
    while (low < high) {const middle = (low + high) >>> 1; if (ends[middle] <= item.start) low = middle + 1; else high = middle}
    for (let index = low; index < starts.length && (starts[index] < item.end || item.end === item.start && starts[index] <= item.start); index++) {
      const first = starts[index], last = ends[index]
      if (!(item.start < last && (item.end > first || item.end === item.start && item.start >= first))) continue
      const a = new Date(Math.max(first, item.start)), z = new Date(Math.min(last, item.end))
      const from = clock.minute(a), to = +z === last ? 1440 : clock.minute(z)
      result.get(first).push({...item, from, to: Math.max(from + minimumDuration, to), lane: 0, lanes: 1})
    }
  }
  for (const blocks of result.values()) {
    blocks.sort((a, b) => a.from - b.from || b.to - a.to)
    let cluster = [], maximum = -1
    const arrange = () => {
      const ends = []
      for (const block of cluster) {let lane = ends.findIndex(end => end <= block.from); if (lane < 0) lane = ends.length; ends[lane] = Math.max(block.to, block.from + minimumMinutes); block.lane = lane}
      for (const block of cluster) block.lanes = Math.max(1, ends.length)
    }
    for (const block of blocks) {if (block.from >= maximum && cluster.length) {arrange(); cluster = []} cluster.push(block); maximum = Math.max(maximum, block.to, block.from + minimumMinutes)}
    arrange()
  }
  return result
}

/** Reuse the saved geometry during a drag. A native interval can hide a plan
 * with identical dates, so preview the moved record and its own plans together. */
export function calendarDragLayout(records, plans, days, minimumMinutes) {
  return calendarLayoutSource(records,plans)(days,minimumMinutes)
}

// Keep native dates and overlap lookups across pans and zoom changes. Dates are
// milliseconds. A zero-duration item occupies its starting instant.
function calendarSpanQuery(items) {
  const sorted = items.map((item,ordinal)=>({item,ordinal})).sort((a,b)=>a.item.start-b.item.start)
  const latestEnd = []
  for (const {item} of sorted) latestEnd.push(Math.max(latestEnd.at(-1) ?? -Infinity, item.end, item.start+1))
  return (start,end)=>{
    let low=0, high=sorted.length
    while(low<high){
      const mid=Math.floor((low+high)/2)
      if(latestEnd[mid]<=start)low=mid+1
      else high=mid
    }
    const matches=[]
    for(let i=low;i<sorted.length && sorted[i].item.start<end;i++){
      const entry=sorted[i]
      if(entry.item.end>start || entry.item.end===entry.item.start && entry.item.start>=start)matches.push(entry)
    }
    return matches.sort((a,b)=>a.ordinal-b.ordinal).map(entry=>entry.item)
  }
}

export function calendarLayoutSource(records,plans) {
  const native=records.map(calendarItem).filter(Boolean)
  const allDayItems=calendarSpanQuery(native.filter(item=>item.allDay))
  const timedItems=calendarSpanQuery(calendarTimedItems(records,plans,native))
  const recordOrder = new Map(records.map((record, index) => [record.id, index]))
  const planOrder = new Map(plans.map((plan, index) => [plan.id, records.length + index]))
  const order = item => (item.planned ? planOrder : recordOrder).get(item.id)
  const plansByRecord = new Map()
  for (const plan of plans) {
    if (!plansByRecord.has(plan.recordId)) plansByRecord.set(plan.recordId, [])
    plansByRecord.get(plan.recordId).push(plan)
  }
  return (days,minimumMinutes)=>{
    const dayEnds = days.map(day => +localCalendarClock.tomorrow(day))
    const start=+days[0],end=dayEnds.at(-1)
    const base={
      allDay:calendarAllDayLayout(allDayItems(start,end),days),
      timed:calendarTimedLayout(timedItems(start,end),days,{minimumMinutes})
    }
    return {base,preview:(id,dateEdit,planEdit)=>preview(base,days,dayEnds,minimumMinutes,id,dateEdit,planEdit)}
  }

  function preview(base, days, dayEnds, minimumMinutes, id, dateEdit, planEdit) {
    const record = records[recordOrder.get(id)]
    if (!record || (!dateEdit && !planEdit)) return base
    const moved = dateEdit ? {...record, ...dateEdit} : record
    const sessions = plansByRecord.get(id) || []
    const movedSessions = planEdit ? sessions.map(plan => plan.id === planEdit.id ? {...plan, ...planEdit} : plan) : sessions
    const before = calendarItem(record), after = dateEdit ? calendarItem(moved) : before
    const previousTimed = calendarTimedItems([record], sessions, before ? [before] : [])
    const nextTimed = calendarTimedItems([moved], movedSessions, after ? [after] : [])
    let allDay = base.allDay
    if (dateEdit && (before?.allDay || after?.allDay)) {
      const entries = base.allDay.items.filter(item => item.id !== id)
      if (after?.allDay) entries.push(after)
      entries.sort((a, b) => order(a) - order(b))
      allDay = calendarAllDayLayout(entries, days)
    }

    // Keep untouched days' arrays, including their overlap lanes, by identity.
    // Index changes only over the old and new intervals for this record.
    const timed = new Map(base.timed)
    for (const [index, day] of days.entries()) {
      const start = +day, end = dayEnds[index]
      const intersects = item => item.start < end && (item.end > start || item.end === item.start && item.start >= start)
      if (!previousTimed.some(intersects) && !nextTimed.some(intersects)) continue
      const dayItems = base.timed.get(start).filter(item => item.record.id !== id)
      dayItems.push(...nextTimed.filter(intersects))
      dayItems.sort((a, b) => order(a) - order(b))
      timed.set(start, calendarTimedLayout(dayItems, [day], {minimumMinutes}).get(start))
    }
    return {allDay, timed}
  }
}

/** Render controls near the viewport without changing buffered date geometry. */
export function calendarDateWindow({first, last, days}, overscan = 1) {
  const count = Number.isInteger(days) && days > 0 ? days : 0
  const start = Math.max(0, Math.min(count, Number.isFinite(first) ? Math.floor(first) : 0))
  const end = Number.isFinite(last) && last > start ? Math.min(count, Math.ceil(last)) : Math.min(count, start + 7)
  return {first: Math.max(0, start - overscan), last: Math.min(count, end + overscan)}
}

/** 28px information rows, 3px gaps and 3px top/bottom padding. */
export function calendarLaneWindow({scrollTop, viewportHeight, lanes}, overscan = 2) {
  const count = Number.isInteger(lanes) && lanes > 0 ? lanes : 0
  const top = Math.max(0, Number.isFinite(scrollTop) ? scrollTop : 0)
  const height = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 160
  return {first: Math.min(count, Math.max(0, Math.floor((top - 3) / 31) - overscan)), last: Math.min(count, Math.max(0, Math.ceil((top + height - 3) / 31) + overscan))}
}
