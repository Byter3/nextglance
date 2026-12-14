import {noteColor} from '@nextspace/core/notes-view.mjs'
import {boardItemColor,recordTags,sourceColor} from '@nextspace/core/record-presentation.mjs'
import {DECK_COMPLETED,effectiveStatusMapping,nativeStatus,TASK_STATUSES,unifiedStatus} from '@nextspace/core/status-mapping.mjs'
import {allRelations,isClosed} from '@nextspace/core/planner.mjs'
import {boardTaskStacks} from '@nextspace/core/planning-order.mjs'
import {boardChecklist} from '@nextspace/core/board-checklist.mjs'
import {pendingCardTaskPreviews} from '@nextspace/core/card-tasks.mjs'
import {nextPriorityChangeAt,priorityMarker,priorityRelationships} from '@nextspace/core/priorities.mjs'

/** Project only these readable records. Raw native resources never reach an item window. */
export function floatingItems(snapshot,ids,itemScopes={},options={}) {
  const records = new Map(snapshot.records.map(record=>[record.id,record]))
  const collections = new Map(snapshot.collections.map(collection=>[collection.id,collection]))
  const selected = ids.map(id=>records.get(id) || records.get(snapshot.recordIdAliases?.[id]))
  const cards = selected.some(record=>record?.kind==='card')
  const relations = cards ? allRelations(snapshot.workspace,snapshot.records) : []
  const directions = cards ? priorityRelationships(snapshot.records,relations) : new Map()
  const stacks = cards ? boardTaskStacks(snapshot.records,relations).byCard : {}
  const pending = cards ? pendingCardTaskPreviews(snapshot.workspace,snapshot.pendingNativeEdits) : new Map()
  const sourceTint=record=>sourceColor(record,snapshot.collections,snapshot.theme?.color)
  const displayColor=record=>boardItemColor(record,snapshot.workspace,sourceTint(record))
  const linked = task => ({id:task.id,title:task.title,completed:isClosed(task),color:displayColor(task),
    sourceTitle:task.collectionTitle||collections.get(task.collectionId)?.title,due:task.due,
    status:TASK_STATUSES.find(entry=>entry.id===nativeStatus(task))?.title})
  const mappings=new Map()
  return selected.map((record,index)=>{
    if (!record) return null
    const collection=collections.get(record.collectionId), status=nativeStatus(record)
    const statusTitle=record.kind==='task' ? TASK_STATUSES.find(entry=>entry.id===status)?.title :
      status===DECK_COMPLETED ? 'Completed' : collection?.stacks?.find(stack=>stack.id===status)?.title
    const children=stacks[record.id]?.subtasks || [], scopeId=itemScopes[ids[index]] || 'all'
    const showQuadrants=options.itemShowQuadrants?.[ids[index]]===true
    const now=options.now??Date.now(), hours=snapshot.priorityUrgencyHours
    let nextBoundary=Infinity
    function markerFields(row) {
      if(showQuadrants) {
        const boundary=nextPriorityChangeAt(row,now,hours,options.timeZone)
        if(Number.isFinite(boundary))nextBoundary=Math.min(nextBoundary,boundary)
      }
      const marker=priorityMarker(row,now,hours,showQuadrants,options.timeZone)
      return marker?{priorityMarker:marker}:{}
    }
    const relationshipLabels=new Map((directions.get(record.id)||[]).map(({record,label})=>[record.id,label]))
    if(children.length && !mappings.has(scopeId))mappings.set(scopeId,effectiveStatusMapping(snapshot.workspace,scopeId,snapshot.collections))
    return {id:record.id,kind:record.kind,title:record.title,sourceTitle:record.collectionTitle || collection?.title,...markerFields(record),
      body:record.body??(record.kind==='note'?record.noteExcerpt:undefined),location:record.location,start:record.start,end:record.end,due:record.due,allDay:record.allDay,
      status:statusTitle,completed:isClosed(record),color:record.kind==='note'?noteColor(record,snapshot.workspace):displayColor(record),tags:recordTags(record,snapshot.workspace),
      descriptionEditable:['task','event','card'].includes(record.kind) && !record.readonly && !collection?.readonly &&
        (record.kind==='card' || Boolean(record.etag)) && (record.kind!=='event' || !record.eventAccess || record.eventAccess.editDetails===true) &&
        snapshot.connection?.connected && (snapshot.statuses.some(row=>row.source===record.source && row.state==='connected') ||
          (record.kind==='card'||record.localEdit) && snapshot.queuedNativeOperations?.includes(record.kind==='event'?'updateEvent':'updateDescription')),
      editable:!record.readonly && !collection?.readonly && snapshot.connection?.connected &&
        (snapshot.statuses.some(row=>row.source===record.source && row.state==='connected') ||
          record.kind==='task' && record.localEdit===true && snapshot.queuedNativeOperations?.includes('setTaskCompleted')),
      category:record.kind==='note' ? record.collectionTitle : undefined,etag:record.etag,
      subtasks:children.map(task=>({id:task.id,title:task.title,kind:task.kind,source:task.source,...markerFields(task),
        completed:Boolean(task.completed),status:task.status,due:task.due,collectionTitle:task.collectionTitle||collections.get(task.collectionId)?.title,
        color:displayColor(task),sourceColor:sourceTint(task),displayStatus:unifiedStatus(task,mappings.get(scopeId))?.title||''})),
      ...(record.kind==='card' ? {pending:pending.get(record.id)||[],checklist:boardChecklist(record.body || '').tasks.map(({label,checked,offset})=>({label,checked,offset})),
        dependencies:relations.filter(edge=>edge.type==='depends_on' && (edge.fromId===record.id || edge.toId===record.id))
          .flatMap(edge=>{const incoming=edge.fromId===record.id, other=records.get(incoming?edge.toId:edge.fromId)
            return other?[{...linked(other),...markerFields(other),incoming,label:relationshipLabels.get(other.id)||(incoming?'Prerequisite':'Dependent item')}]:[]})} : {}),
      ...(Number.isFinite(nextBoundary)?{nextPriorityChangeAt:nextBoundary}:{})}
  })
}
