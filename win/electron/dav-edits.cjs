const {fields,text,requireAccount}=require('./native-actions.cjs')

// Electron's main process must import the shared ES modules asynchronously.
// Initialize once before opening any account journal, including on restores.
let davDeleteCandidate,matchesReviewedDavDelete,recoverLocalEdit,normalizeEventDetails,normalizeCalDavTags
let TASK_STATUSES,taskStatusProgress,taskImportanceFields,validResourceLocator,loaded
function loadDavRules(){
  return loaded??=Promise.all([
    import('@nextspace/core/ordered-edits.mjs'),import('@nextspace/core/record-edits.mjs'),
    import('@nextspace/core/event-details.mjs'),import('@nextspace/core/caldav-tags.mjs'),
    import('@nextspace/core/status-mapping.mjs'),import('@nextspace/core/native-importance.mjs'),
    import('@nextspace/nextcloud-client/resource-cache-policy.mjs'),
  ]).then(modules=>{
    ;[{davDeleteCandidate,matchesReviewedDavDelete},{recoverLocalEdit},{normalizeEventDetails},{normalizeCalDavTags},
      {TASK_STATUSES,taskStatusProgress},{taskImportanceFields},{validResourceLocator}]=modules
  })
}

const taskOps=['setTaskCompleted','updateTaskStatus','setTaskDue','deleteTask']
const eventOps=['updateEvent','deleteEvent']
const both=['updateDescription','updateRecordDates','updateRecordAppearance']
const davOperations=[...taskOps,...eventOps,...both]
const deleting=operation=>operation==='deleteTask'||operation==='deleteEvent'
const fail=(message,code='VALIDATION')=>{throw Object.assign(Error(message),{code})}
const review=code=>({status:'review',code})
const sameResource=(a,b)=>a?.source===b?.source && a?.collectionId===b?.collectionId &&
  a?.identity?.key && a.identity.key===b?.identity?.key && a.remote.href===b.remote?.href && a.remote.uid===b.remote.uid

function eligibleDavEdit(operation,input,record) {
  if(input?.requireRemote===true || !davDeleteCandidate(record) || record.readonly || !davOperations.includes(operation))return false
  if(!both.includes(operation) && !(record.source==='tasks'?taskOps:eventOps).includes(operation))return false
  if(deleting(operation))return input.requireRemote===false
  if(record.source==='calendar' && (record.eventAccess?.editDetails===false || input.repeat!==undefined ||
    input.recurrenceScope!==undefined || input.attendees!==undefined))return false
  return true
}

function checkedDates(input,record) {
  const task=record.kind==='task', last=task?'due':'end'
  if(task?input.end!==undefined||input.allDay!==undefined:input.due!==undefined)fail('Choose dates for this type of item.')
  const change={}
  for(const key of ['start',last])if(input[key]!==undefined){
    const value=input[key]
    if(value!=='' && (!text(value,80) || !/^\d{4}-\d\d-\d\d(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d))?$/.test(value) ||
      !Number.isFinite(Date.parse(value)) || new Date(value.slice(0,10)).toISOString().slice(0,10)!==value.slice(0,10)))fail('Choose valid dates.')
    change[key]=value
  }
  const start=change.start??record.start, finish=change[last]??record[last]
  if(!task){
    const allDay=input.allDay??Boolean(record.allDay)
    if(!start||!finish||typeof allDay!=='boolean'||(start.length===10)!==allDay)fail('Choose matching event start and end dates.')
    if(input.allDay!==undefined)change.allDay=allDay
  }
  if(start && finish && ((start.length===10)!==(finish.length===10) || Date.parse(start)>=Date.parse(finish)))fail('Choose an end after the start using matching date types.')
  return change
}

// Keep only the explicit user intent. Never put renderer-provided locators,
// unknown fields, server addresses or raw requests into the private journal.
function checkedChange(operation,input,record) {
  if(deleting(operation))return {}
  if(operation==='updateTaskStatus'||operation==='setTaskCompleted'){
    if(operation==='setTaskCompleted' && typeof input.completed!=='boolean')fail('Choose a task completion state.')
    const status=operation==='setTaskCompleted'?(input.completed?'COMPLETED':'NEEDS-ACTION'):input.status
    if(!TASK_STATUSES.some(item=>item.id===status))fail('Choose a native task status.')
    return operation==='setTaskCompleted'?{completed:input.completed}:{status}
  }
  if(operation==='updateDescription'){
    if(input.baseDescription!==undefined || typeof input.description!=='string' || input.description.length>500000 || input.description.includes('\0'))fail('Choose a valid task description.')
    return {description:input.description}
  }
  if(operation==='setTaskDue')return checkedDates({due:input.due===undefined?'':input.due},record)
  if(operation==='updateRecordAppearance'){
    const {color,tags,highPriority,tagIds}=input
    if(tagIds!==undefined || highPriority!==undefined && (record.source!=='tasks'||typeof highPriority!=='boolean'||color!==undefined||tags!==undefined))fail('Choose tags, color or task priority separately.')
    if(highPriority!==undefined)return {highPriority}
    if(color!==undefined && (typeof color!=='string'||color!==''&&!/^#[a-f\d]{6}$/i.test(color)))fail('Choose a six-digit item color.')
    if(color===undefined && tags===undefined)fail('Choose tags or an item color.')
    return {...(tags!==undefined?{tags:normalizeCalDavTags(tags)}:{}),...(color!==undefined?{color:color.toLowerCase()}:{})}
  }
  const hasDates=['start','due','end'].some(key=>input[key]!==undefined)
  if(operation==='updateRecordDates' && !hasDates)fail('Choose a date to change.')
  if(operation==='updateEvent' && (hasDates && (!input.start || !input.end) || input.allDay!==undefined&&!hasDates))fail('Choose both event dates.')
  const result={...(operation==='updateEvent'?normalizeEventDetails(input):{}),...(hasDates?checkedDates(input,record):{})}
  if(!Object.keys(result).length || result.repeat!==undefined)fail('Choose an ordinary event change.')
  return result
}

function desiredFields({operation,dav:{change,reviewed}}) {
  if(operation==='setTaskCompleted'||operation==='updateTaskStatus'){
    const status=change.status??(change.completed?'COMPLETED':'NEEDS-ACTION')
    return {status,completed:status==='COMPLETED',percentComplete:taskStatusProgress(status,reviewed.percentComplete)}
  }
  if(change.highPriority!==undefined)return taskImportanceFields(reviewed.tags||[],reviewed.priority??0,change.highPriority)
  const {description,...desired}=change
  if(description!==undefined)desired.body=description
  for(const key of ['start','due','color'])if(desired[key]==='')desired[key]=undefined
  return desired
}

function applyDavEdit(record,entry) {
  return {...record,...desiredFields(entry)}
}

function validDavEntry(entry) {
  try{
    const {dav,operation,source}=entry,{reviewed,change,receipt,unverified}=dav
    return fields(dav,['reviewed','change','receipt','unverified']) &&
      source===reviewed.source && entry.recordId===reviewed.id && text(entry.recordId,2048) &&
      entry.collectionId===reviewed.collectionId && text(entry.destination,4096) &&
      eligibleDavEdit(operation,{...change,requireRemote:false},reviewed) &&
      text(reviewed.remote?.href,4096) && text(reviewed.remote.uid,2048) &&
      typeof reviewed.remote.raw==='string' && reviewed.remote.raw.length>0 && reviewed.remote.raw.length<=2*1024*1024 &&
      reviewed.identity?.source===source && text(reviewed.identity.key,4096) &&
      (unverified===undefined||unverified===true) && (!unverified||!deleting(operation)||entry.status==='review') &&
      (receipt===undefined||!deleting(operation)&&davDeleteCandidate({...reviewed,etag:receipt})&&receipt!==reviewed.etag) &&
      JSON.stringify(checkedChange(operation,change,reviewed))===JSON.stringify(change)
  }catch{return false}
}

function prepareDavEdit({id,operation,input,record,collection,account,previous=[]}){
  if(deleting(operation)){
    if(!fields(input,['id','etag','expectedAccount','requireRemote']) || !text(input.etag,1000))fail('Review this item before deleting it.')
    requireAccount(input.expectedAccount,account)
  }else if(input.expectedAccount!==undefined)requireAccount(input.expectedAccount,account)
  if(!eligibleDavEdit(operation,input,record) || !collection || collection.readonly ||
      collection.source!==record.source||collection.id!==record.collectionId||
      !validResourceLocator({kind:'dav',collection:collection.remote?.href,href:record.remote?.href},account.serverUrl))
    fail('Refresh this item and review write access.','PERMISSION')
  if(input.etag!==undefined && input.etag!==record.etag)fail('This item changed. Refresh and review it again.','CONFLICT')
  let reviewed=record
  for(const entry of previous){
    if(!entry.dav || !sameResource(entry.dav.reviewed,record) || deleting(entry.operation) || entry.status==='review' || deleting(operation)&&entry.dav.unverified)
      fail('Review the pending change before editing again.','CONFLICT')
    reviewed=applyDavEdit(reviewed,entry)
  }
  const change=checkedChange(operation,input,reviewed)
  const result={id,operation,recordId:record.id,source:record.source,collectionId:record.collectionId,
    title:reviewed.title,destination:collection.remote.href,dav:{reviewed,change}}
  if(!validDavEntry(result))fail('Refresh this item before editing.','UNAVAILABLE')
  return result
}

function compare(entry,current){
  const desired=desiredFields(entry)
  const values=record=>Object.fromEntries(Object.keys(desired).map(key=>{
    const value=record[key]
    if(['start','end','due'].includes(key))return [key,!value?null:value.length===10?value:Date.parse(value)]
    if(['body','location','color'].includes(key))return [key,key==='color'?value?.toLowerCase()||'':value??'']
    if(key==='tags'||key==='reminders')return [key,[...(value??[])].sort()]
    if(key==='status')return [key,value||'NEEDS-ACTION']
    if(key==='priority'||key==='percentComplete')return [key,value??0]
    if(key==='busy')return [key,value!==false]
    if(key==='allDay'||key==='completed')return [key,Boolean(value)]
    return [key,value]
  }))
  return recoverLocalEdit({base:values(entry.dav.reviewed),desired:values(desired),current:values(current)})
}

// A GET showing our desired fields after a lost response can confirm the edit.
// Only an acknowledged PUT revision permits a following destructive operation.
async function sendDavEdit(entry,{client,collection,record,checkActive,checkpoint,adopt,remove}){
  const {operation,dav:{reviewed,change,unverified,receipt}}=entry
  if(!validDavEntry(entry) || !collection || collection.readonly || collection.source!==entry.source ||
    collection.id!==entry.collectionId || collection.remote?.href!==entry.destination ||
    !validResourceLocator({kind:'dav',collection:entry.destination,href:reviewed.remote.href},client.serverUrl))return review('PERMISSION')
  if(record && (!sameResource(record,reviewed) || !eligibleDavEdit(operation,{requireRemote:false},record)))return review('UNAVAILABLE')
  checkActive()
  if(deleting(operation)){
    if(unverified || record && (record.etag!==reviewed.etag || !matchesReviewedDavDelete(reviewed,record)))return review('CONFLICT')
    // The native API checks current write authority and the exact reviewed
    // resource, using conditional GET/DELETE. Missing is already confirmed.
    const result=await client[operation]({id:reviewed.id,etag:reviewed.etag},reviewed,collection)
    checkActive()
    if(result?.deleted!==true || result.occurrence)return review('UNAVAILABLE')
    await remove(reviewed,collection)
    return {status:'confirmed'}
  }
  if(!record)return review('UNAVAILABLE')
  const {record:fresh,verifiedCollection=collection}=await client.refreshRecordForEdit(reviewed,collection,{checkActive})
  if(!sameResource(reviewed,fresh)||!eligibleDavEdit(operation,change,fresh))return review('UNAVAILABLE')
  const recovery=compare(entry,fresh)
  checkActive()
  let updated=fresh, verified=receipt!==undefined && receipt===fresh.etag
  if(recovery.decision==='review' || receipt && recovery.decision!=='confirmed'){
    await adopt(fresh,verifiedCollection)
    return review('CONFLICT')
  }
  if(recovery.decision==='retry'){
    const request={...change,etag:fresh.etag,id:fresh.id}
    const saved=operation==='setTaskDue'?await client.updateRecordDates(request,fresh)
      :operation==='setTaskCompleted'?await client.updateTaskStatus({status:desiredFields(entry).status,etag:fresh.etag},fresh)
      :await client[operation](request,fresh,verifiedCollection)
    checkActive()
    updated=await client.savedRecord(fresh,verifiedCollection,saved)
    if(!sameResource(reviewed,updated) || !eligibleDavEdit(operation,change,updated))return review('UNAVAILABLE')
    const putEtag=['updateEvent','updateRecordAppearance'].includes(operation)?saved.writeEtag:saved.etag
    verified=Boolean(putEtag && putEtag===updated.etag && putEtag!==fresh.etag && fresh.etag===reviewed.etag && matchesReviewedDavDelete(reviewed,fresh))
    if(verified)await checkpoint({dav:{...entry.dav,receipt:putEtag}})
  }else if(reviewed.etag===fresh.etag && matchesReviewedDavDelete(reviewed,fresh))verified=true
  checkActive()
  await adopt(updated,verifiedCollection)
  if(compare(entry,updated).decision!=='confirmed')return review('CONFLICT')
  return {status:'confirmed',verifiedRecord:verified&&!unverified?updated:undefined}
}

// This transfer and removal of the preceding intent share one atomic write.
function advanceDavEdit(next,verifiedRecord){
  const {reviewed}=next.dav
  if(verifiedRecord && sameResource(reviewed,verifiedRecord) && matchesReviewedDavDelete(reviewed,verifiedRecord)){
    return {...next,dav:{...next.dav,reviewed:{...verifiedRecord,id:reviewed.id}}}
  }
  return {...next,dav:{...next.dav,unverified:true},...(deleting(next.operation)?review('CONFLICT'):{})}
}
module.exports={loadDavRules,davDeleteCandidate:record=>davDeleteCandidate(record),davOperations,deleting,eligibleDavEdit,applyDavEdit,validDavEntry,prepareDavEdit,sendDavEdit,advanceDavEdit}
