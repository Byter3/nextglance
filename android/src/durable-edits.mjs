import {validateNoteTagSelection,validateNoteFolder} from '@nextspace/nextcloud-client'
import {taskCreationOptions} from '@nextspace/core/card-tasks.mjs'
import {normalizeCalDavTags} from '@nextspace/core/caldav-tags.mjs'
import {HIGH_PRIORITY} from '@nextspace/core/native-importance.mjs'
import {normalizeEventDetails} from '@nextspace/core/event-details.mjs'
import {recoverLocalEdit} from '@nextspace/core/record-edits.mjs'
import {davDeleteCandidate,matchesReviewedDavDelete} from '@nextspace/core/ordered-edits.mjs'
import {nativeStatus, TASK_STATUSES, taskStatusProgress} from '@nextspace/core/status-mapping.mjs'
import {sha256} from '@nextspace/nextcloud-client/runtime.mjs'
import {validResourceLocator} from '@nextspace/nextcloud-client/resource-cache-policy.mjs'
import {problem, validCollection, validRecord} from './foundation.mjs'
import {boundedString, completionUpdate, dateUpdate, inputObject, nativeKey, noteUpdate} from './native-edits.mjs'

const creations = {createTask:'tasks', createEvent:'calendar', createCard:'deck', createNote:'notes'}
const editableSources = {
  setTaskCompleted:['tasks'], updateTaskStatus:['tasks'], setCardCompleted:['deck'], moveCard:['deck'],
  updateDescription:['tasks','deck'], updateRecordDates:['tasks','deck','calendar'], updateEvent:['calendar'], updateNote:['notes'],
}
const deletions = {deleteTask:'tasks',deleteEvent:'calendar'}
export const isDurableDeletion=operation=>Object.hasOwn(deletions,operation)
export const DURABLE_OPERATIONS = Object.freeze([...Object.keys(creations), ...Object.keys(editableSources), ...Object.keys(deletions)])
const pendingStatuses = ['pending','sending','waiting','review']
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const nativeNumber = value => /^\d+$/.test(String(value)) && +value > 0 && Number.isSafeInteger(+value)
const creationKind = {tasks:'task',calendar:'event',deck:'card',notes:'note'}
const transient = new Set(['AUTH','NETWORK','TIMEOUT','FILES_TRANSPORT','NEXTCLOUD','CANCELLED','RATE_LIMIT'])

export function isOrdinaryDurableEvent(record) {
  return record?.source === 'calendar' && record.kind === 'event' && !record.eventSeries && !record.remote?.recurrenceId &&
    !record.remote?.eventStructure && !record.remote?.invalidScheduling && (!record.eventScheduling || record.eventScheduling.role === 'none')
}

export function durableCreationSource(operation) {
  return Object.hasOwn(creations, operation) ? creations[operation] : undefined
}

export function durableCollection(collection) {
  if (!validCollection(collection) || collection.readonly) return false
  if (['tasks','calendar'].includes(collection.source)) return typeof collection.remote?.href === 'string'
  if (collection.source === 'deck') return nativeNumber(collection.remote?.nativeId)
  return collection.source === 'notes' && typeof collection.remote?.category === 'string'
}

export function durableRecord(record, collection, serverUrl) {
  if (!validRecord(record) || record.readonly || !durableCollection(collection) || record.source !== collection.source || record.collectionId !== collection.id) return false
  if (record.source === 'deck') return record.kind==='card' && nativeNumber(record.remote?.nativeId) && nativeNumber(record.remote?.stackId) && String(record.remote?.boardId)===String(collection.remote?.nativeId)
  if (record.source === 'notes') return record.kind==='note' && nativeNumber(record.remote?.nativeId) && Boolean(record.etag)
  return Boolean(record.etag && record.remote?.href && record.remote?.uid && (record.source === 'tasks' ? record.kind === 'task' : isOrdinaryDurableEvent(record)) &&
    (!serverUrl || validResourceLocator({kind:'dav',collection:collection.remote.href,href:record.remote.href},serverUrl)))
}

/** Existing safeguards still own operations with multi-step, remote-only effects. */
export function canQueueDurableOperation(operation, input, record, collection) {
  if (!input || input.requireRemote) return false
  if (isDurableDeletion(operation)) return input.requireRemote===false && Boolean(input.expectedAccount) &&
    input.recurrenceScope===undefined && input.id===record?.id && deletions[operation]===record?.source &&
    durableRecord(record,collection) && verifiedDeletionRecord(record)
  if (input.expectedAccount && operation !== 'createTask') return false
  const noAttendees=input.attendees===undefined || Array.isArray(input.attendees)&&!input.attendees.length
  const source = durableCreationSource(operation)
  if (source) return durableCollection(collection) && collection.source === source &&
    (source !== 'calendar' || noAttendees && (input.repeat===undefined || input.repeat === 'none')) &&
    (source !== 'tasks' || !input.requestId)
  return Object.hasOwn(editableSources,operation) && editableSources[operation].includes(record?.source) && durableRecord(record,collection) &&
    (operation !== 'updateEvent' || noAttendees && input.repeat === undefined && input.recurrenceScope === undefined)
}

// A public display row can never be the recovery copy of a deletion.
function verifiedDeletionRecord(record) {
  const raw=record?.remote?.raw
  const document=typeof raw==='string'?raw.replace(/BEGIN:VTIMEZONE[\s\S]*?END:VTIMEZONE/gi,''):''
  return davDeleteCandidate(record) && record.identity?.source===record.source && Boolean(record.identity.key) &&
    document.startsWith('BEGIN:VCALENDAR') && document.match(/(?:^|[\r\n])BEGIN:V(?:TODO|EVENT)\b/gi)?.length===1 &&
    !/(?:^|[\r\n])(?:ORGANIZER|ATTENDEE|METHOD|RRULE|RDATE|EXRULE|EXDATE|RECURRENCE-ID)[:;]/i.test(document)
}

function dateValue(value, label) {
  if (value === undefined || value === null || value === '') return ''
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d))?$/.test(value)) throw problem(`Choose a valid ${label}.`, 'VALIDATION')
  const date = new Date(value), day=new Date(value.slice(0,10))
  if (!Number.isFinite(+date)||!Number.isFinite(+day)||day.toISOString().slice(0,10)!==value.slice(0,10)||value.slice(11,13)==='24')
    throw problem(`Choose a valid ${label}.`, 'VALIDATION')
  return value.length===10 ? value : date.toISOString()
}

function valuesOf(record, fields) {
  return Object.fromEntries(fields.map(field => {
    if (['start','due','end'].includes(field)) return [field,dateValue(record[field],field)]
    if (field === 'status' && record.source === 'tasks') return [field,nativeStatus(record)]
    if (field === 'percentComplete') return [field,record.percentComplete ?? 0]
    if (field === 'category') return [field,record.remote?.category ?? '']
    if (field === 'busy') return [field,record.busy !== false]
    if (field === 'allDay' || field === 'completed') return [field,Boolean(record[field])]
    if (field === 'reminders') return [field,[...(record.reminders || [])].sort((a,b)=>a-b)]
    return [field,record[field] ?? '']
  }))
}

function eventDetails(input, requireTitle) {
  try { return normalizeEventDetails(input,{requireTitle}) } catch(error) { throw problem(error.message,'VALIDATION') }
}

function interval(input, startName, endName) {
  const start = dateValue(input[startName], startName), end = dateValue(input[endName], endName)
  if (start && end && Date.parse(start)>Date.parse(end)) throw problem('Choose an end date after the start date.','VALIDATION')
  return Object.fromEntries([[startName,start],[endName,end]].filter(([key])=>input[key]!==undefined))
}

function createInput(operation, input, id, collection) {
  const source = creations[operation]
  if (source === 'calendar') {
    const {repeat,...details} = eventDetails(input,true)
    if (input.allDay !== undefined && typeof input.allDay !== 'boolean') throw problem('Choose a valid event date mode.','VALIDATION')
    const allDay = Boolean(input.allDay), dates = interval(input,'start','end')
    if (!dates.start || !dates.end || (dates.start.length===10)!==allDay || (dates.end.length===10)!==allDay || Date.parse(dates.start)>=Date.parse(dates.end))
      throw problem('Choose an event end after its start.','VALIDATION')
    const tags = normalizeCalDavTags(input.tags)
    return {...details,...dates,allDay,requestId:id,...(tags!==undefined?{tags}:{})}
  }
  const title = boundedString(input.title, 'Item title', source==='deck'?255:500).trim()
  if (source === 'notes') {
    const category=input.category ?? collection.remote.category
    const {tagIds=[],newTags=[]}=input
    validateNoteFolder(category)
    validateNoteTagSelection(tagIds,newTags)
    return {title,content:boundedString(input.content??'', 'Note text', 500000, true),category,
      ...(tagIds.length?{tagIds:[...new Set(tagIds.map(String))]}:{}),...(newTags.length?{newTags:[...new Set(newTags.map(tag=>tag.trim()))]}:{})}
  }
  const description = boundedString(input.description??'', 'Description', 500000, true)
  const dates = interval(input,'start','due')
  if (source === 'tasks') return {title,description,...dates,...taskCreationOptions({completed:input.completed,tags:input.tags}),requestId:id}
  const stackId = boundedString(input.stackId,'Deck stack',2048)
  if(input.highPriority!==undefined && typeof input.highPriority!=='boolean')throw problem('Choose a valid card priority.','VALIDATION')
  if (!nativeNumber(stackId) || !collection.stacks?.some(stack=>String(stack.id)===stackId) ||
      input.assignToMe!==undefined && typeof input.assignToMe!=='boolean')
    throw problem('Choose a valid Deck stack and assignment.','VALIDATION')
  // Resolve local date-only Deck ranges in the device timezone at submission.
  // The executor may restart in a different timezone days later.
  for (const [field,value] of Object.entries(dates)) if (value.length===10) {
    const [year,month,day]=value.split('-').map(Number)
    dates[field]=new Date(year,month-1,day,field==='due'?23:0,field==='due'?59:0).toISOString()
  }
  return {title,description,...dates,stackId,assignToMe:input.assignToMe===true,...(input.highPriority?{highPriority:true}:{})}
}

function touchedFields(operation, input, record, collection) {
  if (input.etag !== undefined && input.etag !== record.etag && !(operation==='updateNote'&&input.base))
    throw problem('This item changed while you were editing. Review it before saving.','CONFLICT')
  if (operation === 'setTaskCompleted' || operation === 'updateTaskStatus') {
    const status = operation==='setTaskCompleted' ? completionUpdate(input).completed?'COMPLETED':'NEEDS-ACTION' : input.status
    if (!TASK_STATUSES.some(item=>item.id===status)) throw problem('Choose a native task status.','VALIDATION')
    return {status,percentComplete:taskStatusProgress(status,record.percentComplete)}
  }
  if (operation === 'setCardCompleted') return completionUpdate(input)
  if (operation === 'moveCard') {
    const stackId = boundedString(input.stackId,'Deck stack',2048)
    if (!nativeNumber(stackId)||!collection.stacks?.some(stack=>String(stack.id)===stackId)) throw problem('Choose a valid Deck stack.','VALIDATION')
    return {stackId}
  }
  if (operation === 'updateDescription') return {body:boundedString(input.description,'Description',500000,true)}
  if (operation === 'updateNote') {
    const values = noteUpdate(input)
    const desired = {title:values.title.trim(),body:values.content,...(values.category!==undefined?{category:values.category}:{})}
    const base = values.base ? {title:values.base.title,body:values.base.content,category:values.base.category} : valuesOf(record,Object.keys(desired))
    return Object.fromEntries(Object.entries(desired).filter(([key,value]) => value!==base[key]))
  }
  if (operation === 'updateRecordDates') {
    const values = dateUpdate(input,record)
    if (record.source==='calendar') {
      const dates=interval(values,'start','end')
      if (values.due!==undefined||!Object.keys(dates).length||Object.values(dates).some(value=>!value)) throw problem('Choose an event date to change.','VALIDATION')
      return {...dates,...(values.allDay!==undefined?{allDay:values.allDay}:{})}
    }
    if (values.end!==undefined || values.allDay!==undefined || values.start===undefined && values.due===undefined) throw problem('Choose a task or card date to change.','VALIDATION')
    const dates = interval(values,'start','due')
    if (record.source==='deck' && Object.values(dates).some(value=>value.length===10)) throw problem('Choose a date and time for the Deck card.','VALIDATION')
    return dates
  }
  const {description, repeat, ...details} = eventDetails(input,false)
  const dates = interval(input,'start','end')
  if (Object.keys(dates).length) {
    if (input.allDay!==undefined && typeof input.allDay!=='boolean') throw problem('Choose a valid event date mode.','VALIDATION')
    const allDay = input.allDay??Boolean(record.allDay)
    if (!dates.start || !dates.end || (dates.start.length===10)!==allDay || (dates.end.length===10)!==allDay || Date.parse(dates.start)>=Date.parse(dates.end))
      throw problem('Choose both event dates and an end after the start.','VALIDATION')
    dates.allDay=allDay
  }
  if (description!==undefined) details.body=description
  return {...details,...dates}
}

export function prepareDurableEdit({id,operation,input,record,collection,serverUrl,accountKey,predecessorId}) {
  inputObject(input)
  if (!uuid.test(id) || !/^[a-f0-9]{64}$/.test(accountKey) || !canQueueDurableOperation(operation,input,record,collection))
    throw problem('This change needs a verified Nextcloud destination.','VALIDATION')
  const source = durableCreationSource(operation)
  const targetKey = sha256(source ? `${source}\0create\0${id}` : nativeKey(record))
  if (source) {
    const change = createInput(operation,input,id,collection)
    const href = ['tasks','calendar'].includes(source)
      ? `${collection.remote.href.replace(/\/?$/, '/')}${source==='calendar'?'nextspace-':''}${id}.ics` : undefined
    if (href && !validResourceLocator({kind:'dav',collection:collection.remote.href,href},serverUrl))
      throw problem('Invalid Nextcloud calendar destination.','SECURITY')
    const optimistic = {id:`pending:${id}`,source,kind:creationKind[source],title:change.title,collectionId:collection.id,
      collectionTitle:collection.title,body:change.description??change.content??'',readonly:true}
    for (const field of ['start','due','end','allDay','busy','location','reminders','stackId','completed','tags'])
      if (change[field]!==undefined) optimistic[field]=change[field]
    if (source==='notes') {
      optimistic.remote={category:change.category}
      optimistic.collectionTitle=change.category || 'Uncategorized (default)'
      if(change.newTags)optimistic.tags=change.newTags
    }
    if (source==='tasks') optimistic.status=change.completed?'COMPLETED':'NEEDS-ACTION'
    if (source==='deck') optimistic.status=collection.stacks.find(stack=>String(stack.id)===change.stackId)?.title
    if (source==='deck'&&change.highPriority) optimistic.tags=[HIGH_PRIORITY]
    return {version:1,id,accountKey,operation,targetKey,input:change,collection,optimistic,...(href?{href}:{})}
  }
  if (['tasks','calendar'].includes(record.source) && !validResourceLocator({kind:'dav',collection:collection.remote.href,href:record.remote.href},serverUrl))
    throw problem('Invalid Nextcloud calendar item.','SECURITY')
  if(isDurableDeletion(operation)){
    if(input.etag!==record.etag || predecessorId!==undefined&&!uuid.test(predecessorId))
      throw problem('Review the current version before deleting this item.','CONFLICT')
    return {version:1,id,accountKey,operation,targetKey,record,collection,optimistic:{},
      input:{id:record.id,etag:record.etag,...(predecessorId?{predecessorId}:{})}}
  }
  const desired = touchedFields(operation,input,record,collection)
  if (!Object.keys(desired).length) throw problem('Choose at least one field to save.','VALIDATION')
  const base = valuesOf(record,Object.keys(desired))
  if (operation==='updateNote' && input.base) {
    const reference = {title:input.base.title,body:input.base.content,category:input.base.category}
    for (const key of Object.keys(base)) if (reference[key]!==undefined) base[key]=reference[key]
  }
  // The saved exact identity locates the item. The HTTP read provides its
  // current body; an outgoing edit entry does not need to duplicate that body.
  const {raw,snapshot,...remote}=record.remote
  const {body,...locator}=record
  const optimistic = {...desired}
  if (record.source==='tasks'&&desired.status) optimistic.completed=desired.status==='COMPLETED'
  if (operation==='moveCard') optimistic.status=collection.stacks.find(stack=>String(stack.id)===desired.stackId)?.title
  delete optimistic.category
  const ordered=predecessorId && ['tasks','calendar'].includes(record.source)
  return {version:1,id,accountKey,operation,targetKey,input:ordered?{...desired,predecessorId}:desired,
    record:{...locator,remote},collection,base,desired,optimistic}
}

export const durablePendingRow = row => Boolean(row?.entry?.id && pendingStatuses.includes(row.status))

export function durableEditStatus(row, now) {
  const {entry,outcome}=row
  const status=row.status==='pending'&&row.nextAttemptAt>now?'waiting':row.status
  const messages={
    PERMISSION:'Nextcloud denied this edit. Check your access before retrying.',
    AUTH:'Reconnect the original account to send this edit.',
    CONFLICT:'Nextcloud changed the same item. Review your draft and the current item.',
    PLANNER_RECONCILE:'Waiting for changes from an older planner to finish syncing. Your checklist tasks are saved.',
    FOLDER_CONFLICT:'The planner folder or one of its linked identities changed. Sync the planner, then review this checklist.',
    FOLDER_MISSING:'An expected planner file is missing. Restore it in Nextcloud Files before retrying this checklist.',
    UNCERTAIN_CREATE:'Nextcloud may already have created this item. Check the source before creating it again.',
    NOTE_TAGS_PENDING:'Your note was created. Its selected tags still need to be applied.',
    PARTIAL_CREATE:'Nextcloud created this item, but some details could not be verified. Check the existing item before editing it again.',
    VALIDATION:'This saved change needs review before it can be sent.',
  }
  const display = value => (typeof value==='string'?value:JSON.stringify(value)??'').slice(0,16000)
  const conflicts=outcome?.code==='CONFLICT'&&outcome?.fields
    ? outcome.fields.map(field=>({field,local:display(entry.desired?.[field]),remote:display(outcome.current?.[field])})) : undefined
  const title=outcome?.code==='PERMISSION'?entry.optimistic?.title:entry.optimistic?.title??entry.record?.title
  return {id:entry.id,recordId:entry.record?.id??entry.optimistic?.id,operation:entry.operation,status,
    ...(title?{title}:{}),...(conflicts?.length?{conflicts}:{}),...(messages[outcome?.code]?{message:messages[outcome.code]}:{})}
}

export function sameNativeRecord(before,after) {
  if (!validRecord(after) || before.source!==after.source || before.id!==after.id) return false
  if (before.source==='notes') return String(before.remote.nativeId)===String(after.remote?.nativeId)
  if (before.collectionId!==after.collectionId) return false
  return before.source==='deck'
    ? String(before.remote.nativeId)===String(after.remote?.nativeId) && String(before.remote.boardId)===String(after.remote?.boardId)
    : before.remote.href===after.remote?.href && before.remote.uid===after.remote?.uid
}

const review = (code, current, fields) => ({status:'review',code,...(current&&fields?.length?{current,fields}:{})})
const confirmed = (record, collection) => ({status:'confirmed',record,collection})

function priorReceipt(entry,predecessor) {
  const id=entry.input?.predecessorId, prior=predecessor?.outcome
  if (!uuid.test(id||'') || predecessor?.id!==id || predecessor.accountKey!==entry.accountKey ||
      predecessor.targetKey!==entry.targetKey || prior?.status!=='confirmed' || prior.verifiedWrite!==true ||
      prior.deleted || !sameNativeRecord(entry.record,prior.record) ||
      prior.collection?.remote?.href!==entry.collection.remote.href || !durableRecord(prior.record,prior.collection) ||
      !verifiedDeletionRecord(prior.record))return undefined
  return prior.record
}

export async function runDurableEdit({entry, accountKey, mayHaveSent, client, createdNote, predecessor, wasSent=()=>false, putEtag=()=>undefined}) {
  let knownNote=createdNote
  try {
    if (entry?.version!==1 || !uuid.test(entry.id||'') || entry.accountKey!==accountKey || !DURABLE_OPERATIONS.includes(entry.operation) || !durableCollection(entry.collection))
      return review('VALIDATION')
    const {operation,input,record,collection}=entry
    if(isDurableDeletion(operation)){
      if(!durableRecord(record,collection) || !verifiedDeletionRecord(record) || deletions[operation]!==record.source ||
         input?.id!==record.id || input.etag!==record.etag || entry.targetKey!==sha256(nativeKey(record)))return review('VALIDATION')
      let approved=record
      if(input.predecessorId!==undefined){
        // SQLite carries this receipt across process exit and foreground
        // adoption. A later GET alone cannot authorize a different version.
        const prior=priorReceipt(entry,predecessor)
        if(!prior || !matchesReviewedDavDelete(record,prior))return review('CONFLICT')
        approved=prior
      }
      // The shared adapter verifies write authority, exact UID, the previous
      // document and strong ETag before DELETE, including after a lost reply.
      const result=await client[operation]({id:approved.id,etag:approved.etag},approved,collection)
      return result?.deleted===true?{...confirmed(approved,collection),deleted:true}:review('CONFLICT')
    }
    const source = durableCreationSource(operation)
    if (source) {
      if (source!==collection.source) return review('VALIDATION')
      const isDav = ['tasks','calendar'].includes(source)
      if (isDav && input.requestId!==entry.id) return review('VALIDATION')
      if (knownNote!==undefined && (source!=='notes' || !nativeNumber(knownNote))) return review('VALIDATION')
      if (!isDav && mayHaveSent && !knownNote) return review('UNCERTAIN_CREATE')
      const saved = knownNote ? {id:knownNote,category:input.category} : source === 'tasks' && mayHaveSent
        ? await client.createTask(input,collection,{verifyBeforeWrite:true})
        : await client[operation](input, collection)
      if(source==='notes' && nativeNumber(saved?.id))knownNote=String(saved.id)
      let created = saved?.record ?? await client.createdRecord(source,saved,collection)
      if (!validRecord(created) || created.source!==source || source!=='notes' && created.collectionId!==collection.id ||
          isDav && (created.remote?.href!==entry.href || created.remote?.uid!==(source==='calendar'?`nextspace-${entry.id}`:entry.id))) return review('VALIDATION')
      if(source==='notes' && knownNote && (input.tagIds?.length || input.newTags?.length)){
        if(created.creationWarning)return {status:'waiting',code:'NOTE_TAGS_PENDING'}
        try{
          const {tags}=await client.addNoteTags(input,created)
          created={...created,fileTags:tags,tagDetails:tags,tags:[...new Set([...(created.favorite?['Favorite']:[]),...tags.map(tag=>tag.title)])]}
        }catch(error){
          if(transient.has(error?.code)||error?.status===429||error?.status>=500)return {status:'waiting',code:'NOTE_TAGS_PENDING'}
          return {...confirmed(created,collection),status:'review',code:'NOTE_TAGS_PENDING'}
        }
      }
      const outcome=confirmed(created,saved?.verifiedCollection??collection)
      return saved?.warning||created.creationWarning?{...outcome,status:'review',code:'PARTIAL_CREATE'}:outcome
    }
    if (!editableSources[operation].includes(record?.source) || !durableRecord(record,collection) ||
        !entry.base || !entry.desired || !Object.keys(entry.desired).length) return review('VALIDATION')
    const {record:fresh,verifiedCollection:currentCollection=collection}=await client.refreshRecordForEdit(record,collection)
    if (!sameNativeRecord(record,fresh) || fresh.readonly || record.source==='calendar'&&!isOrdinaryDurableEvent(fresh)) return review('PERMISSION')
    const current = valuesOf(fresh,Object.keys(entry.desired))
    const recovery = recoverLocalEdit({base:entry.base,desired:entry.desired,current})
    if (recovery.decision==='confirmed') return confirmed(fresh,currentCollection)
    if (recovery.decision==='review') return review('CONFLICT',current,recovery.fields)
    const desired=entry.desired, etag=fresh.etag
    let saved
    if (operation==='setTaskCompleted'||operation==='updateTaskStatus') saved=await client.updateTaskStatus({status:desired.status,etag},fresh)
    else if (operation==='setCardCompleted') saved=await client.setCardCompleted({completed:desired.completed},fresh)
    else if (operation==='moveCard') saved=await client.moveCard({stackId:desired.stackId},fresh,currentCollection)
    else if (operation==='updateDescription') saved=await client.updateDescription({description:desired.body,etag},fresh)
    else if (operation==='updateRecordDates') saved=await client.updateRecordDates({...desired,etag},fresh)
    else if (operation==='updateNote') saved=await client.updateNote({title:desired.title??fresh.title,content:desired.body??fresh.body,
      ...(desired.category!==undefined?{category:desired.category}:{}),etag,
      base:{title:fresh.title,content:fresh.body,category:fresh.remote?.category}},fresh)
    else {
      const {body,...fields}=desired
      // The existing event API requires both dates if either is edited.
      saved=await client.updateEvent({id:fresh.id,etag,...fields,...(body!==undefined?{description:body}:{})},fresh,currentCollection)
    }
    const latest = await client.savedRecord(fresh,currentCollection,saved)
    if (!sameNativeRecord(record,latest)) return review('CONFLICT')
    const latestValues=valuesOf(latest,Object.keys(desired))
    const verified=recoverLocalEdit({base:entry.base,desired,current:latestValues})
    if (verified.decision!=='confirmed') return review('CONFLICT',latestValues,verified.fields)
    // A GET after a successful update can already be another person's edit.
    // Only the validator on our PUT can advance a following delete intent.
    const written=putEtag()??saved?.writeEtag
    // Field-level rebases remain safe for edits. They do not prove that the
    // user reviewed every part of the revision a later DELETE would erase.
    const baseline=input?.predecessorId===undefined?record:priorReceipt(entry,predecessor)
    return {...confirmed(latest,saved?.verifiedCollection??currentCollection),
      ...(written && written!==etag && written===latest.etag && baseline?.etag===etag &&
          davDeleteCandidate(baseline) && verifiedDeletionRecord(latest)?{verifiedWrite:true}:{})}
  } catch (error) {
    const code = typeof error?.code==='string'&&/^[A-Z_]{1,64}$/.test(error.code)?error.code:'UNKNOWN'
    if (!knownNote && ['createCard','createNote'].includes(entry?.operation) && (mayHaveSent || wasSent()) && !['PERMISSION','VALIDATION'].includes(code))
      return review('UNCERTAIN_CREATE')
    if (transient.has(code) || error?.status===429 || error?.status>=500) return {status:'waiting',code}
    // Some native methods report successful-but-unverified writes as
    // unavailable. A second exact read can prove these ordinary updates.
    if (code==='UNAVAILABLE'&&wasSent()&&!mayHaveSent) return {status:'waiting',code}
    return review(code)
  }
}
