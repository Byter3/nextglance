/** Online-only Nextcloud host. Domain rules and source protocols live in shared packages. */
import {NextcloudClient} from '@nextspace/nextcloud-client'
import {portableRuntime} from '@nextspace/nextcloud-client/runtime.mjs'
import {FolderWorkspaceClient, sharedFolderHash, PLANNER_FOLDER} from '@nextspace/nextcloud-client/planner-folder.mjs'
import {ViewPreferencesClient} from '@nextspace/nextcloud-client/view-preferences.mjs'
import {createEmptyState, createPlannerWorkspace, isClosed} from '@nextspace/core/planner.mjs'
import {validateWorkspace} from '@nextspace/core/planner-schema.mjs'
import {mergeWorkspaces, withDeviceViewPreferences} from '@nextspace/core/workspace-merge.mjs'
import {projectNativeIdentities,projectIndependentNativeCreate,promoteNativeIdentities,publicTaskIdentity} from '@nextspace/core/identity.mjs'
import {resolveDeckDependencyIds} from '@nextspace/core/deck-dependencies.mjs'
import {mergeSourceRefresh} from '@nextspace/core/source-refresh.mjs'
import {afterEventDeletion,eventEditOperation,eventDeleteOperation,eventRespondOperation,taskDeleteOperation} from '@nextspace/core/native-operations.mjs'
import {taskCreationOptions} from '@nextspace/core/card-tasks.mjs'
import {canReadCardComments} from '@nextspace/core/card-comments.mjs'
import {normalizeCalendarWindow} from '@nextspace/core/history.mjs'
import {mergeTimelineRefresh,normalizeTimelineScope,TIMELINE_SOURCES} from '@nextspace/core/timeline-refresh.mjs'
import {adoptCalendarSeriesEdit} from '@nextspace/core/event-details.mjs'
import {createSessionTransport, webProblem} from './session-transport.mjs'
import {calendarSnapshot,replaceCalendar,mergeCalendarWindow,coversWindow,sameWindow,inCalendarWindow} from './calendar-window.mjs'

const SOURCES = ['tasks','calendar','deck','notes','collectives']
const SUPPLEMENTAL_SOURCES = ['notes','collectives']
const discussionOperations = ['readDeckComments','createDeckComment','readDeckCommentAvatar']
export const WEB_NATIVE_OPERATIONS = Object.freeze(['createNote','updateNote','setNoteTags','deleteNote','listNoteFolders','createNoteFolder','createTask','setTaskCompleted','setTaskDue','updateTaskStatus','deleteTask','createCard','setCardCompleted','moveCard','archiveCard','setDeckDependency','updateDescription','updateRecordDates','updateRecordAppearance','createDeckLabel','createEvent','updateEvent','respondToEvent','deleteEvent','listFiles','readDeckAttachments',...discussionOperations,'attachDeckFile','removeDeckAttachment','uploadDeckAttachment'])
const key = record => record.identity ? JSON.stringify([record.identity.source,record.identity.key]) : record.id
const sameNativeRecord = (left,right) => left.identity && right.identity
  ? left.identity.source===right.identity.source && left.identity.key===right.identity.key
  : !left.identity && !right.identity && left.id===right.id
const copy = value => structuredClone(value)
function freezeDisplayData(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const field of Object.values(value)) freezeDisplayData(field)
  }
  return value
}
function publicRecord(value, writable) {
  const {remote,identity,...record}=value, receiptIdentity=publicTaskIdentity(value)
  return {...record,...(receiptIdentity?{identity:receiptIdentity}:{}),...(remote?.category !== undefined ? {remote:{category:remote.category}} : {}),...(writable ? {} : {readonly:true})}
}
// An edit to the exact, already projected native item can reuse its canonical
// identity, including previously verified aliases. Changed locators, new
// aliases and legacy graph fields still require full identity reconciliation.
function sameProjectedIdentity(before,after) {
  const known=before.identity,next=after.identity
  return Boolean(known?.key && before.id===after.id && before.kind===after.kind &&
    before.source===after.source && known.source===before.source && next?.source===known.source &&
    next.key===known.key && next.locator===known.locator &&
    (next.aliases||[]).every(value=>known.aliases?.includes(value)) &&
    !after.nativeDependents?.length && !after.nativeRelatedIds?.length &&
    (!after.nativeDependencies?.length || after.source==='deck'))
}
function serial() {
  const tails = new Map()
  return (action, key) => {
    const previous = tails.get(key) ?? Promise.resolve()
    const result = previous.then(action)
    const release = () => {
      if (tails.get(key) === tail) tails.delete(key)
    }
    const tail = result.then(release, release)
    tails.set(key, tail)
    return result
  }
}

export function createWebController(options) {
  const now = options.now || (() => new Date()), makeId = options.randomUUID || (() => crypto.randomUUID())
  let state = createEmptyState(), host = {phase:'opening'}, session, client, folder, viewPreferences, base, etag, initialized, refreshing, browserStartup, startupTimeline, timelineReading, disposed = false, epoch = 0, editSequence = 0
  let online = options.online ? options.online() : true, sourceStarted = false, lastPlannerRead=0, lastSourceRefresh=0, readGeneration=0
  let recentCalendar=calendarSnapshot(state),recentWindow,extraCalendar,requestedWindow,calendarReading,windowSequence=0,priorityPage=0
  const listeners = new Set(), hostListeners = new Set(), syncListeners = new Set(), edits = new Map(), itemWrites = serial(), metadataWrites = serial(), preferenceWrites = serial(),sourceReads=serial()
  let pendingMetadata=0
  function metadata(action) {
    pendingMetadata++
    return metadataWrites(action).finally(()=>{pendingMetadata--})
  }
  const displayRecords = new WeakMap(), verifiedIdentityWorkspaces = new WeakSet()
  const pendingRemovals = new Set()
  const operations = WEB_NATIVE_OPERATIONS.filter(name => name !== 'uploadDeckAttachment' || options.selectUpload)
  const hostEmit = () => { for (const listener of hostListeners) listener({...host}) }
  function setHost(phase,message) {
    const next = {phase,...(message ? {message} : {}),...(browserStartup && phase==='ready'?{plannerReady:Boolean(base)}:{}),...(session ? {userId:session.userId,loginUrl:session.loginUrl,sourceUrl:session.sourceUrl,appVersion:session.appVersion} : {})}
    const keys = Object.keys(next)
    if (keys.length === Object.keys(host).length && keys.every(key => next[key] === host[key])) return
    host = next; hostEmit()
  }
  function snapshot() {
    const canWrite=online && host.phase==='ready' && Boolean(base)
    const write = new Set(canWrite ? state.nativeWriteSources || [] : [])
    const collectionsById=new Map(state.collections.map(collection=>[collection.id,collection]))
    const records = state.records.map(value => {
      const writable=write.has(value.source)&&!collectionsById.get(value.collectionId)?.readonly
      if (!options.reuseDisplayRecords) return publicRecord(value,writable)
      const saved=displayRecords.get(value)
      if (saved?.writable===writable) return saved.record
      // The installed view edits drafts separately. Detached immutable display
      // rows can be shared across publications without exposing native objects.
      const record=freezeDisplayData(copy(publicRecord(value,writable)))
      displayRecords.set(value,{writable,record})
      return record
    })
    const collections = state.collections.map(({remote,...collection}) => ({...collection,...(collection.source==='notes' && typeof remote?.category==='string' ? {remote:{category:remote.category}} : {}),...(write.has(collection.source) ? {} : {readonly:true})}))
    const nativeOperations = canWrite ? operations :
      online && host.phase === 'ready' && records.some(record => canReadCardComments(state, record)) ? discussionOperations : []
    const summary={...state,records:[],collections,nativeOperations,nativeWriteSources:[...write]}
    return options.reuseDisplayRecords ? {...copy(summary),records} : copy({...summary,records})
  }
  function emitSync() {
    if(disposed)return
    for(const listener of syncListeners)listener(copy(state.deviceSync))
  }
  function emit() {
    if (disposed) return
    if (listeners.size) { const value = snapshot(); for (const listener of listeners) listener(value) }
    emitSync()
  }
  function expire(message) {
    epoch++; client = null; folder = null; viewPreferences = null; base = null; etag = null; edits.clear()
    state = {...createEmptyState(),nativeOperations:[],nativeWriteSources:[],connection:{connected:false,reconnectRequired:true},storage:{remotePath:PLANNER_FOLDER,syncStatus:'error',message,errorCode:'AUTH'}}
    recentCalendar=calendarSnapshot(state);recentWindow=extraCalendar=requestedWindow=undefined;windowSequence++
    setHost('expired',message); emit()
  }
  const transport = createSessionTransport({...options,online:()=>online,onExpired:expire})
  function active(captured = epoch) { if (disposed || captured !== epoch || host.phase === 'expired') throw webProblem('The Nextcloud session changed. Reload this page.', 'CANCELLED') }
  async function verify() {
    if (!online) throw webProblem('You are offline. Reconnect before saving.', 'OFFLINE')
    if (host.phase === 'expired') throw webProblem('Reload after signing in to Nextcloud.', 'AUTH')
    const captured = epoch;let value
    try{value=await transport.verify();active(captured)}catch(error){
      if(captured===epoch&&host.phase!=='expired'&&['NETWORK','TIMEOUT','OFFLINE'].includes(error.code)){setHost('offline',error.message);emit()}
      throw error
    }
    session = value
    if (!client) {
      client = (options.createClient || ((account, opts) => new NextcloudClient(account,opts)))({serverUrl:value.serverUrl,username:value.userId,accountUser:value.userId},{fetch:transport.fetch,authentication:'delegated',includeTheme:false,now,runtime:{...portableRuntime,randomUUID:makeId}})
      folder = (options.createFolder || (native => new FolderWorkspaceClient(native)))(client)
      viewPreferences = (options.createViewPreferences || (native => new ViewPreferencesClient(native)))(client)
    }
    state.connection = {connected:true,serverUrl:value.serverUrl,username:value.userId}
    if(host.phase==='offline'&&base){setHost('ready');emit()}
    return captured
  }
  function plannerError(error) {
    state.storage = {...state.storage,syncStatus:'error',message:error.message,errorCode:error.code || 'NETWORK',errorStage:'planner-sync'}
  }
  async function loadPlanner(authorized) {
    const captured = authorized ?? await verify(), remote = await folder.readWorkspace(); active(captured)
    // A successful missing-file response alone may initialize an empty planner.
    const workspace = remote.workspace ? validateWorkspace(remote.workspace) : createPlannerWorkspace()
    let visible=workspace
    if(base&&sharedFolderHash(state.workspace)!==sharedFolderHash(base)){
      if(!remote.workspace)throw webProblem('The remote planner is missing while this page has unsaved metadata. Reload and review before continuing.', 'CONFLICT')
      const merged=mergeWorkspaces(base,state.workspace,workspace)
      if(merged.conflicts.length)throw webProblem('Planner metadata conflicts with another session. Review before retrying.', 'CONFLICT')
      visible=merged.workspace
    }
    base = copy(workspace); etag = remote.etag
    lastPlannerRead=now().getTime()
    state.workspace = withDeviceViewPreferences(visible,state.workspace); state.revision++
    state.storage = {remotePath:PLANNER_FOLDER,syncStatus:'synced',lastSyncedAt:now().toISOString()}
  }
  function initialize(authorized) {
    if (!initialized) initialized = (async () => {
      try {
        await loadPlanner(authorized); active()
        if(state.records.length){reconcileIdentities();reconcileCalendarIdentities()}
        state.mode = 'live'; if(online)setHost('ready'); emit()
      } catch (error) {
        if(host.phase!=='expired'&&!disposed){
          plannerError(error)
          // An authenticated shell can keep native reads available; the
          // unverified organization never becomes writable after a read error.
          if(!browserStartup||!session||!online)setHost(online?'error':'offline',error.message)
          emit()
        }
        throw error
      }
    })().catch(error => { initialized = null; throw error })
    return initialized
  }
  async function savePlanner(desired, expectedRevision) {
    await initialize(); const captured = await verify(); active(captured)
    if (expectedRevision !== undefined && expectedRevision !== state.revision) throw webProblem('Planner data changed. Review the latest view and retry.', 'CONFLICT')
    let next = validateWorkspace(promoteNativeIdentities(validateWorkspace(desired),state.records,makeId).workspace), reference = copy(base)
    if (sharedFolderHash(next) === sharedFolderHash(base)) { state.workspace = copy(next); state.revision++; emit(); return snapshot() }
    state.storage = {...state.storage,syncStatus:'syncing'}; emit()
    try {
      for (let attempt=0; attempt<3; attempt++) {
        try {
          const saved = await folder.writeWorkspace(next,etag); active(captured)
          base = copy(saved.workspace || next); etag = saved.etag
          state.workspace = withDeviceViewPreferences(base,next); state.revision++
          state.storage = {remotePath:PLANNER_FOLDER,syncStatus:'synced',lastSyncedAt:now().toISOString()}; emit(); return snapshot()
        } catch (error) {
          active(captured)
          if (error.code !== 'CONFLICT') throw error
          const remote = await folder.readWorkspace(); active(captured)
          if (!remote.workspace) throw webProblem('The remote planner was removed while editing. Reload before saving.', 'CONFLICT')
          const merged = mergeWorkspaces(reference,next,validateWorkspace(remote.workspace))
          if (merged.conflicts.length) throw webProblem('Planner changes conflict with another session. Reload and review before saving.', 'CONFLICT')
          next = merged.workspace; reference = copy(remote.workspace); etag = remote.etag
        }
      }
      throw webProblem('Planner data kept changing. Retry after the other session finishes saving.', 'CONFLICT')
    } catch (error) { active(captured); plannerError(error); emit(); throw error }
  }
  function remember(record,deleted=false) {
    editSequence++; edits.set(key(record),{sequence:editSequence,record,deleted})
    const records=[],counts=new Map()
    for(const item of state.records)if(!sameNativeRecord(item,record)){
      records.push(item);counts.set(item.source,(counts.get(item.source)||0)+1)
    }
    if(!deleted){records.push(record);counts.set(record.source,(counts.get(record.source)||0)+1)}
    state.records=records
    state.statuses=state.statuses.map(status=>({...status,count:counts.get(status.source)||0}))
    if(!deleted&&record.source==='notes'&&!state.collections.some(collection=>collection.id===record.collectionId))state.collections.push({id:record.collectionId,source:'notes',title:record.collectionTitle||'Uncategorized (default)',readonly:Boolean(record.readonly),remote:{category:record.remote?.category||''}})
    if(record.source==='calendar'){
      // Acknowledged local results remain visible even outside the currently queried period.
      recentCalendar.records=recentCalendar.records.filter(value=>!sameNativeRecord(value,record))
      if(!deleted)recentCalendar.records.push(record)
      if(extraCalendar)extraCalendar.snapshot.records=extraCalendar.snapshot.records.filter(value=>!sameNativeRecord(value,record))
    }
  }
  function currentProjection(record,creating=false) {
    const status=state.statuses.find(value=>value.source===record.source)
    if(status?.permissionDenied||status?.revokedCollectionIds?.includes(record.collectionId))throw webProblem('Access to this source changed. Refresh before continuing.', 'PERMISSION')
    const current=state.records.find(value=>sameNativeRecord(value,record))
    if(!current&&!creating)throw webProblem('This item is no longer available. Refresh its source.', 'UNAVAILABLE')
    return current
  }
  function reconcileIdentities() {
    active();const resolved=projectNativeIdentities(state.workspace,state.records,makeId)
    state.records=resolved.records
    const aliases=[...resolved.remap].filter(([id,target])=>id!==target&&/^native-[a-f0-9]{64}$/.test(id))
    if(aliases.length)state.recordIdAliases={...state.recordIdAliases,...Object.fromEntries(aliases)}
    const workspace=validateWorkspace(resolved.workspace)
    const hash=sharedFolderHash(workspace)
    if(hash!==sharedFolderHash(state.workspace))state.revision++
    if(base&&hash===sharedFolderHash(base))verifiedIdentityWorkspaces.add(workspace)
    state.workspace=workspace
  }
  function reconcileCalendarIdentities() {
    const current = new Map(state.records.filter(record=>record.source==='calendar').map(record=>[key(record),record]))
    const adopt = record=>current.get(key(record))||record
    recentCalendar.records=recentCalendar.records.map(adopt)
    if(extraCalendar)extraCalendar.snapshot.records=extraCalendar.snapshot.records.map(adopt)
  }
  async function identify() {
    // Compute identities inside the same queue as remote organization writes.
    // A preceding save must not erase an identity discovered while it was pending.
    await metadata(async()=>{
      try {
        for(;;){
          reconcileIdentities()
          if(sharedFolderHash(state.workspace)===sharedFolderHash(base))break
          await savePlanner(state.workspace)
          // Other acknowledged native creates may have arrived during I/O.
          // Persist those identities before returning their new record IDs.
        }
      }catch(error){if(host.phase!=='expired')plannerError(error);else throw error}
    })
  }
  function updateWritableSources(selected) {
    const existing=(state.nativeWriteSources||[]).filter(source=>!selected.includes(source))
    state.nativeWriteSources = [...existing,...selected.filter(source=>!state.statuses.some(status=>status.source===source&&status.permissionDenied)&&(state.collections.some(collection=>collection.source===source&&!collection.readonly)||source==='notes'&&state.statuses.some(status=>status.source==='notes'&&status.state==='connected')))]
  }
  function overlayAcknowledged(result, selected, startedSequence, outside = () => false) {
    const changed=new Set(),confirmed=[]
    let seriesUpdated=false
    for(const [nativeKey,change] of edits)if(selected.includes(change.record.source)&&(change.sequence>startedSequence||outside(change.record))){
      // An in-flight query can return previously unseen instances of a deleted
      // series. Apply the same resource-level confirmation to those rows too.
      if(change.seriesDeletion){
        if(change.sequence>startedSequence){
          // A fresh read may still use the adapter's provisional ID until
          // planner identity reconciliation. Keep newer revisions untouched.
          const rows=result.records.map(row=>row.source==='calendar'&&row.id!==change.record.id&&sameNativeRecord(row,change.record)?{...row,id:change.record.id}:row)
          result.records=afterEventDeletion(rows,change.record,change.seriesDeletion)
          seriesUpdated=true
        }
        continue
      }
      changed.add(nativeKey)
      const denied=result.statuses.some(status=>status.source===change.record.source&&(status.permissionDenied||status.revokedCollectionIds?.includes(change.record.collectionId)))
      if(!change.deleted&&!denied)confirmed.push(change.record)
    }
    if(changed.size)result.records=result.records.filter(value=>!changed.has(key(value))).concat(confirmed)
    if(changed.size||seriesUpdated){
      const counts=new Map()
      for(const row of result.records)counts.set(row.source,(counts.get(row.source)||0)+1)
      result.statuses=result.statuses.map(status=>selected.includes(status.source)?{...status,count:counts.get(status.source)||0}:status)
    }
    return result
  }
  async function readSourceGroup({captured,selected,primaryWindow,startup=false,startSupplemental,calendarReady}) {
    const native=client,startedSequence=editSequence,scan=readGeneration,sources=selected||SOURCES
    const published=new Set()
    const current=()=>!disposed&&captured===epoch&&scan===readGeneration&&online
    async function accept(result, arrived) {
      const merged=mergeSourceRefresh(state,result,arrived)
      Object.assign(state,overlayAcknowledged(merged,arrived,startedSequence,record=>record.source==='calendar'&&!inCalendarWindow(record,primaryWindow)))
      updateWritableSources(arrived)
      if(arrived.includes('calendar')){
        recentWindow=result.statuses.some(status=>status.source==='calendar'&&status.state==='connected'&&!status.permissionDenied)?primaryWindow:undefined
        recentCalendar=calendarSnapshot(state)
      }
      // A source read can project identities without waiting for planner
      // hydration or writing anything to the planner folder.
      if(startup)reconcileIdentities()
      else await identify()
      if(!current())return
      if(arrived.includes('calendar'))recentCalendar=calendarSnapshot(state)
      emit()
    }
    try {
      const result=await native.readAll({...(selected?{sources:selected}:{}),...(primaryWindow?{calendarWindow:primaryWindow}:{}),isActive:current,onCollections:part=>{
        if(!current())return
        startSupplemental?.()
        const ids=new Set(part.collections.map(value=>value.id))
        state.collections=[...state.collections.filter(value=>!ids.has(value.id)),...part.collections]
        state.nativeWriteSources=[...new Set([...(state.nativeWriteSources||[]),...part.collections.filter(value=>!value.readonly).map(value=>value.source)])]
        if(!startup)emit()
      },...(startup?{onSource:part=>{
        if(!current())return
        startSupplemental?.()
        const arrived=part.statuses.map(status=>status.source).filter(source=>sources.includes(source))
        if(arrived.length)void accept(part,arrived).then(()=>{
          for(const source of arrived)published.add(source)
          if(arrived.includes('calendar'))calendarReady?.()
        }).catch(()=>{})
      }}:{})})
      active(captured)
      if(!current())return
      const remaining=sources.filter(source=>!published.has(source))
      if(remaining.length)await accept(result,remaining)
      if(!current())return
      for(const [nativeKey,change] of edits)if(change.sequence<=startedSequence&&sources.includes(change.record.source)&&(change.record.source!=='calendar'||inCalendarWindow(change.record,recentWindow)))edits.delete(nativeKey)
    }catch(error){
      active(captured)
      if(!current())return
      state.statuses=state.statuses.map(status=>sources.includes(status.source)?{...status,state:'error',message:error.message,errorCode:error.code||'NETWORK'}:status)
      if(error.code==='AUTH')transport.expire(error.message)
      else if(error.code==='NETWORK'||error.code==='OFFLINE')setHost('offline',error.message)
      emit()
    }
  }
  function startRefresh(authorized) {
    if(refreshing)return refreshing
    sourceStarted=true
    windowSequence++;recentWindow=undefined;extraCalendar=undefined
    Object.assign(state,replaceCalendar(state,recentCalendar))
    refreshing=(async()=>{
      const captured=authorized??await verify(),primaryWindow={from:now().getTime()-14*86400000,to:now().getTime()+90*86400000}
      setHost('ready');state.deviceSync={settings:{caldavMinutes:0,deckMinutes:0,wifiOnly:false},restoring:false,background:{supported:false,scheduled:false},activity:{sources:SOURCES,stage:'source-read',startedAt:now().toISOString(),lastProgressAt:now().toISOString(),completed:0}}
      emitSync()
      try{
        if(authorized===undefined)await sourceReads(()=>readSourceGroup({captured,primaryWindow}))
        else{
          let supplemental
          const startSupplemental=()=>supplemental||=(readSourceGroup({captured,selected:SUPPLEMENTAL_SOURCES,startup:true}))
          let calendarReady
          const calendarGate=new Promise(resolve=>{calendarReady=resolve})
          // Historical navigation waits only for the primary Calendar result.
          // Other source families continue on their original requests.
          void sourceReads(()=>calendarGate)
          const primary=readSourceGroup({captured,selected:TIMELINE_SOURCES,primaryWindow,startup:true,startSupplemental,calendarReady}).finally(()=>{
            calendarReady()
            if(startupTimeline===primary)startupTimeline=null
          })
          startupTimeline=primary
          await Promise.all([primary,primary.then(startSupplemental)])
        }
        active(captured);lastSourceRefresh=now().getTime()
      }finally{if(captured===epoch&&state.deviceSync){delete state.deviceSync.activity;emitSync()}}
      return snapshot()
    })().finally(()=>{refreshing=null;if(requestedWindow&&online&&host.phase==='ready')void readCalendarWindow(requestedWindow).catch(()=>{})})
    return refreshing
  }
  async function refresh(){await initialize();return startRefresh()}
  async function getStartupState(){
    if(!browserStartup)browserStartup=(async()=>{
      try{
        const captured=await verify();active(captured)
        state.mode='live';state.storage={remotePath:PLANNER_FOLDER,syncStatus:'syncing'}
        setHost('ready')
        void initialize(captured).catch(()=>{})
        void startRefresh(captured).catch(()=>{})
      }catch(error){
        if(host.phase!=='expired'&&!disposed)setHost(online?'error':'offline',error.message)
        throw error
      }
    })().catch(error=>{browserStartup=null;throw error})
    await browserStartup;return snapshot()
  }
  const prepareRead=()=>browserStartup||initialize()
  const overlayEdits=(result,startedSequence)=>overlayAcknowledged(result,['calendar'],startedSequence)
  async function readCalendarWindow(input) {
    const window=normalizeCalendarWindow(input)
    if(!window)throw webProblem('Choose a calendar period of at most 120 days.', 'VALIDATION')
    await prepareRead();active()
    if(!sameWindow(window,requestedWindow)){requestedWindow=window;windowSequence++}
    if(coversWindow(recentWindow,window)){
      if(extraCalendar){extraCalendar=undefined;Object.assign(state,replaceCalendar(state,recentCalendar));emit()}
      return snapshot()
    }
    if(extraCalendar?.complete&&coversWindow(extraCalendar.window,window))return snapshot()
    if(calendarReading)return calendarReading
    calendarReading=(async()=>{
      for(;;){
        const target=requestedWindow,sequence=windowSequence
        if(!target||!online||host.phase==='expired'||disposed)break
        await sourceReads(async()=>{
          if(sequence!==windowSequence||coversWindow(recentWindow,target)||extraCalendar?.complete&&coversWindow(extraCalendar.window,target))return
          const captured=await verify(),native=client,startedSequence=editSequence,scan=readGeneration
          if(extraCalendar&&!sameWindow(extraCalendar.window,target)){extraCalendar=undefined;Object.assign(state,replaceCalendar(state,recentCalendar));emit()}
          try{
            const result=await native.readAll({sources:['calendar'],calendarWindow:target,isActive:()=>!disposed&&captured===epoch&&scan===readGeneration&&sequence===windowSequence&&online})
            active(captured)
            if(scan!==readGeneration||sequence!==windowSequence||!online)return
            const merged=mergeCalendarWindow(recentCalendar,extraCalendar,result,target)
            recentCalendar=overlayEdits(merged.recent,startedSequence);extraCalendar=merged.additional;extraCalendar.snapshot=overlayEdits(extraCalendar.snapshot,startedSequence);if(merged.invalidateRecent)recentWindow=undefined
            Object.assign(state,replaceCalendar(state,overlayEdits(merged.snapshot,startedSequence)))
            const writable=state.collections.some(collection=>collection.source==='calendar'&&!collection.readonly)&&!state.statuses.some(status=>status.source==='calendar'&&status.permissionDenied)
            state.nativeWriteSources=[...(state.nativeWriteSources||[]).filter(source=>source!=='calendar'),...(writable?['calendar']:[])]
            reconcileIdentities();active(captured)
            reconcileCalendarIdentities()
          }catch(error){
            active(captured)
            if(scan!==readGeneration||sequence!==windowSequence||error.code==='CANCELLED')return
            state.statuses=state.statuses.map(status=>status.source==='calendar'?{...status,state:'error',message:error.message,errorCode:error.code||'NETWORK'}:status)
            if(error.code==='AUTH')transport.expire(error.message)
            else if(['NETWORK','OFFLINE'].includes(error.code))setHost('offline',error.message)
          }finally{if(captured===epoch)emit()}
        })
        if(sequence===windowSequence)break
      }
      return snapshot()
    })().finally(()=>{calendarReading=null})
    return calendarReading
  }
  function missingPriorityBookings(workIds) {
    const known = new Set(state.records.map(record=>record.id))
    const work = new Set(state.records.filter(record=>workIds.has(record.id)&&
      ['task','card'].includes(record.kind)&&!isClosed(record)).map(record=>record.id))
    const missing = new Set()
    for (const edge of state.workspace.relations) {
      if (edge.type!=='scheduled_during') continue
      if (work.has(edge.fromId)&&!known.has(edge.toId)) missing.add(edge.toId)
      if (work.has(edge.toId)&&!known.has(edge.fromId)) missing.add(edge.fromId)
    }
    return state.workspace.identities.filter(identity=>identity.source==='calendar'&&missing.has(identity.id))
  }
  async function readPriorityBookings(input) {
    if (!Array.isArray(input)||input.length>48||!input.every(id=>typeof id==='string')) throw webProblem('Choose work from the visible priorities page.','VALIDATION')
    const page=++priorityPage
    if (!input.length) return
    const workIds = new Set(input)
    return sourceReads(async()=>{
      if (page!==priorityPage) return
      await initialize()
      if (page!==priorityPage) return
      const identities=missingPriorityBookings(workIds)
      if (!identities.length) return
      const captured=await verify(),scan=readGeneration,startedSequence=editSequence
      const current=()=>page===priorityPage&&captured===epoch&&scan===readGeneration&&online&&!disposed
      const calendar=state.statuses.find(status=>status.source==='calendar')
      if (!current()||!calendar||calendar.state!=='connected'||calendar.permissionDenied) return
      const denied=new Set(calendar.revokedCollectionIds||[])
      const collections=state.collections.filter(collection=>collection.source==='calendar'&&!denied.has(collection.id))
      const records=await client.readLinkedCalendarRecords(identities,collections,current)
      active(captured)
      if (!current()) return
      // Recheck the relation and locator after I/O: a planner update can remove
      // or replace the link while a request or a native edit is outstanding.
      const missing=new Map(missingPriorityBookings(workIds).map(identity=>[identity.key,identity]))
      const found=[]
      for (const record of records) {
        const identity=missing.get(record.identity.key)
        if (identity?.locator===record.identity.locator && !(edits.get(key(record))?.sequence>startedSequence)) {
          found.push({...record,id:identity.id})
        }
      }
      if (found.length) {
        state.records=[...state.records,...found]
        recentCalendar.records=[...recentCalendar.records,...found]
        emit()
      }
    }).catch(error=>{if(page===priorityPage)throw error})
  }
  function checkedTimelineScope(input) {
    const scope=normalizeTimelineScope(input)
    if(!scope)throw webProblem('Choose a valid Timeline scope.','VALIDATION')
    return scope
  }
  async function checkTimeline(input) {
    const scope=checkedTimelineScope(input)
    await prepareRead()
    const captured=await verify(),native=client,scan=readGeneration
    const current=()=>captured===epoch&&scan===readGeneration&&online&&!disposed
    const revision=await native.checkTimeline(scope,{isActive:current})
    return current()?revision:null
  }
  async function refreshTimeline(input) {
    const scope=checkedTimelineScope(input),scopeKey=JSON.stringify(scope)
    await prepareRead();active()
    if(timelineReading?.scopeKey===scopeKey)return timelineReading.promise
    const request={scopeKey}
    timelineReading=request
    request.promise=(async()=>{
      // Explicit Timeline refresh can replace any of the three primary
      // families, so fence it behind their already running startup result.
      if(startupTimeline)await startupTimeline
      return sourceReads(async()=>{
        if(timelineReading!==request)return snapshot()
        const captured=await verify(),native=client,startedSequence=editSequence,scan=readGeneration
        const current=()=>captured===epoch&&scan===readGeneration&&online&&!disposed&&timelineReading===request
        const result=await native.readTimeline(scope,{isActive:current})
        active(captured)
        if(!current())throw webProblem('The requested Timeline changed.','CANCELLED')
        const sources=result.statuses.map(status=>status.source)
        const merged=mergeTimelineRefresh(state,result,scope)
        Object.assign(state,overlayAcknowledged(merged,sources,startedSequence))
        updateWritableSources(sources)
        reconcileIdentities()
        if(sources.includes('calendar')){
          // Preserve the recent cache and its established range, while keeping
          // only the current additional range in browser session memory.
          const beforeKeys=new Set(recentCalendar.records.map(key)),calendar=calendarSnapshot(state)
          recentCalendar={...calendar,records:calendar.records.filter(value=>beforeKeys.has(key(value))||inCalendarWindow(value,recentWindow)||edits.has(key(value)))}
          if(!coversWindow(recentWindow,scope)){
            const window=extraCalendar?.window&&coversWindow(extraCalendar.window,scope)?extraCalendar.window:{from:scope.from,to:scope.to}
            const complete=Boolean(extraCalendar?.complete&&sameWindow(extraCalendar.window,window)&&result.statuses.some(status=>status.source==='calendar'&&status.state==='connected'&&!status.permissionDenied))
            extraCalendar={window,snapshot:{...calendar,records:calendar.records.filter(value=>inCalendarWindow(value,window))},complete}
            const retained=new Set([...recentCalendar.records,...extraCalendar.snapshot.records].map(key))
            state.records=state.records.filter(value=>value.source!=='calendar'||retained.has(key(value)))
          }else if(extraCalendar)extraCalendar={...extraCalendar,snapshot:{...calendar,records:calendar.records.filter(value=>inCalendarWindow(value,extraCalendar.window))}}
          if(result.statuses.some(status=>status.source==='calendar'&&(status.permissionDenied||status.revokedCollectionIds?.length)))recentWindow=undefined
        }
        emit()
        if(result.statuses.some(status=>status.state!=='connected'||status.metadataStale||status.permissionDenied))throw webProblem('Some Timeline sources could not refresh. Check your access or retry.','UNAVAILABLE')
        return snapshot()
      })
    })().finally(()=>{if(timelineReading===request)timelineReading=null})
    return request.promise
  }
  function recordFor(id,source,write=true) {
    const value = state.records.find(record=>record.id===id)
    if(!value||source&&value.source!==source)throw webProblem('This item is not loaded. Refresh its source.', 'UNAVAILABLE')
    if(write&&(value.readonly||!state.nativeWriteSources?.includes(value.source)))throw webProblem('This source is read only or has not been verified.', 'PERMISSION')
    return value
  }
  function collectionFor(id,source,write=true) {
    const value = state.collections.find(collection=>collection.id===id&&(!source||collection.source===source))
    if(!value||write&&(value.readonly||!state.nativeWriteSources?.includes(value.source)))throw webProblem('Choose an available writable destination.', 'PERMISSION')
    return value
  }
  function nativeDenied(error) {
    const denied=error?.nativePermissionDenied
    if(error?.code!=='PERMISSION'||!denied||!SOURCES.includes(denied.source)||typeof denied.collectionId!=='string')return
    const target=state.collections.find(value=>value.id===denied.collectionId&&value.source===denied.source)
    if(!target)return
    readGeneration++
    const calendarAffected=target.source==='calendar'||target.source==='tasks'&&target.remote?.href&&state.collections.some(collection=>collection.source==='calendar'&&collection.remote?.href===target.remote.href)
    if(calendarAffected){windowSequence++;recentWindow=undefined;extraCalendar=undefined;Object.assign(state,replaceCalendar(state,recentCalendar))}
    const affected=new Set(),collectionIds=new Set()
    state.collections=state.collections.map(collection=>{
      const same=collection.id===target.id&&collection.source===target.source
      const sameDav=['tasks','calendar'].includes(target.source)&&['tasks','calendar'].includes(collection.source)&&target.remote?.href&&target.remote.href===collection.remote?.href
      if(!same&&!sameDav)return collection
      affected.add(collection.source);collectionIds.add(collection.id);return {...collection,readonly:true}
    })
    state.records=state.records.map(record=>collectionIds.has(record.collectionId)?{...record,readonly:true}:record)
    state.nativeWriteSources=(state.nativeWriteSources||[]).filter(source=>!affected.has(source)||state.collections.some(collection=>collection.source===source&&!collection.readonly))
    state.statuses=state.statuses.map(status=>affected.has(status.source)?{...status,state:'error',errorCode:'PERMISSION',errorStage:'source-read',message:'A Nextcloud destination became read-only. Refresh to check its permissions; other writable destinations remain available.'}:status)
    if(calendarAffected)recentCalendar=calendarSnapshot(state)
    emit()
  }
  async function invoke(action) { await initialize(); const captured = await verify(), native = client;try{const result = await action(native,()=>active(captured)); active(captured); return result}catch(error){if(captured===epoch&&host.phase!=='expired')nativeDenied(error);throw error} }
  function preferencesOperation(action) {
    const issued = epoch
    return preferenceWrites(async()=>{
      active(issued); await initialize()
      const captured = await verify(); active(issued)
      // Only the session and shared conditional protocol own these values.
      // No browser persistence/outbox or source/organization error state.
      const result = await action(viewPreferences); active(captured)
      return copy(result)
    })
  }
  function mutation(id,action) { return itemWrites(()=>invoke(action),id) }
  function requireReviewedAccount(input) {
    const {serverUrl,username}=state.connection
    if(!serverUrl||!username||input?.expectedAccount?.serverUrl!==serverUrl||input.expectedAccount.username!==username)
      throw webProblem('The Nextcloud account changed. Review the action again.', 'CONFLICT')
  }
  function removal(id,action) {
    if(pendingRemovals.has(id))return Promise.reject(webProblem('This change is already being checked.', 'CONFLICT'))
    pendingRemovals.add(id)
    return mutation(id,action).finally(()=>pendingRemovals.delete(id))
  }
  function removeReviewedItem(input,source) {
    return removal(input?.id,async(native,check)=>{
      requireReviewedAccount(input)
      const record=recordFor(input.id,source),collection=collectionFor(record.collectionId,source)
      const archive=source==='deck'
      const revision=record.etag===input.etag && Boolean(record.etag || archive&&record.updatedAt)
      if(!revision || (archive ? record.kind!=='card'||!record.stackId||record.stackId!==input.stackId||
        input.updatedAt!==record.updatedAt : record.kind!=='note'))
        throw webProblem('Refresh and review the current item before continuing.', 'CONFLICT')
      const result=archive ? await native.archiveCard(input,record,collection) : await native.deleteNote(input,record)
      check()
      if((archive?result?.archived:result?.deleted)!==true)throw webProblem('Nextcloud did not confirm the change. Refresh before retrying.')
      const current=currentProjection(record,true)
      if(current && (current.etag!==record.etag||current.updatedAt!==record.updatedAt||current.stackId!==record.stackId))
        throw webProblem('This item changed during the request. Refresh to see the current version.', 'CONFLICT')
      remember(record,true)
      emit()
      return snapshot()
    })
  }
  function rememberSeriesDeletion(record,result) {
    const apply=rows=>afterEventDeletion(rows,record,result)
    const next=apply(state.records),recent=apply(recentCalendar.records),extra=extraCalendar&&apply(extraCalendar.snapshot.records)
    const sequence=++editSequence
    // Supersede earlier local edits to siblings, including those outside the
    // current window. Otherwise a later refresh could replay a deleted row.
    for(const [nativeKey,change] of edits)if(change.record.source==='calendar'&&!change.deleted){
      const [updated]=apply([change.record])
      if(updated!==change.record)edits.set(nativeKey,{sequence,record:updated||change.record,deleted:!updated})
    }
    // Consecutive exclusions on the same resource advance ETags in order.
    edits.delete(key(record))
    edits.set(key(record),{sequence,record,deleted:true,seriesDeletion:result})
    state.records=next
    const count=next.filter(row=>row.source==='calendar').length
    state.statuses=state.statuses.map(status=>status.source==='calendar'?{...status,count}:status)
    recentCalendar.records=recent
    recentWindow=undefined
    if(extraCalendar){extraCalendar.snapshot.records=extra;extraCalendar.complete=false}
    priorityPage++
    windowSequence++
  }
  function deleteEvent(input) {
    return removal(input?.id,async(native,check)=>{
      if(input?.expectedAccount!==undefined)requireReviewedAccount(input)
      const {record,collection}=eventFor(input?.id,'deleteEvent')
      if(record.eventSeries ? !['occurrence','series'].includes(input.recurrenceScope)||!record.etag||record.etag!==input.etag :
          input.recurrenceScope!==undefined||input.etag!==undefined&&input.etag!==record.etag)
        throw webProblem('Review the current event and deletion scope before deleting.', 'CONFLICT')
      const result=await native.deleteEvent(input,record,collection)
      check()
      if(result?.deleted!==true||(result.occurrence===true)!==(input.recurrenceScope==='occurrence'))
        throw webProblem('Nextcloud did not confirm deletion. Refresh before retrying.')
      if(record.eventSeries)rememberSeriesDeletion(record,result)
      else remember(record,true)
      emit()
      return snapshot()
    })
  }
  function checkNotesAccess(write) {
    const status=state.statuses.find(row=>row.source==='notes')
    if(!status||status.state!=='connected'||status.permissionDenied||write&&!state.nativeWriteSources?.includes('notes'))
      throw webProblem('Notes have not been verified.', 'PERMISSION')
  }
  function createNoteFolder(input) {
    return mutation('create:notes',async(native,check)=>{
      requireReviewedAccount(input)
      checkNotesAccess(true)
      const folder=await native.createNoteFolder({category:input.category})
      check()
      checkNotesAccess(true)
      if(!folder?.id||folder.source!=='notes'||!folder.remote?.category||folder.remote.category!==input.category)
        throw webProblem('Nextcloud did not confirm this folder. Refresh before retrying.')
      state.collections=[...state.collections.filter(row=>row.source!=='notes'||row.id!==folder.id),folder]
      emit()
      return snapshot()
    })
  }
  function listNoteFolders({category=''}={}) {
    return invoke(async(native,check)=>{
      checkNotesAccess(false)
      const folders=await native.listNoteFolders({category})
      check()
      checkNotesAccess(false)
      return folders.map(({id,title,source,readonly,remote})=>({id,title,source,readonly:Boolean(readonly),remote:{category:remote.category}}))
    })
  }
  function recordProjectionCollection(record,collection) {
    // Board discovery publishes access before the stacks request finishes.
    // Let the adapter verify the card against its last known stack. Never
    // offer this temporary list as a destination for creation or moves.
    if(record.source!=='deck'||collection.stacks!==undefined||!record.stackId||
        record.remote?.boardId==null||String(collection.remote?.nativeId)!==String(record.remote.boardId)||
        String(record.remote.stackId)!==record.stackId)return collection
    return {...collection,stacks:[{id:record.stackId,title:record.status}]}
  }
  async function commit(record,saved,native) {
    const collection=collectionFor(record.collectionId,record.source,false)
    const current = await native.savedRecord(record,recordProjectionCollection(record,collection),saved); active()
    const previous=currentProjection(record)
    if(saved?.verifiedCollection?.id===collection.id&&saved.verifiedCollection.source===collection.source&&saved.verifiedCollection.remote?.href===collection.remote?.href)state.collections=state.collections.map(value=>value.id===collection.id?saved.verifiedCollection:value)
    if (current.eventSeries) {
      const siblings = new Map()
      const sequence = ++editSequence
      const owner=key(record)
      for (const candidate of state.records) {
        if (candidate.source!=='calendar'||key(candidate)===owner) continue
        const sibling = adoptCalendarSeriesEdit(candidate,record,current)
        if (sibling === candidate) continue
        siblings.set(key(sibling),sibling)
        edits.set(key(sibling),{sequence,record:sibling,deleted:false})
      }
      const patch = candidate => candidate.source==='calendar' && siblings.get(key(candidate)) || candidate
      state.records = state.records.map(patch)
      recentCalendar.records = recentCalendar.records.map(patch)
      if (extraCalendar) extraCalendar.snapshot.records = extraCalendar.snapshot.records.map(patch)
    }
    // Keep unrelated display rows stable on one-item saves. If a refresh or a
    // planner write raced this edit, recheck the complete graph as usual.
    const known=previous===record&&sameProjectedIdentity(record,current)&&
      !pendingMetadata&&verifiedIdentityWorkspaces.has(state.workspace)&&state.storage.syncStatus==='synced'
    if(known) {
      remember(resolveDeckDependencyIds({...current,identity:record.identity},state.records,state.workspace))
    }else{
      remember(current)
      await identify()
    }
    emit(); return snapshot()
  }
  function eventFor(id,method) {
    const record=recordFor(id,'calendar',false),collection=collectionFor(record.collectionId,'calendar')
    const eligible=method==='updateEvent'?eventEditOperation:method==='deleteEvent'?eventDeleteOperation:eventRespondOperation
    if(!eligible(record,state.collections))throw webProblem('This calendar action is not permitted for this event.', 'PERMISSION')
    return {record,collection}
  }
  function edit(method,source) { return input=>mutation(input?.id,async native=>{const selected=['updateEvent','respondToEvent'].includes(method)?eventFor(input?.id,method):null,record=selected?.record||recordFor(input?.id,source),collection=selected?.collection||collectionFor(record.collectionId,record.source);return commit(record,await native[method](input,record,collection),native)}) }
  function rememberNoteTags(record, result) {
    const current=currentProjection(record)
    remember({...current,fileTags:result.tags,tagDetails:result.tags,tags:[...(current.favorite===true?['Favorite']:[]),...result.tags.map(tag=>tag.title)]})
    emit()
    return copy(result)
  }
  async function create(source,method,input) {
    return mutation(`create:${source}`,async (native,check)=>{
      const collection = input.collectionId ? collectionFor(input.collectionId,source) : source==='notes' ? undefined : collectionFor(undefined,source)
      if(source==='notes'&&!state.nativeWriteSources?.includes('notes'))throw webProblem('Notes have not been verified.', 'PERMISSION')
      // Shared task validation preserves the retry identity/completion intent;
      // the portable protocol owns conditional creation and native reuse.
      const change=source==='tasks'?{
        title:input.title,collectionId:input.collectionId,
        ...(input.start!==undefined?{start:input.start}:{}),...(input.due!==undefined?{due:input.due}:{}),
        ...(input.description!==undefined?{description:input.description}:{}),...taskCreationOptions(input),
      }:source==='notes'&&collection?{...input,category:input.category??collection.remote?.category??''}:input
      const saved = await native[method](change,collection); active()
      const record = await native.createdRecord(source,saved,collection); active()
      currentProjection(record,true)
      const independent=!pendingMetadata&&state.storage.syncStatus==='synced'&&verifiedIdentityWorkspaces.has(state.workspace)
        ? projectIndependentNativeCreate(state.workspace,state.records,record) : null
      remember(independent||record)
      if(!independent)await identify()
      emit()
      const adopted=independent||state.records.find(value=>sameNativeRecord(value,record))
      if(source==='notes' && (input.tagIds?.length || input.newTags?.length)) {
        const selection={tagIds:input.tagIds??[],newTags:input.newTags??[]}
        try {
          check()
          const tags=await native.addNoteTags(selection,currentProjection(record))
          check()
          rememberNoteTags(record,tags)
        } catch(error) {
          check()
          currentProjection(record)
          return {...snapshot(),createdRecordId:adopted?.id,creationWarning:'The note was created. Some file tags still need to be applied.',pendingNoteTags:selection}
        }
      }
      const warning=saved.warning||record.creationWarning||(state.storage.syncStatus==='error'?'Created in Nextcloud, but its planner identity could not be synchronized. Retry planner sync; do not create the item again.':undefined)
      return {...snapshot(),createdRecordId:adopted?.id,...(warning?{creationWarning:warning}:{})}
    })
  }
  async function discussion(input,method) {
    const captured = method === 'readDeckCommentAvatar' && client ? epoch : await verify()
    const card = recordFor(input?.id, 'deck', false)
    if (card.kind !== 'card') throw webProblem('Choose a loaded Deck card.', 'UNAVAILABLE')
    const checkActive = () => {
      active(captured)
      if (!online) throw webProblem('Reconnect to Nextcloud to read comments.', 'OFFLINE')
      const current = currentProjection(card)
      if (!canReadCardComments(state, current)) throw webProblem('Access to these Deck comments changed.', 'PERMISSION')
      if (current.collectionId !== card.collectionId || String(current.remote?.nativeId) !== String(card.remote?.nativeId)) {
        throw webProblem('The selected Deck card changed. Reopen its comments.', 'CANCELLED')
      }
    }
    checkActive()
    const request = method === 'createDeckComment' ? {message:input.message} :
      method === 'readDeckCommentAvatar' ? {actorId:input.actorId} : {offset:input.offset}
    const result = await client[method](card, {...request, checkActive})
    checkActive()
    return result
  }
  async function attachments(input,method) {
    return mutation(input?.id,async (native,checkActive)=>{
      const record=recordFor(input?.id,'deck',method!=='readDeckAttachments');let result
      if(method==='attachDeckFile'){
        if(Boolean(input.path)===Boolean(input.noteId))throw webProblem('Choose one file or note.', 'VALIDATION')
        result=await native.attachDeckFile({path:input.path,note:input.noteId?recordFor(input.noteId,'notes',false):undefined},record)
      }else if(method==='uploadDeckAttachment'){
        if(!options.selectUpload)throw webProblem('File upload is unavailable.', 'UNAVAILABLE')
        const picked=await options.selectUpload();active()
        if(!picked)return {...await native.readDeckAttachments(record),cancelled:true}
        result=await native.uploadDeckAttachment(picked,record)
      }else if(method==='removeDeckAttachment'){
        result=await native.removeDeckAttachment(input,record,{includeCard:true,checkActive})
      }else result=await native.readDeckAttachments(record)
      active()
      const nativeCard = method==='readDeckAttachments' ? undefined : method==='removeDeckAttachment' ? result.card : {}
      const saved=nativeCard&&await native.savedRecord(record,collectionFor(record.collectionId,'deck',false),nativeCard)
      active();const latest=currentProjection(record),current=saved&&latest===record?saved:latest
      const {attachments} = result
      remember({...current,attachmentFileIds:[...new Set(attachments.map(item=>item.fileId).filter(Boolean).map(String))]});emit();return {attachments}
    })
  }
  const unavailable = async()=>{throw webProblem('This app uses your existing Nextcloud session. Sign in or out through Nextcloud.', 'UNAVAILABLE')}
  const api = {
    subscribe(listener){listeners.add(listener);return()=>listeners.delete(listener)},
    subscribeHost(listener){hostListeners.add(listener);return()=>hostListeners.delete(listener)},
    subscribeSync(listener){syncListeners.add(listener);return()=>syncListeners.delete(listener)},
    getHostState:()=>({...host}),
    getStartupState,
    async getState(){await initialize();if(!sourceStarted){sourceStarted=true;void refresh().catch(()=>{})}return snapshot()},
    refresh,
    readCalendarWindow,readPriorityBookings,
    refreshRecordForEdit:input=>mutation(input?.id,async(native,checkSession)=>{
      const record=recordFor(input?.id)
      if (!['task','card'].includes(record.kind)) throw webProblem('Choose a task or Deck card to review.','VALIDATION')
      const collection=collectionFor(record.collectionId,record.source)
      const scan=readGeneration
      const checkActive=()=>{
        checkSession()
        if (!online||scan!==readGeneration) throw webProblem('This review is no longer current.','CANCELLED')
      }
      const projection=recordProjectionCollection(record,collection)
      const fresh=await native.refreshRecordForEdit(record,projection,{checkActive})
      checkActive()
      currentProjection(record)
      if (!sameNativeRecord(record,fresh.record)||fresh.verifiedCollection.id!==collection.id) throw webProblem('The item moved. Refresh its source before editing.','CONFLICT')
      if(projection===collection)state.collections=state.collections.map(row=>row.id===collection.id?fresh.verifiedCollection:row)
      remember(resolveDeckDependencyIds(fresh.record,state.records,state.workspace))
      emit()
      return snapshot()
    }),
    checkTimeline,
    refreshTimeline,
    async resumeSync(reason){
      if(browserStartup&&reason==='open'){await browserStartup;return snapshot()}
      await initialize()
      if(!online||host.phase==='expired')return snapshot()
      const elapsed=now().getTime(),interval=reason==='resume'?30000:60000
      if(elapsed-lastPlannerRead>=interval)await api.syncWorkspace()
      if(refreshing||elapsed-lastSourceRefresh>=interval)return refresh()
      return snapshot()
    },
    async retryConnection(){if(host.phase==='expired')return unavailable();await initialize();await verify();setHost('ready');return refresh()},
    async setOnline(value){online=Boolean(value);if(!online&&host.phase!=='expired'){readGeneration++;state.nativeWriteSources=[];setHost('offline','You are offline. Reconnect to edit.');emit()}else if(online&&host.phase!=='expired'){try{await initialize();await verify();setHost('ready');await refresh()}catch(error){if(host.phase!=='expired')setHost('offline',error.message)}}},
    dispose(){disposed=true;epoch++;windowSequence++;transport.dispose();listeners.clear();hostListeners.clear();syncListeners.clear();state=createEmptyState();recentCalendar=calendarSnapshot(state);recentWindow=extraCalendar=requestedWindow=undefined;client=null;folder=null;viewPreferences=null;base=null;edits.clear()},
    beginLogin:unavailable,pollLogin:unavailable,cancelLogin:unavailable,connect:unavailable,disconnect:unavailable,
    saveWorkspace:(workspace,expectedRevision)=>metadata(async()=>{const result=await savePlanner(workspace,expectedRevision);return {workspace:result.workspace,revision:result.revision,storage:result.storage}}),
    syncWorkspace:()=>metadata(async()=>{await initialize();await loadPlanner();reconcileIdentities();if(sharedFolderHash(state.workspace)!==sharedFolderHash(base))await savePlanner(state.workspace);emit();return snapshot()}),
    getViewPreferences:()=>preferencesOperation(store=>store.read()),
    saveViewPreferences:input=>{const draft=copy(input);return preferencesOperation(store=>store.save(draft))},
    async exportWorkspace(){await initialize();if(!options.exportPlanner)return {exported:false};await options.exportPlanner(copy(state.workspace));return {exported:true}},
    async openExternal(value){const url=new URL(value);if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw webProblem('Choose a web link.', 'SECURITY');await options.openExternal?.(url.href)},
    createNote:input=>create('notes','createNote',input),createTask:input=>create('tasks','createTask',input),createCard:input=>create('deck','createCard',input),createEvent:input=>create('calendar','createEvent',input),
    createNoteFolder,listNoteFolders,deleteNote:input=>removeReviewedItem(input,'notes'),archiveCard:input=>removeReviewedItem(input,'deck'),
    updateNote:edit('updateNote','notes'),updateDescription:edit('updateDescription'),updateRecordDates:edit('updateRecordDates'),updateRecordAppearance:edit('updateRecordAppearance'),updateTaskStatus:edit('updateTaskStatus','tasks'),setTaskCompleted:edit('setTaskCompleted','tasks'),setTaskDue:edit('setTaskDue','tasks'),setCardCompleted:edit('setCardCompleted','deck'),moveCard:edit('moveCard','deck'),updateEvent:edit('updateEvent','calendar'),respondToEvent:edit('respondToEvent','calendar'),
    readNote:input=>invoke(async (native,check)=>{const record=recordFor(input?.id,'notes',false),note=await native.readNote(record);check();const current=currentProjection(record);return {...note,id:current.id,readonly:Boolean(note.readonly||current.readonly)}}),
    listNoteTags:()=>invoke(async (native,check)=>{
      const available=()=>state.statuses.some(status=>status.source==='notes'&&status.state==='connected'&&!status.permissionDenied)
      if(!available())throw webProblem('Notes access has not been verified.', 'PERMISSION')
      const rows=await native.listNoteTags();check()
      if(!available())throw webProblem('Access to Notes changed.', 'PERMISSION')
      return rows
    }),
    readNoteTagMembers:input=>invoke(async (native,check)=>{
      const rows=state.records.filter(record=>record.source==='notes')
      const fileIds=await native.noteTagMemberFileIds(input?.tagId,rows)
      check()
      return state.records.filter(record=>record.source==='notes'&&fileIds.has(String(record.remote?.nativeId))).map(record=>record.id)
    }),
    readPage:input=>invoke(native=>native.readPage(recordFor(input?.id,'collectives',false))),readPageAsset:input=>invoke(native=>native.readPageAsset(recordFor(input?.id,'collectives',false),input.path)),
    listFiles:input=>invoke(native=>native.listFiles(input||{})),readRelatedResources:input=>invoke(native=>native.readRelatedResources(recordFor(input?.id,undefined,false))),
    readDeckComments:input=>discussion(input,'readDeckComments'),createDeckComment:input=>discussion(input,'createDeckComment'),readDeckCommentAvatar:input=>discussion(input,'readDeckCommentAvatar'),
    readDeckAttachments:input=>attachments(input,'readDeckAttachments'),attachDeckFile:input=>attachments(input,'attachDeckFile'),removeDeckAttachment:input=>attachments(input,'removeDeckAttachment'),uploadDeckAttachment:input=>attachments(input,'uploadDeckAttachment'),
    createDeckLabel:input=>mutation(`labels:${input?.collectionId}`,async native=>{const collection=collectionFor(input?.collectionId,'deck'),result=await native.createDeckLabel(input,collection);active();const label=result.label||result;state.collections=state.collections.map(value=>value.id===collection.id?{...value,labels:[...(value.labels||[]).filter(item=>item.id!==label.id),label]}:value);emit();return {label,state:snapshot()}}),
    setDeckDependency:input=>mutation(input?.fromId,async native=>{const from=recordFor(input?.fromId,'deck'),to=recordFor(input?.toId,'deck',false);return commit(from,await native.setDeckDependency(input,from,to),native)}),
    deleteEvent,
    deleteTask:input=>mutation(input?.id,async native=>{
      const {serverUrl,username}=state.connection
      if(!serverUrl||!username||input?.expectedAccount?.serverUrl!==serverUrl||input.expectedAccount.username!==username)throw webProblem('The Nextcloud account changed. Review the task before deleting.', 'CONFLICT')
      const record=recordFor(input.id,'tasks'),collection=collectionFor(record.collectionId,'tasks')
      if(!taskDeleteOperation(record,[collection])||input.etag!==record.etag)throw webProblem('Review the latest task in a writable list before deleting.', 'CONFLICT')
      const result=await native.deleteTask(input,record,collection)
      active()
      if(result?.deleted!==true)throw webProblem('Nextcloud did not confirm deletion. Refresh before retrying.')
      remember(record,true);emit();return snapshot()
    }),
  }
  for(const method of ['readNoteTags','setNoteTags','addNoteTags'])api[method]=input=>mutation(input?.id,async (native,check)=>{
    const record=recordFor(input?.id,'notes',method!=='readNoteTags')
    const result=method==='readNoteTags'?await native.readNoteTags(record):await native[method](input,record)
    check()
    return rememberNoteTags(record,result)
  })
  return api
}
