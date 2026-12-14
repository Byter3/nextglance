import {collectionNoteFolder as categoryOf} from '@nextspace/core/notes-view.mjs'
import {randomUUID} from 'node:crypto'
import {widgetCaptureContext} from '@nextspace/core/widgets.mjs'
import {organizationSourcePool} from '@nextspace/core/organization-tags.mjs'
import {creationRequiresRemote} from '@nextspace/core/view-updates.mjs'
import {allRelations,scopeRecordIds} from '@nextspace/core/planner.mjs'
import {dependencyCandidates,planCreationDependencies} from '@nextspace/core/relation-picker.mjs'
import {canWriteNativeSource} from '@nextspace/core/native-operations.mjs'
import {deckDependencyPair} from '@nextspace/core/deck-dependencies.mjs'

const sources={task:'tasks',card:'deck',event:'calendar',note:'notes'}
const operations={task:'createTask',card:'createCard',event:'createEvent',note:'createNote'}

const live=(state,source)=>canWriteNativeSource({source,connected:state.connection?.connected,online:true,
  statuses:state.statuses,nativeWriteSources:state.nativeWriteSources})

// Only picker fields cross the child bridge. Native DAV bodies, locators, and unrelated notes stay in the host.
export function captureOptions(state,{config,item,scopeId,options}) {
  const view=config?widgetCaptureContext(state,config,options):null
  if(config&&!view.ok)throw Error(view.message)
  const kinds=config?.kinds||Object.keys(sources), scope=config?.scopeId??scopeId??'all'
  const project=state.workspace.projects.find(p=>p.id===scope&&!p.archived)
  const category=state.workspace.categories.find(c=>c.id===scope)
  const spaceId=project?.spaceId||category?.spaceId||scope
  const space=state.workspace.spaces.find(s=>s.id===spaceId)
  if(scope!=='all' && !space && !(spaceId==='all'&&(category||project)))throw Error('This window’s Space or group is unavailable. Close this window and pop out the item from an available Space.')
  let scoped=view?.collections||state.collections
  if(!config && scope!=='all'){
    const permitted=new Set(organizationSourcePool(state.workspace,spaceId,state.collections.map(c=>c.id)))
    const memberIds=scopeRecordIds(state.workspace,state.records,scope)
    for(const record of state.records)if(memberIds.has(record.id)&&record.collectionId)permitted.add(record.collectionId)
    scoped=scoped.filter(c=>permitted.has(c.id))
  }
  const collections=scoped.filter(c=>kinds.some(kind=>sources[kind]===c.source))
  const work=kinds.some(kind=>kind==='card'||kind==='task'||kind==='event')
  const candidates=work?dependencyCandidates(state.workspace,state.records,scope).filter(r=>!r.id.startsWith('pending:')):[]
  const candidateIds=new Set(candidates.map(r=>r.id))
  const records=candidates.map(({id,kind,source,title,collectionId,collectionTitle,readonly,tags,tagDetails})=>({id,kind,source,title,collectionId,collectionTitle,readonly,tags,tagDetails}))
  const destinations={},availableTypes=[],remoteTypes=[],queuedTypes=[]
  const noteAccess=state.statuses.find(row=>row.source==='notes')
  const freeFolder=scope==='all'&&!noteAccess?.permissionDenied&&!noteAccess?.revokedCollectionIds?.length&&(!config||config.page==='notes'&&config.sourceMode==='all')
  for(const kind of kinds) {
    if(!Object.hasOwn(sources,kind))continue
    const eligible=collections.filter(c=>c.source===sources[kind]&&!c.readonly&&(kind!=='card'||c.stacks?.length))
    if(live(state,sources[kind]))remoteTypes.push(kind)
    if(!eligible.length && !(kind==='note'&&freeFolder))continue
    const queued=state.connection?.connected && !state.statuses.some(status=>status.source===sources[kind]&&status.permissionDenied) && state.queuedNativeOperations?.includes(operations[kind])
    if(queued)queuedTypes.push(kind)
    if(!queued&&!remoteTypes.includes(kind))continue
    availableTypes.push(kind)
    const folderDestination=kind==='note'&&config?.noteFolder!==undefined?eligible.find(c=>categoryOf(c)===config.noteFolder)?.id:undefined
    const preferred=folderDestination||config?.creationDefaults[kind]?.collectionId||[item?.collectionId,...(project?.collectionIds||category?.collectionIds||[]),
      kind==='event'?space?.defaultCalendarId:kind==='task'?space?.defaultTaskListId:kind==='card'?space?.defaultBoardId:null].find(id=>eligible.some(c=>c.id===id))
    destinations[kind]=eligible.find(c=>c.id===preferred)?.id||(eligible.length===1?eligible[0].id:'')
  }
  return {availableTypes,remoteTypes,queuedTypes,freeFolder,initialFolder:config?.noteFolder,destinations,contextLabel:config?.title||project?.name||category?.name||space?.name||item?.collectionTitle,
    initialStackId:config?.creationDefaults.card?.stackId,scopeId:scope,
    generation:config?.generation||0,widget:Boolean(config),project:project?{id:project.id,collectionIds:project.collectionIds}:undefined,
    collections:collections.map(c=>({id:c.id,title:c.title,source:c.source,readonly:c.readonly,color:c.color,
      stacks:c.stacks?.map(({id,title})=>({id,title})),labels:c.labels?.map(({id,title,color})=>({id,title,color})),calendarScheduling:c.calendarScheduling,
      ...(c.source==='notes'?{remote:{category:categoryOf(c)}}:{})})),
    records,relations:work?allRelations(state.workspace,state.records).filter(edge=>candidateIds.has(edge.fromId)&&candidateIds.has(edge.toId)):[],
    deckDependencies:live(state,'deck')}
}

export function checkedCapture(draft,context) {
  const kind=draft?.type,links=draft?.dependencies??[]
  if(!context.availableTypes.includes(kind)||typeof draft.title!=='string'||!draft.title.trim()||typeof draft.content!=='string')throw Error('Choose an available item type and title.')
  if(!Array.isArray(links)||links.some(link=>!['incoming','outgoing'].includes(link?.direction)||typeof link.targetId!=='string')||links.length&&!['task','card'].includes(kind))throw Error('Choose valid work dependencies.')
  const destination=context.collections.find(c=>c.id===draft.collectionId&&c.source===sources[kind]&&!c.readonly)
  if(!destination&&!(kind==='note'&&!draft.collectionId&&context.freeFolder))throw Error('Choose a writable destination in this window.')
  if(kind==='note'&&!destination&&context.collections.some(c=>c.source==='notes'&&c.readonly&&categoryOf(c)===draft.category))throw Error('Choose a writable Notes folder.')
  if(kind==='note'&&!context.freeFolder&&draft.category!==categoryOf(destination))throw Error('Choose a folder in this window.')
  if(kind==='card'&&!destination.stacks?.some(s=>s.id===draft.stackId))throw Error('Choose a stack on the selected board.')
  if(links.length){
    const checked=planCreationDependencies({record:{id:'$creation-draft',kind,source:sources[kind],collectionId:destination.id},
      records:context.records,candidateIds:context.records.map(r=>r.id),links,relations:context.relations,deckAvailable:context.deckDependencies})
    if(checked.rejected.length)throw Error(checked.rejected[0].message)
  }
  const needsServer=Boolean(links.length || kind==='event'&&(draft.attendees?.length||draft.repeat&&draft.repeat!=='none'))
  const requireRemote=!context.queuedTypes.includes(kind)||creationRequiresRemote({kind,collectionId:draft.collectionId,
    project:context.project,widget:context.widget,needsServer})
  if(requireRemote&&!context.remoteTypes.includes(kind))throw Error('Connect and verify this source before saving.')
  const {title,collectionId,content,category,tagIds,newTags,start,end,due,allDay,location,reminders,busy,repeat,attendees,tags,stackId,assignToMe}=draft
  const fields={title:title.trim(),collectionId:collectionId||undefined,requireRemote}
  if(kind==='note')Object.assign(fields,{content,category,tagIds,newTags})
  if(kind==='task')Object.assign(fields,{description:content,start,due,tags})
  if(kind==='card')Object.assign(fields,{description:content,start,due,stackId,assignToMe,...(draft.highPriority===true?{highPriority:true}:{})})
  if(kind==='event')Object.assign(fields,{description:content,start,end,allDay,location,reminders,busy,repeat,attendees,tags})
  return {method:operations[kind],fields,links}
}

export async function saveFloatingCapture(draft,{current,handlers,getState}) {
  const opening=current(),{method,fields,links}=checkedCapture(draft,opening)
  const result=await handlers[method](fields)
  const warnings=[result.creationWarning].filter(Boolean)
  // After native acceptance never offer to submit the same create again, even when a follow-up fails.
  const membership=opening.project && !opening.project.collectionIds.includes(draft.collectionId)
  if(links.length || membership) {
    try {
      const latest=current(),state=getState(),record=state.records.find(r=>r.id===result.createdRecordId)
      if(!record)throw Error('Refresh to find the new item and review its dependencies.')
      const plan=planCreationDependencies({record,records:state.records,candidateIds:latest.records.map(r=>r.id),links,
        relations:allRelations(state.workspace,state.records),deckAvailable:latest.deckDependencies})
      const planner=[]
      for(const edge of plan.accepted){
        if(deckDependencyPair(state.records,edge))await handlers.setDeckDependency(edge)
        else planner.push({id:randomUUID(),...edge})
      }
      const {workspace,revision}=state
      const group=membership&&workspace.projects.find(p=>p.id===opening.project.id&&!p.archived)
      const addMember=group&&!group.collectionIds.includes(record.collectionId)&&!group.recordIds.includes(record.id)
      if(planner.length || addMember){
        current()
        const projects=addMember?workspace.projects.map(p=>p===group?{...p,recordIds:[...p.recordIds,record.id]}:p):workspace.projects
        await handlers.saveWorkspace({...workspace,projects,relations:[...workspace.relations,...planner]},revision)
      }
      if(plan.rejected.length)throw Error(plan.rejected[0].message)
    } catch {warnings.push(membership?'The item was created. Review its group membership and requested dependencies.':'The item was created. Review its Dependencies tab to finish the requested links.')}
  }
  return {queued:Boolean(result.queuedNativeEditId),createdRecordId:result.createdRecordId,warning:warnings.join(' '),pendingNoteTags:result.pendingNoteTags}
}
