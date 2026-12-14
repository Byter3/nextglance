const { app, BrowserWindow, ipcMain:electronIpc, shell, safeStorage, dialog, session, Tray, Menu, screen, nativeTheme } = require('electron')
const {actionHandlers}=require('./ipc-feedback.cjs')
const ipcMain=actionHandlers(electronIpc)
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { randomUUID } = require('node:crypto')
const {isDeepStrictEqual}=require('node:util')
const fs = require('node:fs/promises')
const { configureProfile } = require('./profile.cjs')
const { safeUrl, trustedSender, LoginFlowRegistry, deniedSource } = require('./security.cjs')
const { OperationLanes } = require('./operation-lanes.cjs')
const { createPageHandlers, removeDeniedPage } = require('./pages.cjs')
const { createCalendarDeleteHandler } = require('./calendar-delete.cjs')
const {createNativeActions}=require('./native-actions.cjs')
const { createTaskDeleteHandler } = require('./task-delete.cjs')
const { createDeckCommentsHandler } = require('./deck-comments.cjs')
const {refreshEditRecord} = require('./edit-review.cjs')
const { restoreSavedAccount } = require('./auth-restore.cjs')
const { CalendarScheduler } = require('./scheduling.cjs')
const { migrateDeckNoteLinks } = require('./note-link-migration.cjs')
const { createViewPreferenceHandlers } = require('./view-preferences.cjs')
const {sendNoteCapture} = require('./note-capture.cjs')
const { createNativeEditQueue, publicNativeEditStatus } = require('./native-edit-queue.cjs')
const {davOperations,eligibleDavEdit,prepareDavEdit,sendDavEdit}=require('./dav-edits.cjs')
const {createPublicationReader}=require('./publication.cjs')
const readPublication=createPublicationReader()

configureProfile(app)
const testMode = !app.isPackaged && process.env.NEXTSPACE_TEST_MODE === '1'
let window, store, client, desktopWindows, connection = { connected: false }, mode = 'disconnected'
let validateNoteFolder, validateNoteTagSelection
let notePreviews
let WorkspaceStore, accountScope, atomicWriteJson, NextcloudClient, beginLoginFlow, pollLoginFlow, calendarInterval, createPlannerWorkspace, createEmptyState, normalizeEventDetails, adoptCalendarSeriesEdit, normalizeEventAttendees, normalizeEventParticipation, taskCreationOptions, ViewPreferencesClient
let taskDeleteOperation
let priorityUrgencyHours,readPriorityHours,savePriorityHours
let recoverLocalEdit, deckDescriptionMatches
let dataDirectory, credentialPath, credentialDirectory, activeCredentialPath, entryUrl, startupWarning
const operations = new OperationLanes()
let refreshPromise
let SourceHistorySession, readCalendarHistory, saveCalendarHistory, calendarHistoryCovers, createResourceCache, refreshSourceSession, refreshTimelineSession, normalizeTimelineScope, historySession
const timelineChecks = new Map(), timelineRefreshes = new Map(), boundedCalendarReads = new Map()
const resourceCaches = new WeakMap()
let verifiedSources = new Set()
const loginFlows = new LoginFlowRegistry()
const sourceNames = ['tasks', 'calendar', 'deck', 'notes', 'collectives']
const scheduler = new CalendarScheduler({writeJson: (...args) => atomicWriteJson(...args)})
const nativeEdits = createNativeEditQueue({
  writeJson: (...args) => atomicWriteJson(...args),
  send: (entry, owner, current, checkpoint) => operations.run(() => sendNativeEdit(entry, owner, current, checkpoint)),
  changed: phase => {
    if (phase !== 'status' || !connection.connected) return sendWorkspaceUpdate()
    if (!window || window.isDestroyed() || window.webContents.isDestroyed()) return
    const statuses=store.statusSnapshot()
    window.webContents.send('nextspace:nativeQueueChanged', {
      expectedAccount:{serverUrl:connection.serverUrl,username:connection.username},
      pendingNativeEdits:publicNativeEditStatus(nativeEdits.entries(store), id=>store.resolveRecordId(id),
        entry=>!deniedSource(statuses,entry.source,entry.collectionId)),
    })
  },
})
const cleanClone = value => structuredClone(value)

function sendWorkspaceUpdate() {
  if (window && !window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('nextspace:stateChanged', state())
}

function nativeClient(credentials, accountStore) {
  const resources = createResourceCache({directory:path.join(accountStore.directory,'source-resources'),serverUrl:credentials.serverUrl,writeJson:atomicWriteJson})
  const next = new NextcloudClient(credentials,{accountKey:accountStore.scope,resourceCache:resources,incrementalNotes:true})
  resourceCaches.set(next,resources)
  const cache = accountStore.cacheSnapshot()
  next.primeDavState({accountKey:accountStore.scope,records:cache.records,collections:cache.collections,checkpoint:cache.davCheckpoint})
  return next
}
async function switchHistory(accountStore) {
  const [days,hours] = await Promise.all([readCalendarHistory(accountStore.directory),readPriorityHours(accountStore.directory)])
  priorityUrgencyHours=hours
  historySession?.close()
  if(client)resourceCaches.get(client)?.close()
  historySession = new SourceHistorySession(days)
}

function boundedString(value, label, maximum, allowEmpty = false) {
  if (typeof value !== 'string' || (!allowEmpty && !value.trim()) || value.length > maximum || value.includes('\0')) throw new Error(`${label} is missing or too long.`)
  return value
}
function inputObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid action input.')
  return value
}
function assertExpectedAccount(expected) {
  if(expected===undefined)return
  if(!connection.connected||expected?.serverUrl!==connection.serverUrl||expected?.username!==connection.username)throw new Error('The active account changed. Your draft was kept.')
}
function encryptCredentials(credentials) {
  if (!safeStorage.isEncryptionAvailable() || (process.platform === 'linux' && safeStorage.getSelectedStorageBackend?.() === 'basic_text')) throw new Error('Secure system credential storage is unavailable. Enable Windows credential protection and restart NextGlance before connecting.')
  return safeStorage.encryptString(JSON.stringify(credentials)).toString('base64')
}
async function writeCredentials(credentials, scope) {
  const encrypted = encryptCredentials(credentials)
  const accountPath = path.join(credentialDirectory, `${scope}.encrypted.json`)
  await atomicWriteJson(accountPath, { schemaVersion: 1, scope, encrypted }, { backup: false })
  await atomicWriteJson(credentialPath, { schemaVersion: 1, scope, serverUrl: credentials.serverUrl, username: credentials.accountUser }, { backup: false })
  if (activeCredentialPath && activeCredentialPath !== accountPath) await fs.unlink(activeCredentialPath).catch(() => {})
  activeCredentialPath = accountPath
}
function state() {
  const {current,queued}=readPublication(store,nativeEdits)
  const statuses = current.cache.statuses
  const warning = nativeEdits.warning(store) || startupWarning
  const snapshot = {
    mode, workspace: current.workspace, revision: current.revision, recordIdAliases: store.recordIdAliases(), calendarHistoryDays: historySession?.days ?? null,priorityUrgencyHours,
    ...queued, statuses: statuses.map(status => mode === 'live' && !verifiedSources.has(status.source) && status.state === 'connected' ? { ...status, state: 'unavailable', message: 'Cached from a previous session. Refresh to check this source before editing.' } : status),
    connection: cleanClone(connection), storage: { ...store.storage(), ...(warning ? { message: warning } : {}) },
    pendingSchedules: scheduler.pending(store).map(pending => ({...pending,recordId:store.resolveRecordId(pending.recordId)})),
    ...(current.cache.theme ? { theme: cleanClone(current.cache.theme) } : {}),
  }
  desktopWindows?.observe(snapshot)
  return snapshot
}
async function loadDisconnected() {
  const nextStore = await WorkspaceStore.open({ dataDir: dataDirectory, scope: 'local', initialState: createEmptyState() })
  await switchHistory(nextStore)
  store = nextStore; client = null; mode = 'disconnected'; connection = { connected: false }; verifiedSources = new Set()
  desktopWindows?.activate(store)
  await nativeEdits.activate(store, false)
  await scheduler.load(store)
  return state()
}
function freshLiveState() {
  return { workspace: createPlannerWorkspace(), records: [], collections: [], statuses: sourceNames.map(source => ({ source, state: 'unavailable', count: 0, message: 'Refresh to load data from Nextcloud.' })) }
}
async function refreshSources(selected = sourceNames) {
  if (mode === 'disconnected') return state()
  requireLiveConnection()
  if (refreshPromise) return refreshPromise
  const activeStore=store,activeClient=client,session=historySession
  const operation = refreshSourceSession({store:activeStore,client:activeClient,session,selected,sources:sourceNames,resourceCache:resourceCaches.get(activeClient),current:()=>store===activeStore&&client===activeClient&&historySession===session,onVerified:(successful,refreshed)=>{verifiedSources=new Set([...verifiedSources].filter(source=>!refreshed.includes(source)).concat([...successful]))}}).then(()=>state())
  refreshPromise = operation
  try { return await operation } finally { if (refreshPromise === operation) refreshPromise = undefined }
}
function withTimelineScope(input, pending, run) {
  const scope = normalizeTimelineScope(input)
  if (!scope) throw new Error('Choose a valid Timeline date range and sources.')
  requireLiveConnection()
  const activeStore = store, activeClient = client, sourceSession = historySession
  const key = JSON.stringify(scope)
  if (pending.has(key)) return pending.get(key)
  const current = () => store===activeStore && client===activeClient && historySession===sourceSession && connection.connected
  const operation = Promise.resolve().then(() => run(scope, activeClient, activeStore, sourceSession, current))
    .finally(() => pending.delete(key))
  pending.set(key, operation)
  return operation
}
async function checkTimeline(input) {
  if (mode!=='live'||!client||!connection.connected) return null
  return withTimelineScope(input,timelineChecks,async(scope,activeClient,_owner,sourceSession,current)=>{
    const ticket=sourceSession.ticket(), active=()=>current()&&ticket.current()
    const revision=await activeClient.checkTimeline(scope,{isActive:active})
    return active()?revision:null
  })
}
function readTimelineSources(input, pending, sources) {
  return withTimelineScope(input,pending,async(scope,activeClient,activeStore,sourceSession,current)=>{
    const ticket=sourceSession.ticket(),active=()=>current()&&ticket.current()
    const horizon=sourceSession.calendarHorizon
    if(sources && horizon && calendarHistoryCovers(horizon.status,horizon.days,scope))return state()
    const result=await refreshTimelineSession({store:activeStore,client:activeClient,session:sourceSession,current,scope,sources,resourceCache:resourceCaches.get(activeClient)})
    if(!active()) throw new Error('The Timeline changed during refresh. Try again.')
    if(!result.complete){
      if(result.applied)sendWorkspaceUpdate()
      throw new Error('Some Timeline sources could not refresh. Try again.')
    }
    return state()
  })
}
const refreshTimeline = input => readTimelineSources(input,timelineRefreshes)
const readCalendarWindow = input => readTimelineSources({from:input?.from,to:input?.to,collectionIds:input?.collectionIds ?? null},boundedCalendarReads,['calendar'])
async function setCalendarHistoryDays(days) {
  if(mode!=='live'||!store.directory||connection.recoveryOnly)throw new Error('Reconnect your saved account before changing Calendar history.')
  const activeStore=store,session=historySession
  const ticket=await session.set(days,value=>saveCalendarHistory(activeStore.directory,value,{writeJson:atomicWriteJson}))
  // The old pass remains cancelable and cannot publish a different history choice.
  if(refreshPromise)await refreshPromise.catch(()=>{})
  if(store!==activeStore||historySession!==session||!ticket.current())return state()
  return connection.connected&&client?refreshSources(['calendar']):state()
}
async function commitSourceEdit(record, saved, {attachmentFileIds,returnState = true} = {}) {
  const collection = store.collectionSnapshot(record.collectionId, record.source)
  const updated = await client.savedRecord(record, collection, saved)
  // Take the cache inside the short commit lock: a background refresh may have
  // completed since savedRecord read the response. Never replace other items.
  await store.updateCache(cache => {
    if (cache.statuses.some(status => status.source === record.source && (status.permissionDenied || status.revokedCollectionIds?.includes(record.collectionId)))) return cache
    const collections = cache.collections.map(item=>saved?.verifiedCollection?.id===item.id&&saved.verifiedCollection.source===item.source&&saved.verifiedCollection.remote?.href===item.remote?.href?saved.verifiedCollection:item)
    if (updated.source === 'notes' && !collections.some(item => item.id === updated.collectionId)) collections.push({ id: updated.collectionId, source: 'notes', title: updated.collectionTitle, remote: { category: updated.remote.category } })
    const id = store.resolveRecordId(record.id)
    const records = cache.records.map(item => {
      if (item.id === id) {
        if (record.eventSeries && item.etag !== record.etag && item.etag !== updated.etag) return item
        return {...updated,id,...(attachmentFileIds ? {attachmentFileIds} : {})}
      }
      return record.eventSeries ? adoptCalendarSeriesEdit(item, record, updated) : item
    })
    return { ...cache, collections, records }
  }, {returnSnapshot: false})
  if (returnState) return state()
}
async function commitCreatedItem(source, saved, collection, {returnState = true} = {}) {
  const {creationWarning, ...record} = await client.createdRecord(source, saved, collection)
  const createdRecordId = record.source === source ? await store.adoptCreatedRecord(record, saved?.verifiedCollection) : undefined
  if (!createdRecordId) throw new Error('The item was created, but its planner identity could not be resolved. Refresh before creating another item.')
  if (returnState) return {...state(), createdRecordId, ...(saved?.warning || creationWarning ? {creationWarning: saved?.warning || creationWarning} : {})}
}
function localEditCollection(owner, id, source) {
  const collection = owner.collectionSnapshot(id, source)
  return collection && !collection.readonly && !deniedSource(owner.statusSnapshot(), source, id) ? collection : undefined
}
function localNativeRequest(name, input) {
  if(davOperations.includes(name) && typeof input?.id==='string' && store && nativeEdits.ready(store) &&
    eligibleDavEdit(name,input,findRecord(input.id)))return true
  return input?.requireRemote===false && (name==='createTask' && input.requestId===undefined || name==='updateDescription' || name==='createNote')
}
function relatedEdits(owner,record,entries=nativeEdits.entries(owner)){
  return entries.filter(entry=>entry.recordId && (owner.resolveRecordId(entry.recordId)===record.id ||
    entry.dav && entry.dav.reviewed.remote.href===record.remote?.href))
}
async function enqueueDavEdit(operation,input){
  requireLiveConnection()
  const owner=store
  const id=await nativeEdits.enqueue(owner,entries=>{
    const record=owner.recordSnapshot(input.id)
    if(!record)throw Error('This item is no longer available. Review your change.')
    return prepareDavEdit({id:randomUUID(),operation,input,record,account:connection,
      collection:localEditCollection(owner,record.collectionId,record.source),previous:relatedEdits(owner,record,entries)})
  })
  return {...state(),queuedNativeEditId:id}
}
async function enqueueTask(input, change) {
  const owner = store
  requireLiveConnection()
  const collection = localEditCollection(owner, boundedString(input.collectionId,'Source collection',2048), 'tasks')
  if (!collection?.remote?.href) throw new Error('Choose an available Nextcloud task list.')
  const prepared = client.prepareTaskCreation(change, collection)
  const id = await nativeEdits.enqueue(owner, {id:randomUUID(),operation:'createTask',source:'tasks',collectionId:collection.id,destination:collection.remote.href,title:prepared.title.trim(),
    task:{description:prepared.description,start:change.start,due:change.due,completed:prepared.completed,tags:prepared.tags}})
  return {...state(),queuedNativeEditId:id}
}
async function enqueueDeckDescription(record, description, baseline) {
  const owner = store
  const collection = record && localEditCollection(owner, record.collectionId, 'deck')
  if (record?.kind!=='card' || record.readonly || !collection?.remote?.nativeId || String(record.remote?.boardId)!==String(collection.remote.nativeId) || baseline===undefined)
    throw new Error('Choose a writable Deck card with its original description.')
  const id = await nativeEdits.enqueue(owner, entries=>{
    const current=owner.recordSnapshot(record.id,'deck')
    const previous=relatedEdits(owner,record,entries).at(-1)
    if(!current || current.readonly || !localEditCollection(owner,current.collectionId,'deck') ||
      !deckDescriptionMatches(baseline,previous?.description??current.body))throw Error('The Deck description changed while you were editing. Your draft was kept.')
    return {id:randomUUID(),operation:'updateDescription',source:'deck',collectionId:record.collectionId,recordId:record.id,
      destination:String(record.remote.boardId),nativeId:String(record.remote.nativeId),title:record.title,description,baseDescription:baseline}
  })
  return {...state(),queuedNativeEditId:id}
}
async function sendNativeEdit(entry, owner, current, checkpoint) {
  const available = () => current() && store===owner && mode==='live' && Boolean(client && connection.connected)
  if (!available()) return {status:'waiting',code:'AUTH'}
  if (entry.operation==='createNote') {
    if (deniedSource(owner.statusSnapshot(),'notes',entry.collectionId)) return {status:'review',code:'PERMISSION'}
    if (process.platform==='win32' && !desktopWindows) return {status:'waiting',code:'UNAVAILABLE'}
    return sendNoteCapture(entry,{checkpoint,post:input=>client.createNote(input),
      adopt:async saved=>{
        const record=await client.createdRecord('notes',saved)
        if (record.creationWarning) return undefined
        return owner.adoptCreatedRecord(record)
      },
      confirmIdentity:id=>desktopWindows?.confirmItemIdentity(owner,'pending:'+entry.id,id),
      applyTags:async (recordId,nativeId,tags)=>{
        const record=owner.recordSnapshot(recordId,'notes')
        if (!available() || !record || String(record.remote?.nativeId)!==nativeId || deniedSource(owner.statusSnapshot(),'notes',record.collectionId))
          throw Object.assign(Error('The saved note is unavailable.'),{code:'PERMISSION'})
        await rememberNoteTags(record,await client.addNoteTags(tags,record))
      },
    })
  }
  const source = entry.source, collection = localEditCollection(owner, entry.collectionId, source)
  if(entry.dav){
    const record=owner.recordSnapshot(entry.recordId,source)
    const checkActive=()=>{
      if(!available())throw Object.assign(Error('The active account changed.'),{code:'AUTH'})
      if(!localEditCollection(owner,entry.collectionId,source))throw Object.assign(Error('Access to this source changed.'),{code:'PERMISSION'})
    }
    return sendDavEdit(entry,{client,collection,record,checkActive,checkpoint,
      adopt:async (updated,verified)=>{
        await owner.updateCache(cache=>{
          checkActive()
          const currentId=owner.resolveRecordId(entry.recordId)
          const live=cache.records.find(row=>row.id===currentId)
          if(!live||live.remote?.href!==updated.remote.href||live.remote.uid!==updated.remote.uid || live.readonly ||
             live.etag!==record.etag && live.etag!==updated.etag)throw Object.assign(Error('The item changed during upload.'),{code:'CONFLICT'})
          const records=cache.records.map(item=>item===live?{...updated,id:currentId}:item)
          const collections=cache.collections.map(item=>item.id===verified.id && item.remote?.href===verified.remote.href?verified:item)
          return {...cache,collections,records}
        },{returnSnapshot:false})
      },
      remove:async (reviewed,destination)=>{
        const latest=owner.recordSnapshot(entry.recordId,source)
        if(latest && (latest.etag!==reviewed.etag || latest.remote?.href!==reviewed.remote.href || latest.remote.uid!==reviewed.remote.uid))
          throw Object.assign(Error('The item changed during deletion.'),{code:'CONFLICT'})
        await owner.removeConfirmedDavRecord(reviewed,destination)
        if(source==='calendar')historySession.calendarHorizon=undefined
      },
    })
  }
  const destination = source==='tasks' ? collection?.remote?.href : String(collection?.remote?.nativeId || '')
  if (!collection || destination!==entry.destination) return {status:'review',code:'PERMISSION'}
  if (source==='tasks') {
    const saved = await client.createTask({...entry.task,title:entry.title,requestId:entry.id}, collection)
    const created = await client.createdRecord('tasks',saved,collection)
    const href = `${entry.destination.replace(/\/?$/, '/')}${entry.id}.ics`
    if (created?.collectionId!==entry.collectionId || created.remote?.href!==href || created.remote?.uid!==entry.id) return {status:'review',code:'UNCERTAIN_CREATE'}
    if (!available()) return {status:'waiting',code:'AUTH'}
    if (saved.warning || created.creationWarning) return {status:'waiting',code:'UNAVAILABLE'}
    await commitCreatedItem('tasks',{...saved,record:created},collection,{returnState:false})
    return {status:'confirmed'}
  }
  const record = owner.recordSnapshot(entry.recordId,'deck')
  if (record?.readonly || record?.collectionId!==entry.collectionId || String(record.remote?.nativeId)!==entry.nativeId || String(record.remote?.boardId)!==entry.destination) return {status:'review',code:'UNAVAILABLE'}
  const {record:fresh,verifiedCollection} = await client.refreshRecordForEdit(record,collection)
  if (fresh?.readonly || fresh?.collectionId!==entry.collectionId || String(fresh.remote?.nativeId)!==entry.nativeId || String(fresh.remote?.boardId)!==entry.destination) return {status:'review',code:'PERMISSION'}
  const currentBody = fresh.body ?? ''
  const recovery = recoverLocalEdit({base:{body:entry.baseDescription},desired:{body:entry.description},current:{body:currentBody}})
  if (!available()) return {status:'waiting',code:'AUTH'}
  if (recovery.decision==='review') return {status:'review',code:'CONFLICT',remoteDescription:currentBody.slice(0,16000)}
  const native = recovery.decision==='confirmed' ? fresh.remote.snapshot : await client.updateDescription({description:entry.description,baseDescription:entry.baseDescription,etag:fresh.etag},fresh)
  await commitSourceEdit(fresh,verifiedCollection?{...native,verifiedCollection}:native,{returnState:false})
  const stored = owner.recordSnapshot(record.id,'deck')
  if (!deckDescriptionMatches(entry.description,stored?.body) || !stored) return {status:'waiting',code:'UNAVAILABLE'}
  return {status:'confirmed'}
}
async function connectAccount(input, loginEntry) {
  inputObject(input)
  const serverUrl = safeUrl(input.serverUrl, true).href.replace(/\/+$/, '')
  const username = boundedString(input.username, 'Username', 512)
  const appPassword = boundedString(input.appPassword, 'App password', 4096)
  // Validate OS protection and the account before touching the active connection.
  encryptCredentials({ serverUrl, username, appPassword })
  const candidate = new NextcloudClient({ serverUrl, username, appPassword })
  const discovered = await candidate.discover()
  if (loginEntry) loginFlows.assertCurrent(loginEntry)
  const canonicalUsername = boundedString(discovered.username || candidate.username || username, 'Nextcloud user identity', 512)
  const scope = accountScope(serverUrl, canonicalUsername)
  const nextStore = await WorkspaceStore.open({ dataDir: dataDirectory, scope, initialState: freshLiveState() })
  if (loginEntry) loginFlows.beginCommit(loginEntry)
  await writeCredentials({ serverUrl, username, appPassword, accountUser: canonicalUsername }, scope)
  const connectedClient=nativeClient({serverUrl,username,appPassword,accountUser:canonicalUsername},nextStore)
  connectedClient.capabilities=candidate.capabilities;connectedClient.discovered=candidate.discovered
  await switchHistory(nextStore)
  store = nextStore; client = connectedClient; mode = 'live'; connection = { connected: true, serverUrl, username: canonicalUsername }; startupWarning = undefined; verifiedSources = new Set()
  desktopWindows?.activate(store)
  await nativeEdits.activate(store, true)
  await scheduler.load(store)
  await store.syncWith(client, {returnSnapshot: false})
  return refreshSources()
}
function requireWritableSource(source) {
  requireLiveConnection()
  if (mode === 'live' && !verifiedSources.has(source)) throw new Error('Refresh this Nextcloud source successfully before editing. Cached data is available for reading.')
}
function requireLiveConnection() {
  if (mode !== 'live' || !connection.connected || !client) throw new Error('Connect your Nextcloud account first. Your local planner and cached data are preserved.')
}
function currentRecord(id, source) {
  requireWritableSource(source)
  boundedString(id, 'Record id', 2048)
  const record = findRecord(id, source)
  if (!record) throw new Error('That record is no longer available. Refresh and try again.')
  if (record.readonly) throw new Error('This record is read-only in NextGlance.')
  return record
}
function currentEventRecord(id) {
  requireWritableSource('calendar')
  boundedString(id, 'Record id', 2048)
  const record=findRecord(id,'calendar')
  if(!record||record.kind!=='event')throw new Error('That event is no longer available. Refresh and try again.')
  return record
}
function findRecord(id, source) {
  return store.recordSnapshot(id, source)
}
function currentCollection(id, source = 'tasks') {
  requireWritableSource(source)
  boundedString(id, 'Source collection', 2048)
  const collection = store.collectionSnapshot(id, source)
  if (!collection) throw new Error('Choose an available Nextcloud source.')
  if (collection.readonly) throw new Error('This source is read-only.')
  return collection
}
function readableRecord(input, source) {
  inputObject(input); requireLiveConnection()
  const id = boundedString(input.id, 'Record id', 2048)
  const record = findRecord(id, source)
  if (!record) throw new Error('That record is no longer available. Refresh and try again.')
  return record
}
function editReviewContext(record) {
  const collection=currentCollection(record.collectionId,record.source)
  const owner=store,activeClient=client
  const checkActive=()=>{
    if (store!==owner || client!==activeClient || !connection.connected) throw new Error('The active account changed. Your draft was kept.')
  }
  return {client:activeClient,store:owner,record,collection,checkActive}
}
async function rememberAttachments(record, result, refreshCard = false) {
  const {attachments,card} = result
  const attachmentFileIds = [...new Set(attachments.flatMap(attachment => attachment.fileId ? [attachment.fileId] : []))]
  if (refreshCard || card) await commitSourceEdit(record, card || {}, {attachmentFileIds,returnState:false})
  else await store.updateRecordMetadata(record.id, {attachmentFileIds})
  return {attachments}
}
async function rememberNoteTags(record, result) {
  const before=store.recordSnapshot(record.id,'notes')
  if (!before || deniedSource(store.statusSnapshot(),'notes',before.collectionId)) throw Error('This note is unavailable.')
  if (isDeepStrictEqual(before.fileTags,result.tags)) return result
  await store.updateRecordMetadata(record.id, item => ({fileTags:result.tags,tagDetails:result.tags,tags:[...new Set([...(item.favorite===true?['Favorite']:[]),...result.tags.map(tag=>tag.title)])]}))
  notePreviews?.invalidate(client)
  desktopWindows?.noteTagsChanged()
  return result
}
const handlers = {
  ...createNativeActions({
    getAccount:()=>connection,
    validateFolder:category=>validateNoteFolder(category),
    getContext:(source,id)=>{
      requireWritableSource(source)
      if(id)return editReviewContext(currentRecord(id,source))
      const owner=store,active=client
      return {client,store,checkActive:()=>{
        if(owner!==store || active!==client)throw Error('The active account changed. Refresh Notes.')
        requireWritableSource('notes')
      }}
    },
    notesChanged:()=>{notePreviews?.invalidate(client);desktopWindows?.noteTagsChanged()},
    state:()=>state(),
  }),
  setCalendarHistoryDays,
  setPriorityUrgencyHours: async hours => {
    await savePriorityHours(store.directory,hours,atomicWriteJson)
    priorityUrgencyHours=hours
    sendWorkspaceUpdate()
  },
  ...createViewPreferenceHandlers({
    getClient: () => { requireLiveConnection(); return client },
    createClient: nativeClient => new ViewPreferencesClient(nativeClient),
  }),
  deleteEvent: createCalendarDeleteHandler({getContext: id => {
    const record = currentEventRecord(id)
    const context=editReviewContext(record)
    return {...context,checkActive:()=>{
      context.checkActive()
      if(deniedSource(store.statusSnapshot(),'calendar',record.collectionId))throw Error('Access to this Calendar changed. Refresh first.')
    }}
  },getAccount:()=>connection,invalidated:()=>{historySession.calendarHorizon=undefined},state:()=>state()}),
  deleteTask: createTaskDeleteHandler({
    getContext: id => {
      const record = currentRecord(id, 'tasks')
      const collection = currentCollection(record.collectionId, 'tasks')
      if (taskDeleteOperation(record, [collection]) !== 'deleteTask') throw new Error('Refresh this task before deleting it, or open it in Nextcloud.')
      return {client, store, record, collection}
    },
    getAccount: () => connection,
    isCurrent: context => context.client === client && context.store === store,
    state:()=>state(),
  }),
  ...createPageHandlers({
    getContext: input => ({ mode, connection, client, cache: {records:[store.recordSnapshot(input?.id,'collectives')].filter(Boolean),statuses:store.statusSnapshot()}, resolveRecordId: id => store.resolveRecordId(id) }),
    onAccessDenied: async (record, error) => {
      verifiedSources.delete('collectives')
      await store.updateCache(cache => removeDeniedPage(cache, {...record,id:store.resolveRecordId(record.id)}, error), {purgeBackup: true,returnSnapshot: false})
    },
  }),
  getState: async () => state(),
  retryNativeEdit: async input => {await nativeEdits.manage(store,inputObject(input).id,false);return state()},
  discardNativeEdit: async input => {await nativeEdits.manage(store,inputObject(input).id,true);return state()},
  retryConnection: async () => {
    if (!await restoreConnection()) {
      if (mode === 'live') connection = { ...connection, connected: false, reconnectRequired: true, restoreError: 'Saved sign-in information is unavailable. Sign in again to reconnect; your account workspace is preserved.' }
    }
    return state()
  },
  refresh: async () => refreshSources(),
  checkTimeline,
  refreshTimeline,
  readCalendarWindow,
  saveWorkspace: async (workspace, expectedRevision, expectedAccount) => {
    assertExpectedAccount(expectedAccount); startupWarning = undefined
    const saved = await store.saveWorkspace(workspace, expectedRevision)
    desktopWindows?.plannerSaved()
    return saved
  },
  connect: connectAccount,
  beginLogin: async (serverUrl, generation) => {
    safeUrl(serverUrl, true)
    encryptCredentials({})
    const flow = await beginLoginFlow(serverUrl)
    const loginUrl = safeUrl(flow.loginUrl)
    if (loginUrl.origin !== safeUrl(serverUrl, true).origin) throw new Error('Nextcloud returned a login address on a different server. Use an app password to connect instead.')
    const flowId = randomUUID()
    loginFlows.publish(flowId, flow, generation)
    await shell.openExternal(loginUrl.href)
    return { flowId, loginUrl: loginUrl.href }
  },
  pollLogin: async flowId => {
    boundedString(flowId, 'Sign-in request', 80)
    const entry = loginFlows.get(flowId)
    const result = await pollLoginFlow(entry.flow)
    loginFlows.assertCurrent(entry)
    if (result.pending) return { pending: true }
    try { return { pending: false, state: await connectAccount(result, entry) } }
    finally { loginFlows.finish(entry) }
  },
  disconnect: async () => {
    if (activeCredentialPath) await fs.unlink(activeCredentialPath).catch(error => { if (error.code !== 'ENOENT') throw error })
    await fs.unlink(credentialPath).catch(error => { if (error.code !== 'ENOENT') throw error })
    activeCredentialPath = undefined
    loginFlows.begin(); startupWarning = undefined
    return loadDisconnected()
  },
  createNote: async input => {
    inputObject(input)
    const local=localNativeRequest('createNote',input)
    if (local) requireLiveConnection()
    else requireWritableSource('notes')
    const title = boundedString(input.title, 'Note title', 500)
    const content = boundedString(input.content, 'Note content', 500000, true)
    const collection = input.collectionId ? localEditCollection(store,boundedString(input.collectionId,'Notes folder',2048),'notes') : undefined
    if (input.collectionId && !collection) throw Error('The selected Notes folder is unavailable.')
    const category = input.category===undefined ? collection?.remote?.category??'' : boundedString(input.category,'Note category',200,true)
    const collectionId=client.id('notes','category:'+category)
    if (deniedSource(store.statusSnapshot(),'notes',collectionId)) throw Error('This Notes folder is unavailable.')
    const tagIds=input.tagIds??[],newTags=input.newTags??[]
    validateNoteFolder(category)
    validateNoteTagSelection(tagIds,newTags)
    if (local) {
      const id=await nativeEdits.enqueue(store,{id:randomUUID(),operation:'createNote',source:'notes',title,collectionId,note:{category,content,tagIds,newTags}})
      return {...state(),queuedNativeEditId:id,createdRecordId:'pending:'+id}
    }
    const result=await commitCreatedItem('notes',await client.createNote({title,content,category}),collection)
    if (!tagIds.length && !newTags.length) return result
    const record=store.recordSnapshot(result.createdRecordId,'notes')
    try {await rememberNoteTags(record,await client.addNoteTags({tagIds,newTags},record))}
    catch {return {...result,pendingNoteTags:{tagIds,newTags},creationWarning:'Note created. Its file tags still need to be saved.'}}
    return {...state(),createdRecordId:result.createdRecordId}
  },
  updateNote: async input => {
    inputObject(input)
    const record = currentRecord(input.id, 'notes')
    const title = boundedString(input.title, 'Note title', 500)
    const content = boundedString(input.content, 'Note content', 500000, true)
    if (input.etag !== undefined) boundedString(input.etag, 'Note version', 1000)
    const category = input.category === undefined ? undefined : boundedString(input.category, 'Note category', 200, true)
    validateNoteFolder(category)
    let base
    if (input.base !== undefined) {
      inputObject(input.base)
      base = {title: boundedString(input.base.title, 'Original note title', 500, true), content: boundedString(input.base.content, 'Original note content', 500000, true)}
      if (input.base.category !== undefined) base.category = boundedString(input.base.category, 'Original note category', 200, true)
    }
    return commitSourceEdit(record, await client.updateNote({ id: record.id, title, content, category, etag: input.etag ?? record.etag, base }, record))
  },
  readNote: async input => {
    const record = readableRecord(input, 'notes')
    const note = await client.readNote(record)
    if (record.etag===note.etag && record.body!==note.content && !deniedSource(store.statusSnapshot(),'notes',record.collectionId)) {
      await store.updateCache(cache=>{
        const index=cache.records.findIndex(row=>row.id===record.id && row.source==='notes' && row.etag===note.etag)
        if (index<0 || deniedSource(cache.statuses,'notes',cache.records[index].collectionId)) return cache
        const records=[...cache.records];records[index]={...records[index],body:note.content}
        return {...cache,records}
      },{returnSnapshot:false})
    }
    return {id: record.id, title: note.title, content: note.content, category: note.category, etag: note.etag, readonly: Boolean(note.readonly)}
  },
  readNoteTags: async input => {
    const record = readableRecord(input, 'notes')
    return rememberNoteTags(record, await client.readNoteTags(record))
  },
  listNoteTags: async () => { requireWritableSource('notes'); return client.listNoteTags() },
  readNoteTagMembers: async input => {
    requireWritableSource('notes')
    const cache=store.value.cache
    const readable=cache.records.filter(r=>r.source==='notes'&&!deniedSource(cache.statuses,'notes',r.collectionId))
    const ids=await client.noteTagMemberFileIds(inputObject(input).tagId,readable)
    const current=store.value.cache
    return current.records.filter(r=>r.source==='notes' && ids.has(String(r.remote?.nativeId)) && !deniedSource(current.statuses,'notes',r.collectionId)).map(r=>r.id)
  },
  addNoteTags: async input => {
    const record=currentRecord(inputObject(input).id,'notes')
    return rememberNoteTags(record,await client.addNoteTags(input,record))
  },
  setNoteTags: async input => {
    inputObject(input)
    const record = currentRecord(input.id, 'notes')
    return rememberNoteTags(record, await client.setNoteTags(input, record))
  },
  listFiles: async input => {
    inputObject(input); requireLiveConnection()
    const path = input.path === undefined ? '/' : boundedString(input.path, 'Nextcloud folder', 4096)
    return client.listFiles({path})
  },
  readDeckAttachments: async input => {
    const record = readableRecord(input, 'deck')
    return rememberAttachments(record, await client.readDeckAttachments(record))
  },
  ...Object.fromEntries(['readDeckComments','createDeckComment','readDeckCommentAvatar'].map(name=>[name,createDeckCommentsHandler(()=>{
    requireLiveConnection()
    return {store,client}
  },name)])),
  attachDeckFile: async input => {
    inputObject(input)
    const record = currentRecord(input.id, 'deck')
    if (Boolean(input.path) === Boolean(input.noteId)) throw new Error('Choose one file or note to attach.')
    const note = input.noteId ? readableRecord({id: boundedString(input.noteId, 'Note id', 2048)}, 'notes') : undefined
    const filePath = input.path ? boundedString(input.path, 'Nextcloud file', 4096) : undefined
    return rememberAttachments(record, await client.attachDeckFile({path: filePath, note}, record), true)
  },
  removeDeckAttachment: async input => {
    inputObject(input)
    const record = currentRecord(input.id, 'deck')
    const attachmentId = boundedString(input.attachmentId, 'Attachment id', 100)
    const currentClient = client, currentStore = store
    const checkActive = () => {
      if (client !== currentClient || store !== currentStore || !connection.connected) throw Object.assign(new Error('The selected Nextcloud account changed.'), {code:'CANCELLED'})
      if (currentStore.statusSnapshot().some(status => status.source === 'deck' && (status.permissionDenied || status.revokedCollectionIds?.includes(record.collectionId)))) throw Object.assign(new Error('Access to this Deck card changed. Refresh before editing.'), {code:'PERMISSION'})
    }
    return rememberAttachments(record, await currentClient.removeDeckAttachment({attachmentId}, record, {includeCard:true,checkActive}))
  },
  uploadDeckAttachment: async input => {
    inputObject(input)
    const record = currentRecord(input.id, 'deck')
    // Renderer supplies no local path; only the user's native picker choice is read.
    const choice = await dialog.showOpenDialog(window, {title: 'Attach a file to this Deck card', properties: ['openFile']})
    if (choice.canceled || choice.filePaths.length !== 1) return {cancelled: true, ...(await client.readDeckAttachments(record))}
    const filePath = choice.filePaths[0], stat = await fs.stat(filePath)
    if (!stat.isFile() || stat.size > 20 * 1024 * 1024) throw new Error('Choose a file up to 20 MB to upload.')
    return rememberAttachments(record, await client.uploadDeckAttachment({name: path.basename(filePath), bytes: await fs.readFile(filePath)}, record), true)
  },
  readRelatedResources: async input => client.readRelatedResources(readableRecord(input)),
  migrateDeckNoteLinks: async (input = {}) => {
    inputObject(input); requireWritableSource('deck')
    const result = await migrateDeckNoteLinks({store, limit: input.limit ?? 1, attach: async (card, note) => {
      // A read-only card may already contain the native attachment. Confirm it
      // before cleaning up duplicate custom intent; never bypass permissions.
      const native = card.readonly ? await client.readDeckAttachments(card) : await client.attachDeckFile({note}, card)
      return rememberAttachments(card, native, !card.readonly)
    }})
    return {...result, state: state()}
  },
  updateDescription: async input => {
    inputObject(input)
    requireLiveConnection()
    const id = boundedString(input.id, 'Record id', 2048)
    const candidate = findRecord(id)
    if (!candidate || !['tasks', 'calendar', 'deck'].includes(candidate.source)) throw new Error('Choose an available task, card, or event to edit its description.')
    const description = boundedString(input.description, 'Description', 500000, true)
    if (input.baseDescription !== undefined && candidate.source !== 'deck') throw new Error('Only Deck card edits accept an original description.')
    const baseDescription = input.baseDescription === undefined ? undefined : boundedString(input.baseDescription, 'Original description', 500000, true)
    const local = localNativeRequest('updateDescription', input)
    const record = local ? candidate : currentRecord(id, candidate.source)
    if (input.etag !== undefined) {
      boundedString(input.etag, 'Item version', 1000)
      if (baseDescription === undefined && input.etag !== record.etag) throw new Error('This item changed while its description was being edited. Refresh and reopen it before saving.')
    }
    if (local) return enqueueDeckDescription(record,description,baseDescription)
    return commitSourceEdit(record, await client.updateDescription({description, etag: input.etag, baseDescription}, record))
  },
  createDeckLabel: async input => {
    inputObject(input)
    const collection = currentCollection(input.collectionId, 'deck')
    const label = await client.createDeckLabel(input, collection)
    await store.updateCache(cache => ({...cache, collections: cache.collections.map(item => item.id === collection.id ? {...item, labels: [...(item.labels || []).filter(value => value.id !== label.id), label]} : item)}), {returnSnapshot: false})
    return {label, state: state()}
  },
  updateRecordAppearance: async input => {
    inputObject(input)
    const id = boundedString(input.id, 'Record id', 2048)
    const item = findRecord(id)
    if (!item || !['tasks','calendar','deck'].includes(item.source)) throw new Error('Choose a task, event or Deck card.')
    const record = currentRecord(id, item.source)
    const collection = store.collectionSnapshot(record.collectionId)
    if ('highPriority' in input && (!collection || collection.readonly || deniedSource(store.statusSnapshot(),record.source,record.collectionId))) throw Error('This item is unavailable for editing.')
    return commitSourceEdit(record, await client.updateRecordAppearance(input, record, collection))
  },
  updateTaskStatus: async input => {
    inputObject(input)
    const record = currentRecord(input.id, 'tasks')
    return commitSourceEdit(record, await client.updateTaskStatus(input, record))
  },
  updateRecordDates: async input => {
    inputObject(input)
    requireLiveConnection()
    const id = boundedString(input.id, 'Record id', 2048)
    const candidate = findRecord(id)
    if (!candidate || !['tasks', 'calendar', 'deck'].includes(candidate.source)) throw new Error('Choose an available task, card, or event to change its dates.')
    const record = currentRecord(id, candidate.source)
    const change = {}
    for (const field of ['start', 'due', 'end']) if (input[field] !== undefined) change[field] = boundedString(input[field], 'Date', 80, true)
    if (input.allDay !== undefined) {
      if (typeof input.allDay !== 'boolean') throw new Error('Choose a valid event date mode.')
      change.allDay = input.allDay
    }
    if (input.etag !== undefined) {
      change.etag = boundedString(input.etag, 'Item version', 1000)
      if (input.etag !== record.etag) throw Object.assign(new Error('This item changed. Refresh and try the date change again.'), {code:'CONFLICT'})
    }
    return commitSourceEdit(record, await client.updateRecordDates(change, record))
  },
  refreshRecordForEdit: async input => {
    const record = readableRecord(input)
    if (!['tasks','deck'].includes(record.source)) throw new Error('Choose a task or Deck card to review.')
    await refreshEditRecord(editReviewContext(record))
    return state()
  },
  createTask: async input => {
    inputObject(input)
    assertExpectedAccount(input.expectedAccount)
    const options = taskCreationOptions(input)
    const title = boundedString(input.title, 'Task title', 500)
    const due = input.due === undefined || input.due === '' ? undefined : boundedString(input.due, 'Task due date', 80)
    const start = input.start === undefined || input.start === '' ? undefined : boundedString(input.start, 'Task start date', 80)
    const description = input.description === undefined ? '' : boundedString(input.description, 'Task description', 500000, true)
    if (due && !Number.isFinite(Date.parse(due))) throw new Error('Choose a valid task due date.')
    const change = {title,start,due,description,...options}
    if (localNativeRequest('createTask',input)) return enqueueTask(input,change)
    const collection = currentCollection(input.collectionId, 'tasks')
    return commitCreatedItem('tasks', await client.createTask(change, collection), collection)
  },
  createCard: async input => {
    inputObject(input)
    assertExpectedAccount(input.expectedAccount)
    if(input.highPriority!==undefined && typeof input.highPriority!=='boolean')throw Error('Choose a valid card priority.')
    const collection = currentCollection(input.collectionId, 'deck')
    const title = boundedString(input.title, 'Deck card title', 255)
    const stackId = boundedString(input.stackId, 'Deck stack', 2048)
    const description = input.description === undefined ? '' : boundedString(input.description, 'Card description', 500000, true)
    const start = input.start === undefined || input.start === '' ? undefined : boundedString(input.start, 'Card start date', 80)
    const due = input.due === undefined || input.due === '' ? undefined : boundedString(input.due, 'Card due date', 80)
    if (input.assignToMe !== undefined && typeof input.assignToMe !== 'boolean') throw new Error('Choose whether to assign this card to yourself.')
    return commitCreatedItem('deck', await client.createCard({title, stackId, description, start, due, assignToMe: input.assignToMe === true,...(input.highPriority?{highPriority:true}:{})}, collection), collection)
  },
  setTaskCompleted: async input => {
    inputObject(input)
    const record = currentRecord(input.id, 'tasks')
    if (typeof input.completed !== 'boolean') throw new Error('Task completion must be true or false.')
    return commitSourceEdit(record, await client.setTaskCompleted({ id: record.id, completed: input.completed }, record))
  },
  setTaskDue: async input => {
    inputObject(input)
    const record = currentRecord(input.id, 'tasks')
    const due = input.due === undefined || input.due === '' ? undefined : boundedString(input.due, 'Task due date', 80)
    if (due && !Number.isFinite(Date.parse(due))) throw new Error('Choose a valid task due date.')
    return commitSourceEdit(record, await client.setTaskDue({ id: record.id, due }, record))
  },
  createEvent: async input => {
    inputObject(input)
    const collection = currentCollection(input.collectionId, 'calendar')
    const details = normalizeEventDetails(input, {requireTitle: true})
    const start = boundedString(input.start, 'Event start', 80), end = boundedString(input.end, 'Event end', 80)
    if (!Number.isFinite(Date.parse(start)) || !Number.isFinite(Date.parse(end)) || Date.parse(end) <= Date.parse(start)) throw new Error('Choose an end after the event start.')
    if (input.allDay !== undefined && typeof input.allDay !== 'boolean') throw new Error('Choose a valid event date mode.')
    const attendees=input.attendees===undefined?{}:{attendees:normalizeEventAttendees(input.attendees)}
    return commitCreatedItem('calendar', await client.createEvent({
      ...details, ...attendees, collectionId: collection.id, start, end, allDay: input.allDay,
      ...(input.tags !== undefined ? {tags: input.tags} : {}),
    }, collection), collection)
  },
  createLinkedEvent: async input => {
    requireLiveConnection()
    return scheduler.create(input, {store, client, getCollection: id => currentCollection(id, 'calendar'), validateInterval: calendarInterval, state})
  },
  updateEvent: async input => {
    inputObject(input)
    const record = currentEventRecord(input.id)
    const collection=currentCollection(record.collectionId,'calendar')
    const details = normalizeEventDetails(input)
    const dates = input.start !== undefined || input.end !== undefined
    if(input.recurrenceScope!==undefined&&!['series','occurrence'].includes(input.recurrenceScope))throw Error('Choose a valid recurring event scope.')
    const start = dates ? boundedString(input.start, 'Event start', 80) : undefined, end = dates ? boundedString(input.end, 'Event end', 80) : undefined
    if (dates && (!Number.isFinite(Date.parse(start)) || !Number.isFinite(Date.parse(end)) || Date.parse(end) <= Date.parse(start))) throw new Error('Choose an end after the event start.')
    if (input.allDay !== undefined && typeof input.allDay !== 'boolean') throw new Error('Choose a valid event date mode.')
    const attendees=input.attendees===undefined?{}:{attendees:normalizeEventAttendees(input.attendees)}
    return commitSourceEdit(record, await client.updateEvent({ id: record.id, ...details,...attendees, ...(input.recurrenceScope!==undefined?{recurrenceScope:input.recurrenceScope}:{}), ...(dates ? {start, end} : {}), ...(input.allDay !== undefined ? {allDay: input.allDay} : {}), ...(input.etag !== undefined ? {etag: input.etag} : {}) }, record,collection))
  },
  respondToEvent: async input => {
    inputObject(input)
    const record=currentEventRecord(input.id),collection=currentCollection(record.collectionId,'calendar')
    const etag=boundedString(input.etag,'Event version',1000),participation=normalizeEventParticipation(input.participation)
    return commitSourceEdit(record,await client.respondToEvent({id:record.id,etag,participation},record,collection))
  },
  setCardCompleted: async input => {
    inputObject(input)
    const record = currentRecord(input.id, 'deck')
    if (typeof input.completed !== 'boolean') throw new Error('Card completion must be true or false.')
    return commitSourceEdit(record, await client.setCardCompleted({ id: record.id, completed: input.completed }, record))
  },
  moveCard: async input => {
    inputObject(input)
    const record = currentRecord(input.id, 'deck')
    const stackId = boundedString(input.stackId, 'Deck stack', 2048)
    const collection = currentCollection(record.collectionId, 'deck')
    if (!collection.stacks?.some(stack => String(stack.id) === stackId)) throw new Error('Choose an available stack in this board.')
    const saved = await client.moveCard({ id: record.id, stackId }, record, collection)
    return commitSourceEdit(record, saved)
  },
  setDeckDependency: async input => {
    inputObject(input)
    const from = currentRecord(input.fromId, 'deck')
    boundedString(input.toId, 'Prerequisite card id', 2048)
    const to = findRecord(input.toId, 'deck')
    if (!to) throw new Error('The prerequisite Deck card is no longer available. Refresh and try again.')
    if (from.id === to.id) throw new Error('Choose a different Deck card to link.')
    if (input.remove !== undefined && typeof input.remove !== 'boolean') throw new Error('Choose a valid card link action.')
    const context = editReviewContext(from)
    const confirmedDependency = await client.setDeckDependency({ fromId: from.id, toId: to.id, remove: input.remove === true }, from, to)
    await refreshEditRecord({...context,confirmedDependency,expectedDependency:{nativeId:to.remote.nativeId,remove:input.remove===true}})
    return state()
  },
  syncWorkspace: async expectedAccount => { assertExpectedAccount(expectedAccount); requireLiveConnection(); startupWarning = undefined; await store.syncWith(client, {returnSnapshot: false}); return state() },
  exportWorkspace: async () => {
    const result = await dialog.showSaveDialog(window, { title: 'Export planner metadata', defaultPath: `NextGlance-planner-${new Date().toISOString().slice(0, 10)}.json`, filters: [{ name: 'JSON planner metadata', extensions: ['json'] }] })
    if (result.canceled || !result.filePath) return { exported: false }
    await atomicWriteJson(result.filePath, store.snapshot().workspace, { backup: false })
    return { exported: true, path: result.filePath }
  },
  openExternal: async url => { await shell.openExternal(safeUrl(url).href) },
}

// Route ordinary changes through the same admission path for the main window
// and floating items. Unsupported changes keep their original online guards.
for(const name of davOperations){
  const direct=handlers[name]
  handlers[name]=input=>{
    inputObject(input)
    const record=findRecord(boundedString(input.id,'Record id',2048))
    if(record && nativeEdits.ready(store) && eligibleDavEdit(name,input,record))return enqueueDavEdit(name,input)
    if(record && relatedEdits(store,record).some(entry=>entry.dav))throw Error('Review pending changes to this item before editing online.')
    if(input.requireRemote===false && !(name==='updateDescription' && record?.source==='deck'))
      throw Error('This change needs a verified online edit. Review the current item.')
    return direct(input)
  }
}

function installBridge() {
  ipcMain.handle('nextspace:cancelLogin', async (event, flowId) => {
    if (!trustedSender(event, window?.webContents, entryUrl)) throw new Error('This page is not allowed to access the workspace.')
    boundedString(flowId, 'Sign-in request', 80)
    loginFlows.cancel(flowId)
    await operations.idle()
    return state()
  })
  for (const [name, handler] of Object.entries(handlers)) ipcMain.handle(`nextspace:${name}`, async (event, ...args) => {
    if (!trustedSender(event, window?.webContents, entryUrl)) throw new Error('This page is not allowed to access the workspace.')
    const generation = ['beginLogin', 'connect', 'disconnect'].includes(name) ? loginFlows.begin() : undefined
    // Capture the active profile before entering the operation lane. An edit
    // queued behind reconnect cannot be replayed against a different profile.
    const contextChange=['connect','disconnect','retryConnection','pollLogin','beginLogin'].includes(name)
    const requestOwner=contextChange || ['getState','refresh','openExternal'].includes(name) ? undefined : {store,client}
    const operation = operations.run(async () => {
      try {
        if (requestOwner && (store !== requestOwner.store || client !== requestOwner.client)) throw new Error('The active account changed. Your draft was kept.')
        return await (name === 'beginLogin' ? handler(args[0], generation) : handler(...args))
      }
      catch (error) {
        if (name === 'readDeckComments') {
          const {cardCommentReadFailure} = await import('@nextspace/core/card-comments.mjs')
          return {discussionReadError: cardCommentReadFailure(error)}
        }
        throw error
      }
    }, { parallel: localNativeRequest(name,args[0]) || ['refresh', 'checkTimeline', 'refreshTimeline', 'readCalendarWindow', 'setCalendarHistoryDays', 'syncWorkspace', 'getViewPreferences', 'saveViewPreferences', 'getState', 'saveWorkspace', 'listFiles', 'listNoteFolders', 'readDeckComments', 'readDeckCommentAvatar', 'readRelatedResources', 'retryNativeEdit', 'discardNativeEdit'].includes(name), contextChange })
    return operation
  })
}
async function restoreConnection() {
  const restored = await restoreSavedAccount({
    credentialPath, credentialDirectory, accountScope, sources: sourceNames,
    openStore: scope => WorkspaceStore.open({ dataDir: dataDirectory, scope, initialState: freshLiveState() }),
    createClient: nativeClient,
    canDecrypt: () => safeStorage.isEncryptionAvailable() && !(process.platform === 'linux' && safeStorage.getSelectedStorageBackend?.() === 'basic_text'),
    decrypt: encrypted => safeStorage.decryptString(encrypted),
  })
  if (restored.kind === 'none') return false
  await switchHistory(restored.store)
  store = restored.store; client = restored.client; connection = restored.connection; mode = 'live'
  desktopWindows?.activate(store)
  activeCredentialPath = restored.accountPath; verifiedSources = new Set(); startupWarning = undefined
  await scheduler.load(store)
  await nativeEdits.activate(store, Boolean(client && connection.connected))
  return true
}
async function createWindow() {
  const devUrl = !app.isPackaged ? process.env.NEXTSPACE_DEV_URL : undefined
  if (devUrl) {
    const checked = safeUrl(devUrl)
    if (!['localhost', '127.0.0.1', '[::1]'].includes(checked.hostname)) throw new Error('Development UI must run on localhost.')
    entryUrl = checked.href
  } else entryUrl = pathToFileURL(path.join(__dirname, '..', 'dist', 'index.html')).href
  window = new BrowserWindow({ width: 1480, height: 980, minWidth: 920, minHeight: 640, title: 'NextGlance', icon: path.join(__dirname, 'icon.ico'), backgroundColor: '#f8f7f4', show: false, autoHideMenuBar: true, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, allowRunningInsecureContent: false, backgroundThrottling: !testMode, devTools: !app.isPackaged } })
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  session.defaultSession.setPermissionCheckHandler(() => false)
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-attach-webview', event => event.preventDefault())
  window.webContents.on('will-navigate', (event, url) => {
    if (url.split('#')[0] !== entryUrl.split('#')[0]) event.preventDefault()
  })
  if (!testMode) window.once('ready-to-show', () => window.show())
  window.on('close', event => desktopWindows?.closeMain(event))
  window.on('query-session-end', () => desktopWindows?.sessionEnding())
  window.on('session-end', () => desktopWindows?.sessionEnding())
  window.on('closed', () => { window = null })
  window.webContents.on('will-prevent-unload', event => {
    const choice = dialog.showMessageBoxSync(window, {
      type: 'question', title: 'Edits are not saved yet',
      message: 'Keep NextGlance open to finish saving your edits?',
      detail: 'There are unsaved editor drafts, planner changes, or Nextcloud edits still saving or needing a retry. Closing now may lose them. Keep the app open to save, retry, or export your planner draft.',
      buttons: ['Keep open', 'Close without saving'], defaultId: 0, cancelId: 0, noLink: true,
    })
    // In Electron, preventing this event explicitly allows the unload that the
    // renderer blocked. The default preserves pending edits and keeps the app.
    if (choice === 1) event.preventDefault()
    else desktopWindows?.cancelQuit()
  })
  await window.loadURL(entryUrl)
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => { if (window && !testMode) { if (window.isMinimized()) window.restore(); window.show(); window.focus() } })
  app.whenReady().then(async () => {
    await require('./dav-edits.cjs').loadDavRules()
    const workspaceModule = await import('@nextspace/nextcloud-node/workspace.mjs')
    const connectorModule = await import('@nextspace/nextcloud-node/nextcloud.mjs')
    ;({validateNoteFolder,validateNoteTagSelection}=await import('@nextspace/nextcloud-client'))
    const plannerModule = await import('@nextspace/core/planner.mjs')
    ;({ ViewPreferencesClient } = await import('@nextspace/nextcloud-client/view-preferences.mjs'))
    ;({normalizeEventDetails, adoptCalendarSeriesEdit} = await import('@nextspace/core/event-details.mjs'))
    ;({normalizeEventAttendees,normalizeEventParticipation} = await import('@nextspace/core/event-scheduling.mjs'))
    ;({taskCreationOptions} = await import('@nextspace/core/card-tasks.mjs'))
    ;({taskDeleteOperation} = await import('@nextspace/core/native-operations.mjs'))
    ;({recoverLocalEdit,deckDescriptionMatches} = await import('@nextspace/core/record-edits.mjs'))
    ;({SourceHistorySession,readCalendarHistory,saveCalendarHistory,calendarHistoryCovers} = await import('./calendar-history.mjs'))
    ;({readPriorityHours,savePriorityHours} = await import('./priority-preferences.mjs'))
    ;({createResourceCache} = await import('./resource-cache.mjs'))
    ;({refreshNativeSources:refreshSourceSession,refreshTimelineSources:refreshTimelineSession} = await import('./source-refresh.mjs'))
    ;({normalizeTimelineScope} = await import('@nextspace/core/timeline-refresh.mjs'))
    ;({ WorkspaceStore, accountScope, atomicWriteJson } = workspaceModule)
    ;({ NextcloudClient, beginLogin: beginLoginFlow, pollLogin: pollLoginFlow, calendarInterval } = connectorModule)
    ;({ createPlannerWorkspace, createEmptyState } = plannerModule)
    dataDirectory = path.resolve(process.env.NEXTSPACE_DATA_DIR || app.getPath('userData'))
    await fs.mkdir(dataDirectory, { recursive: true, mode: 0o700 })
    credentialPath = path.join(dataDirectory, 'active-account.json')
    credentialDirectory = path.join(dataDirectory, 'credentials')
    await fs.mkdir(credentialDirectory, { recursive: true, mode: 0o700 })
    if (!await restoreConnection()) await loadDisconnected()
    installBridge()
    if (process.platform === 'win32') {
      const {installFloatingHost} = await import('./floating-host.mjs')
      const itemOperation=(action,input,guard)=>operations.run(async()=>{
        const id=guard()
        if (action==='readNote') {
          const note=await handlers.readNote({id})
          guard()
          return note
        }
        if (action==='readNoteTags') {
          const result=await handlers.readNoteTags({id})
          guard()
          return result.tags
        }
        const record=readPublication(store,nativeEdits).queued.records.find(row=>row.id===id)
        if(!record)throw Error('This item is no longer available.')
        if (action==='saveNote') {
          await handlers.updateNote({id,title:input.title,content:input.content,category:input.category,etag:input.etag,base:input.base})
          guard()
          const saved=findRecord(id,'notes')
          sendWorkspaceUpdate()
          return {id,title:saved.title,content:saved.body,category:saved.remote.category,etag:saved.etag,readonly:Boolean(saved.readonly)}
        } else if (action==='saveDescription') {
          const originalMatches=record.source==='deck'?deckDescriptionMatches(input.baseDescription,record.body):(record.body??'')===input.baseDescription
          if(record.readonly || !originalMatches || record.source!=='deck'&&(!input.etag||record.etag!==input.etag) ||
            record.source==='calendar' && record.eventAccess && !record.eventAccess.editDetails)
            throw Error('This description changed while you were editing. Your draft is kept.')
          if(record.source==='calendar')await handlers.updateEvent({id,description:input.description,etag:input.etag})
          else await handlers.updateDescription({id,description:input.description,etag:input.etag,...(record.source==='deck'?{baseDescription:input.baseDescription,requireRemote:false}:{})})
        } else if (action==='completeTask') {
          if (!input.etag || record?.etag!==input.etag) throw Error('This task changed. Review it before changing completion.')
          await handlers.setTaskCompleted({id,completed:input.completed})
        } else if (action==='saveChecklist') {
          const {toggleMarkdownTask}=await import('@nextspace/core/markdown.mjs')
          if (typeof input.body!=='string' || record?.body!==input.body) throw Error('The checklist changed. Review the current card.')
          const description=toggleMarkdownTask(record.body,input.offset)
          if (description!==record.body) await handlers.updateDescription({id,description,baseDescription:record.body,requireRemote:false})
        }
        sendWorkspaceUpdate()
      },{parallel:action==='saveChecklist'||action==='completeTask'||action==='saveDescription' &&
        (findRecord(input.id)?.source==='deck'||localNativeRequest('updateDescription',input))})
      const {saveFloatingCapture}=await import('./floating-capture.mjs')
      const captureOperation=(action,input,current)=>operations.run(async()=>{
        if(action==='captureTags'){
          const {availableTypes}=current()
          if(!availableTypes.includes('note'))throw Error('Notes are unavailable in this window.')
          const tags=await handlers.listNoteTags()
          current()
          return tags
        }
        if(action==='captureRetryTags'){
          const {freeFolder,collections}=current(),note=findRecord(input.id,'notes')
          if(!note || !freeFolder&&!collections.some(c=>c.id===note.collectionId && c.source==='notes' && !c.readonly))throw Error('This note is unavailable.')
          await handlers.addNoteTags({id:input.id,...input.selection})
          sendWorkspaceUpdate()
          return
        }
        if(action==='external'){current();return handlers.openExternal(input.url)}
        const result=await saveFloatingCapture(input.draft,{current,handlers,getState:state})
        sendWorkspaceUpdate()
        return result
      })
      const {createNoteWindowPreviews}=await import('./note-previews.mjs')
      const {hydrateWidgetNotes}=await import('@nextspace/nextcloud-client/widget-notes.mjs')
      notePreviews=createNoteWindowPreviews({getClient:()=>client,getStore:()=>store,hydrate:hydrateWidgetNotes,changed:sendWorkspaceUpdate})
      desktopWindows = installFloatingHost({app,BrowserWindow,Tray,Menu,screen,nativeTheme,ipcMain,dialog,getMain:()=>window,getEntryUrl:()=>entryUrl,getStore:()=>store,getState:state,writeJson:atomicWriteJson,itemOperation,captureOperation,hydrateNotes:notePreviews.prepare})
    }
    const opening = createWindow()
    desktopWindows?.activate(store)
    await opening
  }).catch(error => {
    if (testMode) console.error('NextGlance test startup failed:', error.stack || error.message)
    else dialog.showErrorBox('NextGlance could not start', error.code === 'ERR_FILE_NOT_FOUND' ? 'Build the app first with pnpm build, then run pnpm desktop.' : 'NextGlance could not open its local workspace. Check the data folder permissions and restore a valid workspace backup if necessary. Existing files were preserved.')
    app.quit()
  })
  app.on('activate', () => { if (!window && store) createWindow().catch(() => app.quit());else desktopWindows?.showMain() })
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
}
