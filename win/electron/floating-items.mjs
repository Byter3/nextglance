import {subtaskRelations} from '@nextspace/core/subtasks.mjs'
import {itemColor,recordTags} from '@nextspace/core/record-presentation.mjs'
import {DECK_COMPLETED,nativeStatus,TASK_STATUSES} from '@nextspace/core/status-mapping.mjs'
import {isClosed} from '@nextspace/core/planner.mjs'

/** Project only these readable records. Raw native resources never reach an item window. */
export function floatingItems(snapshot,ids) {
  const records = new Map(snapshot.records.map(record=>[record.id,record]))
  const collections = new Map(snapshot.collections.map(collection=>[collection.id,collection]))
  const selected = ids.map(id=>records.get(id) || records.get(snapshot.recordIdAliases?.[id]))
  const children = new Map()
  if (selected.some(record=>record?.kind==='card')) {
    const parents = new Set(selected.filter(record=>record?.kind==='card').map(record=>record.id))
    for (const link of [...(snapshot.workspace.relations || []),...subtaskRelations(snapshot.workspace,snapshot.records)]) {
      if (link.type!=='subtask_of' || !parents.has(link.toId)) continue
      const task = records.get(link.fromId)
      if (task?.kind!=='task') continue
      if (!children.has(link.toId)) children.set(link.toId,new Map())
      children.get(link.toId).set(task.id,{id:task.id,title:task.title,completed:isClosed(task)})
    }
  }
  return selected.map(record=>{
    if (!record) return null
    const collection=collections.get(record.collectionId), status=nativeStatus(record)
    const statusTitle=record.kind==='task' ? TASK_STATUSES.find(entry=>entry.id===status)?.title :
      status===DECK_COMPLETED ? 'Completed' : collection?.stacks?.find(stack=>stack.id===status)?.title
    return {id:record.id,kind:record.kind,title:record.title,sourceTitle:record.collectionTitle || collection?.title,
      body:record.body,location:record.location,start:record.start,end:record.end,due:record.due,allDay:record.allDay,
      status:statusTitle,completed:isClosed(record),color:itemColor(record,snapshot.collections),tags:recordTags(record,snapshot.workspace),
      subtasks:[...(children.get(record.id)?.values() || [])]}
  })
}
