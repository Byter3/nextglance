import {noteColor} from '@nextspace/core/notes-view.mjs'
import {itemColor,recordTags} from '@nextspace/core/record-presentation.mjs'
import {DECK_COMPLETED,nativeStatus,TASK_STATUSES} from '@nextspace/core/status-mapping.mjs'
import {allRelations,isClosed} from '@nextspace/core/planner.mjs'
import {boardTaskStacks} from '@nextspace/core/planning-order.mjs'
import {boardChecklist} from '@nextspace/core/board-checklist.mjs'
import {pendingCardTaskPreviews} from '@nextspace/core/card-tasks.mjs'

/** Project only these readable records. Raw native resources never reach an item window. */
export function floatingItems(snapshot,ids) {
  const records = new Map(snapshot.records.map(record=>[record.id,record]))
  const collections = new Map(snapshot.collections.map(collection=>[collection.id,collection]))
  const selected = ids.map(id=>records.get(id) || records.get(snapshot.recordIdAliases?.[id]))
  const cards = selected.some(record=>record?.kind==='card')
  const relations = cards ? allRelations(snapshot.workspace,snapshot.records) : []
  const stacks = cards ? boardTaskStacks(snapshot.records,relations).byCard : {}
  const pending = cards ? pendingCardTaskPreviews(snapshot.workspace,snapshot.pendingNativeEdits) : new Map()
  const linked = task => ({id:task.id,title:task.title,completed:isClosed(task),color:itemColor(task,snapshot.collections),
    sourceTitle:task.collectionTitle||collections.get(task.collectionId)?.title,due:task.due,
    status:TASK_STATUSES.find(entry=>entry.id===nativeStatus(task))?.title})
  return selected.map(record=>{
    if (!record) return null
    const collection=collections.get(record.collectionId), status=nativeStatus(record)
    const statusTitle=record.kind==='task' ? TASK_STATUSES.find(entry=>entry.id===status)?.title :
      status===DECK_COMPLETED ? 'Completed' : collection?.stacks?.find(stack=>stack.id===status)?.title
    return {id:record.id,kind:record.kind,title:record.title,sourceTitle:record.collectionTitle || collection?.title,
      body:record.body??(record.kind==='note'?record.noteExcerpt:undefined),location:record.location,start:record.start,end:record.end,due:record.due,allDay:record.allDay,
      status:statusTitle,completed:isClosed(record),color:(record.kind==='note'&&noteColor(record,snapshot.workspace))||itemColor(record,snapshot.collections),tags:recordTags(record,snapshot.workspace),
      descriptionEditable:['task','event','card'].includes(record.kind) && !record.readonly && !collection?.readonly &&
        (record.kind==='card' || Boolean(record.etag)) && (record.kind!=='event' || !record.eventAccess || record.eventAccess.editDetails===true) &&
        snapshot.connection?.connected && (snapshot.statuses.some(row=>row.source===record.source && row.state==='connected') ||
          record.kind==='card' && snapshot.queuedNativeOperations?.includes('updateDescription')),
      editable:!record.readonly && !collection?.readonly && snapshot.connection?.connected &&
        snapshot.statuses.some(row=>row.source===record.source && row.state==='connected'),
      category:record.kind==='note' ? record.collectionTitle : undefined,etag:record.etag,
      subtasks:(stacks[record.id]?.subtasks || []).map(linked),
      ...(record.kind==='card' ? {pending:pending.get(record.id)||[],checklist:boardChecklist(record.body || '').tasks.map(({label,checked,offset})=>({label,checked,offset})),
        dependencies:relations.filter(edge=>edge.type==='depends_on' && (edge.fromId===record.id || edge.toId===record.id))
          .flatMap(edge=>{const incoming=edge.fromId===record.id, other=records.get(incoming?edge.toId:edge.fromId)
            return other?[{...linked(other),incoming}]:[]})} : {})}
  })
}
