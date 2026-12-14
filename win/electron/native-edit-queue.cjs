const { readFile, stat } = require('node:fs/promises')
const path = require('node:path')

const {loadDavRules,davOperations,validDavEntry,deleting,applyDavEdit,advanceDavEdit}=require('./dav-edits.cjs')
const QUEUED_OPERATIONS = Object.freeze(['createTask','createNote',...davOperations])
const VERSION = 1
const MAX_ENTRIES = 100
const MAX_FILE_BYTES = 8 * 1024 * 1024
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const STATUS = ['pending', 'sending', 'waiting', 'review']
const RETRYABLE = new Set(['AUTH', 'NETWORK', 'TIMEOUT', 'RATE_LIMIT', 'NEXTCLOUD', 'CACHE_WRITE'])
const escapedCode = /^[A-Z_]{1,48}$/
const bounded = (value, max, empty = false) => typeof value === 'string' && value.length <= max && !value.includes('\0') && (empty || Boolean(value.trim()))
const validDate = value => value === undefined || typeof value === 'string' && value.length <= 80 && Number.isFinite(Date.parse(value))
const nativeId = value => typeof value === 'string' && /^[1-9]\d{0,15}$/.test(value) && Number.isSafeInteger(Number(value))

function hasExactly(value, keys) {
  return value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(key => keys.includes(key))
}

function validEntry(item) {
  if (!hasExactly(item, ['id','operation','source','collectionId','destination','title','recordId','nativeId','baseDescription','description','task','note','dav','postStarted','status','attempts','nextAttemptAt','code','remoteDescription']) ||
      !UUID.test(item.id || '') || !QUEUED_OPERATIONS.includes(item.operation) || !STATUS.includes(item.status) ||
      !bounded(item.collectionId, 2048) || !bounded(item.title, 500) || !Number.isSafeInteger(item.attempts) || item.attempts < 0 ||
      !Number.isSafeInteger(item.nextAttemptAt) || item.nextAttemptAt < 0 || item.code !== undefined && !escapedCode.test(item.code) ||
      item.remoteDescription !== undefined && !bounded(item.remoteDescription, 16000, true)) return false
  if(item.dav!==undefined)return validDavEntry(item) &&
    ['note','task','postStarted','description','baseDescription','nativeId','remoteDescription'].every(key=>item[key]===undefined)
  if (item.operation === 'createNote') {
    const note=item.note
    return item.source==='notes' && hasExactly(note,['content','category','tagIds','newTags']) && bounded(note.content,500000,true) &&
      bounded(note.category,200,true) && [note.tagIds,note.newTags].every(values=>Array.isArray(values) && values.length<=100) &&
      note.tagIds.every(nativeId) && note.newTags.every(name=>bounded(name,200)) &&
      (item.postStarted===undefined || item.postStarted===true) && (item.nativeId===undefined || item.postStarted && nativeId(item.nativeId)) &&
      (item.recordId===undefined || item.nativeId && bounded(item.recordId,2048)) &&
      ['destination','baseDescription','description','task','remoteDescription'].every(key=>item[key]===undefined)
  }
  if (item.note!==undefined || item.postStarted!==undefined) return false
  if (item.operation === 'createTask') {
    const task = item.task
    return item.source === 'tasks' && bounded(item.destination, 4096) &&
      item.recordId === undefined && item.nativeId === undefined && item.baseDescription === undefined && item.description === undefined && item.remoteDescription === undefined &&
      hasExactly(task, ['description','start','due','completed','tags']) && bounded(task.description, 500000, true) && validDate(task.start) && validDate(task.due) &&
      (task.completed === undefined || typeof task.completed === 'boolean') && (task.tags === undefined || Array.isArray(task.tags) && task.tags.length <= 100 && task.tags.every(tag => bounded(tag, 200)))
  }
  return item.operation==='updateDescription' && item.source === 'deck' && nativeId(item.destination) && nativeId(item.nativeId) && bounded(item.recordId, 2048) &&
    item.task === undefined && bounded(item.baseDescription, 500000, true) && bounded(item.description, 500000, true)
}

function checkedJournal(value, scope) {
  if (!hasExactly(value, ['schemaVersion','scope','entries']) || value.schemaVersion !== VERSION || value.scope !== scope ||
      !Array.isArray(value.entries) || value.entries.length > MAX_ENTRIES || value.entries.some(item => !validEntry(item)) ||
      new Set(value.entries.map(item => item.id)).size !== value.entries.length) {
    throw new Error('Saved native edits need review. The existing queue was preserved.')
  }
  const removed=new Set()
  for(const entry of value.entries){
    if(removed.has(lane(entry)))throw Error('A saved change follows a pending deletion.')
    if(deleting(entry.operation))removed.add(lane(entry))
  }
  return value.entries
}

// A waiting or conflicted predecessor blocks only this native resource.
function lane(entry){
  if(entry.dav)return 'dav:'+entry.dav.reviewed.remote.href
  if(entry.source==='deck')return 'deck:'+entry.destination+':'+entry.nativeId
  return 'create:'+entry.id
}
function heads(entries) {
  const seen=new Set()
  return entries.filter(entry=>{
    const key=lane(entry)
    if(seen.has(key))return false
    seen.add(key)
    return entry.status!=='review'
  })
}
function confirmedEntries(entries,attempt,result) {
  const rest=entries.filter(entry=>entry.id!==attempt.id)
  if(attempt.dav){
    const next=rest.findIndex(entry=>lane(entry)===lane(attempt))
    if(next>=0)rest[next]=advanceDavEdit(rest[next],result.verifiedRecord)
  }
  return rest
}
const defaultClock = { now: Date.now, setTimeout, clearTimeout }
const storageError = 'Local changes could not be saved. Check available disk space and folder permissions.'
const queueWarning = 'The pending Nextcloud edits could not be read. Existing files were preserved.'
const safeErrorCode = error => typeof error?.code === 'string' && escapedCode.test(error.code) ? error.code : 'UNKNOWN'
const retryDelay = attempt => Math.min(120000, 3000 * 2 ** Math.min(6, attempt - 1))

/** Account-owned local journal and one sender. Disk and network use separate lanes. */
function createNativeEditQueue({writeJson, send, changed = () => {}, clock = defaultClock, read = readJournal}) {
  let active, running = false, timer, disk = Promise.resolve()
  function serialize(work) {
    const next = disk.then(work)
    disk = next.then(() => {},() => {})
    return next
  }
  function current(session) { return session && active === session }
  function schedule() {
    clock.clearTimeout(timer)
    timer = undefined
    if (running || !active?.ready || !active.enabled) return
    const due = Math.min(...heads(active.entries).map(entry => entry.nextAttemptAt))
    if (!Number.isFinite(due)) return
    timer = clock.setTimeout(() => { timer = undefined; void drain() }, Math.max(0, due - clock.now()))
    timer?.unref?.()
  }
  async function persist(session, entries) {
    const journal = {schemaVersion: VERSION, scope: session.store.scope, entries}
    checkedJournal(journal, session.store.scope)
    if (Buffer.byteLength(JSON.stringify(journal, null, 2)) + 1 > MAX_FILE_BYTES) throw new Error('Too many unsynced changes. Review pending edits before saving another item.')
    try { await writeJson(session.file, journal, {backup:false}) }
    catch { throw new Error(storageError, {cause: {code:'CACHE_WRITE'}}) }
    session.entries = entries
  }
  async function activate(store, enabled) {
    const session = store?.directory && /^account-[a-f0-9]{64}$/.test(store.scope || '') ?
      {store, enabled, file:path.join(store.directory,'native-edit-queue.json'), entries:[], ready:false, warning:undefined} : undefined
    active = session
    schedule()
    if (!session) return
    await serialize(async () => {
      await loadDavRules()
      if (!current(session)) return
      try {
        const saved = await read(session.file)
        if (saved !== null) session.entries = checkedJournal(saved, store.scope).map(entry => entry.status === 'sending' ? {...entry, status:'pending', nextAttemptAt:0} : entry)
        session.ready = true
      } catch { session.warning = queueWarning }
    })
    if (current(session)) schedule()
  }
  async function drain() {
    if (running || !active?.enabled || !active.ready) return
    const session = active
    running = true
    try {
      const attempt = await serialize(async () => {
        if (!current(session)) return
        const target = heads(session.entries).find(entry => entry.nextAttemptAt <= clock.now())
        if (!target) return
        const sending = {...target,status:'sending', attempts:Math.min(Number.MAX_SAFE_INTEGER, target.attempts + 1)}
        await persist(session, session.entries.map(entry => entry.id === target.id ? sending : entry))
        // This transition changes progress only. The provisional record and
        // all edit authority are unchanged, so publish the queue indicator alone.
        if (current(session)) changed('status')
        return sending
      })
      if (!attempt || !current(session)) return
      let result
      const checkpoint=patch=>serialize(async()=>{
        if (!current(session)) throw Error('The active account changed.')
        const index=session.entries.findIndex(entry=>entry.id===attempt.id && entry.status==='sending')
        if (index<0 || attempt.operation!=='createNote' && !attempt.dav) throw Error('The pending change is unavailable.')
        const entries=[...session.entries]
        entries[index]={...entries[index],...patch}
        await persist(session,entries)
      })
      try { result = await send(attempt, session.store, () => Boolean(current(session)),checkpoint) }
      catch(error) {
        const code = safeErrorCode(error)
        result = {status: RETRYABLE.has(code) || error?.status >= 500 ? 'waiting' : 'review', code}
      }
      await serialize(async () => {
        if (!current(session)) return
        const entries = result.status === 'confirmed' ? confirmedEntries(session.entries,attempt,result) : session.entries.map(entry => {
          if (entry.id !== attempt.id) return entry
          const {status,code,remoteDescription} = result
          return {...entry,status,code,remoteDescription, nextAttemptAt: status === 'waiting' ? clock.now() + retryDelay(attempt.attempts) : 0}
        })
        await persist(session, entries)
        if (current(session)) changed()
      })
    } catch {
      if (current(session)) {
        // Disk failures never authorize a request or busy retry. The unchanged
        // journal can recover the attempted write on the next reopen.
        session.ready = false
        session.warning = storageError
        session.entries = session.entries.map(entry => entry.status==='sending' ? {...entry,status:'waiting'} : entry)
        changed()
      }
    } finally { running = false; schedule() }
  }
  async function enqueue(store, input) {
    const session = active
    return serialize(async () => {
      if (!current(session) || session.store !== store || !session.ready || !session.enabled) throw new Error('Local saving is unavailable for this account. Your draft was kept.')
      if(typeof input==='function')input=input(session.entries)
      const previous=session.entries.filter(entry=>lane(entry)===lane(input))
      if(session.entries.some(entry=>entry.id===input.id) || previous.some(entry=>entry.status==='review'||deleting(entry.operation)) ||
         input.source==='deck' && previous.length && input.baseDescription!==previous.at(-1).description)
        throw new Error('Review the pending edit for this item before saving another change.')
      await persist(session, [...session.entries, {...input,status:'pending',attempts:0,nextAttemptAt:0}])
      if (!current(session)) throw new Error('The active account changed. The edit was kept with its original account.')
      // The local IPC response comes from saved state. Sending starts in its own task.
      schedule()
      return input.id
    })
  }
  async function manage(store, id, discard) {
    const session = active
    await serialize(async () => {
      if (!current(session) || session.store !== store || !session.ready) throw new Error('Pending edits are unavailable for this account.')
      if (typeof id !== 'string' || !UUID.test(id)) throw new Error('Choose an available saved edit.')
      const target = session.entries.find(entry => entry.id === id)
      if (!target || target.status === 'sending') throw new Error('The edit is unavailable or already syncing.')
      const related=session.entries.filter(entry=>lane(entry)===lane(target))
      if(discard && related.at(-1)!==target)throw Error('Discard later changes to this item first.')
      if(!discard && (related[0]!==target||target.dav?.unverified&&deleting(target.operation)))
        throw Error('Review the earlier change or discard this deletion and review the current item.')
      const entries = discard ? session.entries.filter(entry=>entry!==target) : session.entries.map(entry => entry===target ? {...entry, status:'pending', code:undefined, nextAttemptAt:0, remoteDescription:undefined} : entry)
      await persist(session, entries)
      schedule()
    })
  }
  return {activate, enqueue, manage, ready:store=>Boolean(active && active.store===store && active.ready && active.enabled), entries:store=>active && active.store===store ? active.entries : [], warning:store=>active && active.store===store ? active.warning : undefined}
}

async function readJournal(file) {
  try {
    if ((await stat(file)).size > MAX_FILE_BYTES) throw new Error(queueWarning)
    return JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    if (error?.code === 'ENOENT') return null
    throw error
  }
}

const messages = {
  AUTH:'Reconnect the original account to send this edit.',
  CONFLICT:'The same item changed in Nextcloud. Review the current item and your draft.',
  PERMISSION:'Nextcloud denied this edit. Check your access before retrying.',
  UNAVAILABLE:'The original item or destination could not be verified. Check it before trying again.',
  UNCERTAIN_CREATE:'The item may already exist in Nextcloud. Review the saved draft and your Nextcloud items.',
  VALIDATION:'This saved change needs review before it can be sent.',
}

function publicNativeEditStatus(entries, resolveRecordId, readable=()=>true) {
  return entries.map(entry=>{
    const show=entry.code!=='PERMISSION'&&readable(entry)
    return {id:entry.id,operation:entry.operation,recordId:entry.recordId?resolveRecordId(entry.recordId):`pending:${entry.id}`,
      title:show?entry.title:'Unavailable item',status:entry.status,
      ...(messages[entry.code]?{message:messages[entry.code]}:{}),
      ...(show&&entry.remoteDescription!==undefined?{conflicts:[{field:'body',local:entry.description.slice(0,16000),remote:entry.remoteDescription}]}:{})}
  })
}

function projectNativeEdits(entries, records, collections, {canEdit, collectionAllowed, recordAllowed, resolveRecordId,noteAllowed=()=>false,
    readable, matches=()=>true,baseRecord=record=>({...record,localEdit:true})}) {
  const pending = new Map()
  for(const entry of entries)if(entry.dav||entry.source==='deck'){
    const id=resolveRecordId(entry.recordId)
    if(!pending.has(id))pending.set(id,[])
    pending.get(id).push(entry)
  }
  const visibleRecords=[]
  for(let index=0;index<records.length;index++){
    const original=records[index]
    const edits=pending.get(original.id)
    let record=original
    if(recordAllowed(record,index)){
      if(canEdit)record=baseRecord(record,index)
      if(edits && !edits.some(entry=>entry.status==='review' || entry.source!==record.source || entry.collectionId!==record.collectionId || !matches(entry,index))){
        if(deleting(edits.at(-1).operation))continue
        for(const edit of edits)record=edit.dav?applyDavEdit(record,edit):{...record,body:edit.description}
      }
    }
    visibleRecords.push(record)
  }
  const destinations = new Map(collections.map(collection=>[collection.id,collection]))
  for (const entry of entries) {
    if (entry.operation==='createNote' && !entry.recordId && noteAllowed(entry.collectionId)) {
      const {category,content,newTags}=entry.note
      const collection=destinations.get(entry.collectionId)??{id:entry.collectionId,source:'notes',title:category||'Uncategorized (default)',readonly:true}
      destinations.set(collection.id,collection)
      visibleRecords.push({id:'pending:'+entry.id,source:'notes',kind:'note',title:entry.title,body:content,readonly:true,
        collectionId:collection.id,collectionTitle:collection.title,tags:newTags})
    }
    if (entry.operation!=='createTask' || entry.status==='review' || !collectionAllowed(entry.collectionId)) continue
    const collection = destinations.get(entry.collectionId)
    if (collection?.source!=='tasks') continue
    const {description,start,due,completed,tags} = entry.task
    visibleRecords.push({id:`pending:${entry.id}`,source:'tasks',kind:'task',collectionId:collection.id,collectionTitle:collection.title,title:entry.title,body:description,
      readonly:true,completed:Boolean(completed),status:completed?'COMPLETED':'NEEDS-ACTION',start,due,tags})
  }
  return {records:visibleRecords, collections:[...destinations.values()].map(collection=>canEdit&&['tasks','notes'].includes(collection.source)&&collectionAllowed(collection.id)?{...collection,localEdit:true}:collection),
    queuedNativeOperations:canEdit ? [...QUEUED_OPERATIONS] : [],pendingNativeEdits:publicNativeEditStatus(entries,resolveRecordId,readable)}
}

module.exports = {createNativeEditQueue, projectNativeEdits, publicNativeEditStatus, QUEUED_OPERATIONS}
