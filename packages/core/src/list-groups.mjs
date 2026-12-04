import {isClosed} from './planner.mjs'

/** Attention shortcuts use the full relation graph even when their target is in a different Space. */
export function listPageRecords(model, source, attention, relations, recordsById) {
  if (!model) return []
  let items = model.records
  if (attention === 'blocked') {
    const blocked = new Set()
    for (const edge of relations) {
      if (edge.type !== 'depends_on') continue
      const target = recordsById?.get(edge.toId)
      if ((target?.kind === 'task' || target?.kind === 'card') && !target.completed) blocked.add(edge.fromId)
    }
    items = model.actions.filter(record => !isClosed(record) && blocked.has(record.id))
  } else if (['overdue', 'today', 'undated'].includes(attention)) {
    items = model[attention]
  }
  return source === 'all' ? items : items.filter(record => record.source === source)
}

export function listDateValue(record) {
  if (record.kind === 'task' || record.kind === 'card') return record.due
  if (record.kind === 'event') return record.start
}

/** The date reader supplies the viewer's time zone and localized day labels. */
export function listDueGroups(records, date) {
  const groups = new Map()
  const days = new Map()
  for (const record of records) {
    const value = listDateValue(record)
    if (!days.has(value)) days.set(value,date.day(value))
    const day = days.get(value)
    const id = !day ? 'undated' : day < date.today ? 'overdue' : day
    let group = groups.get(id)
    if (!group) {
      const title = id === 'undated' ? 'Not scheduled' : id === 'overdue' ? 'Earlier'
        : id === date.today ? 'Today' : date.display(day)
      group = {id, title, records:[]}
      groups.set(id, group)
    }
    group.records.push(record)
  }
  const order = id => id === 'overdue' ? '' : id
  return [...groups.values()].sort((a,b) => order(a.id).localeCompare(order(b.id)))
}

export function visibleListGroups(groups, collapsed, limit) {
  let remaining = limit
  let hiddenByLimit = 0
  const visible = []
  for (const group of groups) {
    const folded = collapsed.has(group.id)
    const count = group.records.length
    const shown = folded ? [] : group.records.slice(0, remaining)
    if (!folded) hiddenByLimit += count - shown.length
    if (folded || shown.length) visible.push({...group, count, folded, records:shown})
    remaining -= shown.length
  }
  return {groups:visible, hiddenByLimit}
}
