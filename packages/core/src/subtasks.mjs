import {portableRecordId} from './identity.mjs'
import {cardChecklistRows} from './board-checklist.mjs'

const isCard = record => record?.kind === 'card' && record.source === 'deck'
const isTask = record => record?.kind === 'task' && record.source === 'tasks'

function identityIndex(workspace, records) {
  const ids = {deck:new Map(), tasks:new Map()}
  const aliases = {deck:new Map(), tasks:new Map()}
  function add(id, entry) {
    if (!entry?.key || !Object.hasOwn(ids, entry.source)) return
    ids[entry.source].set(entry.key, id)
    const lookup = aliases[entry.source]
    for (const key of entry.aliases || []) lookup.set(key, lookup.has(key) && lookup.get(key) !== id ? null : id)
  }
  for (const entry of workspace.identities || []) add(entry.id, entry)
  for (const record of records) if (record.identity?.source === record.source) add(record.id, record.identity)
  return (source, key) => {
    if (ids[source].has(key)) return ids[source].get(key)
    if (aliases[source].has(key)) return aliases[source].get(key)
    // Preserve an unavailable endpoint using the same qualified, deterministic ID
    // as the native identity projection. Loaded or registered identities win.
    return portableRecordId(source,key)
  }
}

/** Explicit assignment wins over checklist provenance, including intentional detachment. */
export function subtaskRelations(workspace, records = []) {
  const properties = workspace?.properties || {}
  const owners = Object.entries(properties).filter(([,p]) => p && (p.checklistSubtasks || Object.hasOwn(p,'subtaskParentKey')))
  if (!owners.length) return []
  const idFor = identityIndex(workspace, records)
  const cards = new Map(records.filter(isCard).map(card => [card.id,card]))
  const parents = new Map()
  for (const [cardId,property] of owners) {
    const receipts = Object.entries(property.cardTasks || {}).filter(([key]) => property.checklistSubtasks?.[key] === true)
    const card = cards.get(cardId)
    if (card?.body && receipts.length > 1) {
      const positions = new Map(), counts = new Map()
      for (const [index,row] of cardChecklistRows(card).entries()) {
        const occurrence = (counts.get(row.normalized)||0)+1
        counts.set(row.normalized,occurrence)
        positions.set(JSON.stringify([row.normalized,occurrence]),index)
      }
      const position = ({checklist}) => checklist ? positions.get(JSON.stringify([checklist.text,checklist.occurrence])) ?? Infinity : Infinity
      receipts.sort((a,b) => position(a[1]) - position(b[1]))
    }
    for (const [,receipt] of receipts) {
      if (!receipt.checklist || !receipt.taskIdentityKey) continue
      const taskId = idFor('tasks', receipt.taskIdentityKey)
      if (!taskId || Object.hasOwn(properties[taskId] || {},'subtaskParentKey')) continue
      if (parents.has(taskId) && parents.get(taskId) !== cardId) parents.set(taskId,null)
      else parents.set(taskId,cardId)
    }
  }
  for (const [taskId,property] of owners) if (typeof property.subtaskParentKey === 'string') {
    parents.set(taskId, idFor('deck', property.subtaskParentKey))
  }
  const relations = []
  for (const [fromId,toId] of parents) if (toId && fromId !== toId) {
    relations.push({id:'subtask:'+fromId, type:'subtask_of', fromId, toId})
  }
  return relations
}

/** The caller revalidates the scope, account and planner revision when saving. */
export function setSubtaskParent(workspace, records, taskId, cardId) {
  const task = records.find(record => record.id === taskId)
  if (!isTask(task)) throw new Error('Choose an available task.')
  const card = cardId === null ? null : records.find(record => record.id === cardId)
  if (cardId !== null && !isCard(card)) throw new Error('Choose an available Deck card.')
  const key = card && (workspace.identities?.find(entry => entry.id === cardId && entry.source === 'deck')?.key || card.identity?.key)
  if (card && !key) throw new Error('Refresh the card to verify its identity.')
  const property = workspace.properties[taskId] || {}
  if (property.subtaskParentKey === key) return workspace
  return {...workspace, properties:{...workspace.properties, [taskId]:{...property,subtaskParentKey:key}}}
}

export function subtasksFor(recordId, records, relations) {
  const byId = new Map(records.map(record => [record.id,record]))
  const peer = id => ({id, record:byId.get(id) || null})
  const children = []
  let parent = null
  for (const edge of relations) if (edge.type === 'subtask_of') {
    if (edge.fromId === recordId) parent = peer(edge.toId)
    if (edge.toId === recordId) children.push(peer(edge.fromId))
  }
  return {parent, children}
}

export function subtaskCandidates(record, scopedRecords, relations) {
  const parentByTask = new Map(relations.filter(edge => edge.type === 'subtask_of').map(edge => [edge.fromId,edge.toId]))
  if (isTask(record)) return scopedRecords.filter(item => isCard(item) && item.id !== parentByTask.get(record.id))
  if (isCard(record)) return scopedRecords.filter(item => isTask(item) && !parentByTask.has(item.id))
  return []
}

/** Group only already-visible records, across source headings, preserving saved sibling order. */
export function timelineSubtasks(groups, relations, manualIds = []) {
  const byId = new Map()
  function collect(group) {
    for (const record of group.records) byId.set(record.id,record)
    for (const child of group.children) collect(child)
  }
  groups.forEach(collect)
  const rank = new Map(manualIds.map((id,i) => [id,i]))
  const parentByTask = new Map(), childrenByCard = new Map()
  for (const edge of relations) {
    if (edge.type !== 'subtask_of') continue
    const child = byId.get(edge.fromId), parent = byId.get(edge.toId)
    if (!isTask(child) || !isCard(parent) || parentByTask.has(child.id)) continue
    parentByTask.set(child.id,parent.id)
    if (!childrenByCard.has(parent.id)) childrenByCard.set(parent.id,[])
    childrenByCard.get(parent.id).push(child)
  }
  for (const children of childrenByCard.values()) children.sort((a,b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity))
  return {parentByTask, childrenByCard}
}
