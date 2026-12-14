import {hydrateWidgetNotes} from '@nextspace/nextcloud-client/widget-notes.mjs'
import {noteExcerpt} from '@nextspace/core/notes-view.mjs'
import {applyReadDenials,readDenialsForStatuses} from './read-denials.mjs'
import {createSourceArchiveWriter} from './segmented-source-archive.mjs'
import {createEmptyState} from '@nextspace/core/planner.mjs'
import {NextcloudClient, normalizeServerUrl, validateNoteFolder} from '@nextspace/nextcloud-client'
import {sha256} from '@nextspace/nextcloud-client/runtime.mjs'
import {syncDiagnostic, plannerFailureMessage} from '@nextspace/nextcloud-client/sync-diagnostics.mjs'
import {createSsoFetch, transportCapabilities} from './transport.mjs'
import {createMetadataStore} from './metadata.mjs'
import {SOURCES, METADATA_DEBOUNCE_MS, checkedAccount, checkedSourceCache, sourceCacheValidator, sourceCacheFingerprint, sameSourceArchive, sameStoredFamily, projectContentPublication, diskEqual, retainedArchiveCheckpoint, afterSourceArchiveRead, sourceRestoreFailure, compactSourceCache, publicSnapshot, problem, validRecord, validCollection} from './foundation.mjs'
import {createOperationGate} from './operation-gate.mjs'
import {normalizeTheme} from '@nextspace/core/theme-cache.mjs'
import {NATIVE_OPERATIONS, nativeKey, inputObject, boundedString, noteUpdate, dateUpdate, completionUpdate, mergeEditedRefresh} from './native-edits.mjs'
import {taskCreationOptions} from '@nextspace/core/card-tasks.mjs'
import {canReadCardComments} from '@nextspace/core/card-comments.mjs'
import {resolveDeckDependencyIds} from '@nextspace/core/deck-dependencies.mjs'
import {createSchedulingJournal} from './scheduling.mjs'
import {createSourceEdits} from './source-edits.mjs'
import {normalizeSyncSettings, validateSyncSettings, dueSyncSources} from '@nextspace/core/sync-policy.mjs'
import {calendarPreferences,calendarHistoryEvidence,checkedCalendarHistoryDays} from './calendar-history.mjs'
import {normalizePriorityUrgencyHours} from '@nextspace/core/priorities.mjs'
import {restoreSourceStatuses} from '@nextspace/core/cached-sources.mjs'
import {checkedLaunchCheckpoint, launchCheckpoint} from './launch-cache.mjs'
import {createIndexedSourceView, initialSourceViewRange, sourceDenied, uncoveredDates} from './indexed-source-view.mjs'
import {createPerformanceDiagnostics, DIAGNOSTIC_ENUMS} from '@nextspace/core/performance-diagnostics.mjs'
import {afterEventDeletion,eventEditOperation,eventDeleteOperation,eventRespondOperation,taskDeleteOperation} from '@nextspace/core/native-operations.mjs'
import {adoptCalendarSeriesEdit} from '@nextspace/core/event-details.mjs'
import {plannerExportDocument} from './planner-export.mjs'
import {ViewPreferencesClient} from '@nextspace/nextcloud-client/view-preferences.mjs'
import {createWidgetPublisher,resolveWidgetAction} from './widgets.mjs'
import {browserPollCanRetry} from '@nextspace/core/auth-entry.mjs'
import {DURABLE_OPERATIONS,durableCollection,durableCreationSource,isOrdinaryDurableEvent} from './durable-edits.mjs'
import {createDurableController,verifiedDurableOutcome} from './durable-controller.mjs'
import {inTimelineWindow,mergeTimelineRefresh,normalizeTimelineScope,TIMELINE_SOURCES} from '@nextspace/core/timeline-refresh.mjs'
import {normalizeCalendarWindow} from '@nextspace/core/history.mjs'
import {davProjectionWindow} from '@nextspace/nextcloud-client/dav-checkpoint-policy.mjs'
import {foregroundDavReceipt} from './dav-handoff.mjs'

const sources = SOURCES
const clone = value => structuredClone(value)
const empty = () => ({...createEmptyState(), calendarHistoryDays:null, priorityUrgencyHours:normalizePriorityUrgencyHours(), metadata: {ready: false}, deviceState: {}, storage: {syncStatus: 'local', message: 'Connect through Nextcloud to load your sources and saved Spaces.'}})
import {cacheKey,metadataKey,schedulingKey,launchKey,appearanceKey,syncSettingsKey,manualRefreshKey,sourceEditsKey} from './account-cache-keys.mjs'
export {cacheKey,metadataKey,schedulingKey,launchKey,syncSettingsKey,sourceEditsKey} from './account-cache-keys.mjs'
const sameAccount = (a, b) => Boolean(a && b && cacheKey(a) === cacheKey(b))
const unavailable = async () => { throw problem('This Android milestone is read-only. Open the source in Nextcloud to edit it.', 'UNAVAILABLE') }

/** Account and request generations keep late results out of a newly selected account. */
export function createMobileController({native, cache, openExternal, widgets, timeZone='UTC', locale='en', isNative = true, hostAvailable = isNative, timers = globalThis, now = Date.now, performanceNow = () => globalThis.performance?.now() ?? Date.now(), appVersion = 'Development', saveDiagnostics, copyDiagnostics, exportPlanner, diagnostics: suppliedDiagnostics, makeMetadataStore = createMetadataStore, makeClient = undefined, makeResourceCache, makePlannerDocumentCache, launchHints = /** @type {any} */ (undefined), deferRestoration = () => new Promise(resolve => globalThis.setTimeout(resolve, 0)), networkStatus = async () => ({connected: true, connectionType: 'unknown'}), projectSnapshot = publicSnapshot}) {
  const diagnostics = suppliedDiagnostics || createPerformanceDiagnostics({now: performanceNow, platform: isNative ? 'android' : 'preview', appVersion, canSaveFile: typeof saveDiagnostics === 'function'})
  const measure = async (event, operation, outcome = () => ({success: true})) => {
    if (!diagnostics.summary().recording) return operation()
    const start = performanceNow()
    try {const value = await operation(); diagnostics.record({...event, durationMs: performanceNow() - start, ...outcome(value)}); return value}
    catch (error) {diagnostics.record({...event, stage: event.kind === 'source' && ['calendar','deck','tasks'].includes(event.source) ? event.stage : 'error', durationMs: performanceNow() - start, success: false, code: error?.code || 'UNKNOWN'}); throw error}
  }
  const measureEvent = (stage, operation) => measure({kind:'source',source:'calendar',stage}, operation)
  let state = empty(), account = null, client = null, metadata = null, generation = 0, initialized, refreshPending
  let capabilities = transportCapabilities(), clientTransport = null
  let mutationQueue = Promise.resolve(), sourceEdits = new Map(), noteTagEdits = new Map(), collectionLabelEdits = new Map(), scheduler = null
  let diskQueue = Promise.resolve(), acknowledgementQueue = Promise.resolve(), cloudTimer, syncPending, disposed = false
  let loginEpoch = 0, currentFlow = null, authorizationRefresh, sourceReadGeneration = 0
  let restoredDavCheckpoint, completedCalendarHistory, settingsWrite=Promise.resolve()
  const changeSettings = operation => {const result=settingsWrite.then(operation,operation);settingsWrite=result.catch(()=>{});return result}
  let acknowledgedEdits, acknowledgedSequence = 0, sourceArchiveFingerprint, durableArchive, sourceWriteIssue
  let acknowledgedReady = false, sourceCacheReady = false, nativeRecoveryIssue, retryNativeRecovery, rebaseCalendarRecord, sourceRestoreRevision = 0, retrySavedSources, deferredSourceTransfer
  const indexedView = isNative && typeof native.sourceView === 'function' ? createIndexedSourceView(native.sourceView.bind(native)) : undefined
  const archiveWriter = indexedView && cache.segmentedWrites ? createSourceArchiveWriter(native.sourceView.bind(native)) : undefined
  let indexedLaunchActive = false, publicLaunchOnly = false, rebaseIndexedRows, rebaseCalendarScope
  const savedCaptureDestinations = new Map()
  const indexedCalendarCoverage = new Map()
  const savedCalendarSlices = []
  const savedCalendarReads = new Set()
  let calendarRunway
  let panRead, nextPanRead, lastPan
  const indexedWorkScopes = new Set()
  let loadIndexedArchive
  let indexedCalendarReadsBlocked = false
  let launchPending, launchTimer
  let accountAppearance
  let lastReconciliation
  let authorizationPending, plannerPass, hydrationPending, metadataRestorePending, settingsPending, resumePending, pendingEntry = false, appActive = true, authorized = false, lastForegroundEntry = -Infinity
  let deferredEntry = false, pendingOnline = false, lastCleanPlannerSync = -Infinity, checklistPublication = 0
  let backgroundReadPending = false, backgroundPlannerPending = false, plannerAdoption, lastBackgroundConfiguration = -Infinity
  let sourceAccessGeneration = 0
  const scopedReads = new Map(), scopedPublications = new Map(), fullPublications = new Map()
  let scopedReadGeneration = 0, loadedCalendarWindow
  let lastAttempts = {}, requestedSources = new Set(), activePass, resumePass, davContinuation
  let manualRequest, manualRestore
  const foregroundVerifiedSources = new Set()
  const activeManualRequest = () => state.connection.authorizationMethod === 'direct' && manualRequest?.account === account && manualRequest?.epoch === generation &&
    manualRequest?.history === state.calendarHistoryDays ? manualRequest : undefined
  const persistManual = (request, completed) => {
    const current=()=>!disposed && activeManualRequest()===request
    const saving=(request.writes || Promise.resolve()).then(async()=>{
      if (!current()) return
      const remaining=new Set(request.remaining)
      for (const source of completed || []) remaining.delete(source)
      if (completed && remaining.size===request.remaining.size) return
      await cache.save(manualRefreshKey(request.account),{version:1,accountKey:cacheKey(request.account),
        history:request.history,remaining:[...remaining]},{isCurrent:current})
      if (current()) request.remaining=remaining
    })
    request.writes=saving.catch(()=>{})
    return saving
  }
  const confirmManualSources = async verified => {
    const request = activeManualRequest()
    if (!request) return
    if (![...verified].some(source=>request.remaining.has(source))) return
    for(let attempt=0;attempt<2;attempt++){
      try {await persistManual(request,verified);break}
      catch(error) {
        diagnostics.record({kind:'cache',stage:'cache-write',success:false,code:error?.code||'CACHE_WRITE_FAILED'})
        if(activeManualRequest()!==request)return
        // This is a local completion receipt. Retrying it must not repeat
        // already committed network reads or turn a failed write green.
        if(attempt===1)request.journalFailure=true
      }
    }
    if (manualRequest===request && !request.remaining.size) manualRequest = undefined
  }
  // Session authority is deliberately separate from source completeness and is
  // never restored from either cache. A fresh inventory can precede a long scan.
  const nativeWriteSources = new Set()
  const restoredAccessSources = new Set()
  const independentAccessSources = ['tasks','calendar','deck']
  const stamp = () => new Date(now()).toISOString()
  const recentlyChecked = timestamp => {const age = now() - timestamp; return age >= 0 && age < 30_000}
  const syncState = () => state.deviceSync ||= {settings: normalizeSyncSettings(), restoring: false, background: {supported: false, scheduled: false}}
  const visibleSyncState = () => {
    const sync = syncState()
    return !sync.activity && resumePass?.activity ? {...sync,activity:resumePass.activity} : sync
  }
  // Stop read continuation without invalidating an in-flight native mutation.
  // Account changes still pass through the existing operation barrier.
  const cancelPlanner = () => { plannerPass?.cancel(); metadata?.cancelSync?.(); if (syncState().plannerSyncing) syncState().plannerSyncing = false }
  const stopDavTimer = () => {
    if (davContinuation?.timer !== undefined) {timers.clearTimeout(davContinuation.timer);davContinuation.timer = undefined}
    delete syncState().continuingSources
  }
  const clearDavContinuation = () => { stopDavTimer(); davContinuation = undefined }
  const cancelSourceReads = (code = 'CANCELLED', enteringBackground = false) => {
    ++sourceReadGeneration; ++sourceAccessGeneration
    if (enteringBackground) stopDavTimer()
    else clearDavContinuation()
    activePass?.cancel(code, enteringBackground); resumePass?.cancel(); delete syncState().activity
    if (resumePass) delete resumePass.activity
  }
  const noteFullPublication = sources => {
    for (const source of sources) fullPublications.set(source, (fullPublications.get(source) || 0) + 1)
    if (sources.includes('calendar')) loadedCalendarWindow = undefined
  }
  const loginPaused = () => isNative && currentFlow !== null
  const pauseLoginSync = () => { clearCloudTimer(); cancelSourceReads(); cancelPlanner(); requestedSources.clear(); emitSync() }
  const releaseLogin = flow => {
    if (currentFlow !== flow) return
    currentFlow = null
    if (isNative && state.storage.syncStatus === 'pending') scheduleCloudSync()
    queueAuthorizationRefresh()
  }
  const authAvailable = () => { if (!hostAvailable || typeof native.beginLogin !== 'function') throw problem('Nextcloud sign-in is unavailable in this host. Start the trusted Android preview or use the Android app.', 'UNAVAILABLE') }
  const methodFor = value => isNative && (value === 'files' || value === 'direct') ? value : undefined
  const withAuthorizationMethod = ({authorizationMethod, ...connection}, value) => {
    const method = methodFor(value)
    return method ? {...connection, authorizationMethod: method} : connection
  }
  const adoptAuthorization = async (result, {waitForRestore = true} = {}) => {
    if (!result?.account) return false
    const selected = checkedAccount(result.account)
    cancelSourceReads()
    const epoch = ++generation; refreshPending = null; clearCloudTimer()
    if (sameAccount(selected, account) && !syncState().restoring) {
      if (methodFor(result.authorizationMethod) !== state.connection.authorizationMethod) nativeWriteSources.clear()
      updateTransport(result.capabilities)
      state.connection = withAuthorizationMethod({...state.connection, reconnectRequired: false, recoveryOnly: false, restoreError: undefined}, result.authorizationMethod)
    } else await setAccount(selected, epoch, result.capabilities, {readDenials:result.readDenials, authorizationMethod:result.authorizationMethod, waitForRestore})
    authorized = true
    deferredEntry = false; pendingOnline = false
    delete syncState().foregroundError
    delete syncState().waitingForWifi
    lastCleanPlannerSync = -Infinity
    lastForegroundEntry = appActive ? now() : -Infinity
    // Native selection cancels the old jobs. Restore the hydrated policy even
    // if no new app entry occurs after completing browser authorization.
    if (isNative && typeof native.configureSync === 'function') {
      const active = account
      syncState().background = {...syncState().background, scheduled: false}
      void Promise.resolve(hydrationPending).then(() => {
        if (!disposed && epoch === generation && active === account) return configureBackground(active, epoch)
      }).catch(() => {})
    }
    void gate.run(() => syncMetadata({automatic: true})).catch(() => {})
    durable.schedule(0)
    return true
  }
  const gate = createOperationGate(), listeners = new Set(), syncListeners = new Set()
  const queueAuthorizationRefresh = () => {
    const issued = authorizationRefresh
    if (!issued || issued.queued || !appActive || loginPaused()) return
    issued.queued = true
    const current = () => !disposed && issued.active === account && issued.epoch === generation
    void gate.run(() => {
      issued.queued = false
      if (authorizationRefresh !== issued) return
      if (!current()) { authorizationRefresh = undefined; return }
      if (!appActive || loginPaused()) return
      authorizationRefresh = undefined
      return refresh(sources, {verified:true,isCurrent:() => current() && appActive && !loginPaused(),trigger:'resume'})
    }).catch(() => {})
  }
  const publishBrowserAuthorization = () => {
    authorizationRefresh = {active:account,epoch:generation}
    emit()
    queueAuthorizationRefresh()
    return snapshot()
  }
  const disk = work => { const next = diskQueue.then(work); diskQueue = next.catch(() => {}); return next }
  const acknowledge = work => { const next = acknowledgementQueue.then(work); acknowledgementQueue = next.catch(() => {}); return next }
  const resolveId = id => {
    const seen = new Set()
    while (state.recordIdAliases?.[id] && !seen.has(id)) { seen.add(id); id = state.recordIdAliases[id] }
    const matches = (state.workspace.identities || []).filter(entry => entry.id === id || entry.aliases?.includes(id))
    if (matches.length === 1) id = matches[0].id
    return id
  }
  const writableSession = () => account && acknowledgedReady && !acknowledgedEdits?.invalid && authorized && !state.connection.reconnectRequired && !state.connection.recoveryOnly
  const earlyCalendarCreation = () => syncState().restoring && writableSession() && nativeWriteSources.has('calendar')
  const durableStorageReady = () => Boolean(account && acknowledgedReady && !acknowledgedEdits?.invalid && !state.connection.recoveryOnly)
  const generalDurableAdmission = () => durableStorageReady() && sourceCacheReady && !indexedLaunchActive
  const indexedEditAdmission = () => indexedLaunchActive && durableStorageReady() && !state.connection.reconnectRequired
  const captureDestination = collection => ['tasks','calendar'].includes(collection.source) && durableCollection(collection) &&
    (savedCaptureDestinations.get(collection.id) === collection || nativeWriteSources.has(collection.source)) &&
    !sourceDenied(state.statuses,collection.source,collection.id)
  const taskCaptureDestination = collection => collection.source==='tasks' && captureDestination(collection)
  const earlyCapture = () => indexedView && durableStorageReady() && !state.connection.reconnectRequired &&
    !generalDurableAdmission() && state.collections.some(captureDestination) ? captureDestination : undefined
  const earlyTaskAdmission = () => Boolean(earlyCapture() && state.collections.some(taskCaptureDestination))
  const snapshot = () => {
    const direct = state.connection.authorizationMethod === 'direct'
    const manual=activeManualRequest()
    const statuses = direct ? state.statuses.map(status => {
      if (status.state==='connected' && !status.permissionDenied && !status.revokedCollectionIds?.length &&
          manual?.remaining.has(status.source)) {
        const checking=appActive && (activePass?.sources.includes(status.source) || manual.running || manual.continuation)
        const message=checking ? 'Checking and saving this source.' : sourceWriteIssue || manual.journalFailure
          ? 'The refresh could not be saved on this device. Check storage and refresh sources to retry.'
          : 'This source check did not finish. Saved items are shown. Refresh sources to retry.'
        return {...status,cached:true,lastSyncedAt:manual.previousSync?.get(status.source),message}
      }
      if (status.errorCode !== 'FILES_TRANSPORT' || status.permissionDenied || status.revokedCollectionIds?.length) return status
      const saved = Number.isFinite(Date.parse(status.lastSyncedAt))
      return {...status,state:saved?'connected':'unavailable',cached:true,errorCode:undefined,errorStage:undefined,message:'Waiting for a check through the direct connection.'}
    }) : state.statuses
    let storage = sourceWriteIssue && !['error','conflict'].includes(state.storage.syncStatus) ? sourceWriteIssue : state.storage
    if (direct && storage.syncStatus === 'error' && storage.errorCode === 'FILES_TRANSPORT') storage = {...storage,syncStatus:'pending',errorCode:undefined,errorStage:undefined,message:'Planner changes will sync through the direct connection.'}
    if (acknowledgedEdits?.invalid) storage = {...storage,syncStatus:'error',errorCode:'CACHE_UNREADABLE',errorStage:'local-cache',message:'Saved native edits could not be recovered. Files are preserved and native editing is disabled.'}
    else if (nativeRecoveryIssue) storage = {...storage,syncStatus:'error',errorCode:nativeRecoveryIssue,errorStage:'local-cache',message:'Saved native edits are still being checked. They are preserved. Refresh sources to retry.'}
    const restoring = syncState().restoring
    const calendarOnly = earlyCalendarCreation()
    const durableView=durable.project(state,generalDurableAdmission(),earlyCapture(),indexedEditAdmission())
    const writeSources = !restoring && writableSession() ? [...nativeWriteSources] : calendarOnly ? ['calendar'] : []
    const operations = writableSession() && capabilities.nativeEdits === 'notes-dates-scheduling' ? restoring ? calendarOnly ? ['createEvent'] : [] : [...NATIVE_OPERATIONS] : []
    return projectSnapshot({...state,...durableView,statuses,storage,deviceSync:visibleSyncState(),nativeWriteSources:writeSources,nativeOperations:operations,pendingSchedules:(scheduler?.pending()||[]).map(pending=>({...pending,recordId:resolveId(pending.recordId)}))})
  }
  let widgetNoteMembership
  const widgetPublisher=widgets?createWidgetPublisher({host:widgets,now,timeZone,locale,timers,current:()=>{
    if(disposed||!account||indexedLaunchActive||syncState().restoring||acknowledgedEdits?.invalid||state.storage.errorCode==='CACHE_UNREADABLE')return null
    const active=account,epoch=generation,records=state.records,collections=state.collections,statuses=state.statuses,workspace=state.workspace,revision=state.revision,sequence=acknowledgedSequence,fingerprint=sourceArchiveFingerprint
    const urgencyHours=state.priorityUrgencyHours
    const projected=durable.project(state,generalDurableAdmission(),earlyCapture(),indexedEditAdmission())
    const isCurrent=()=>!disposed&&account===active&&generation===epoch&&state.priorityUrgencyHours===urgencyHours&&state.records===records&&state.collections===collections&&state.statuses===statuses&&state.workspace===workspace&&state.revision===revision&&acknowledgedSequence===sequence&&sourceArchiveFingerprint===fingerprint&&durable.project(state,generalDurableAdmission(),earlyCapture(),indexedEditAdmission()).records===projected.records
    const accountKey=cacheKey(active)
    const enrichNotes=async(permitted,configs,options)=>{
      if(!nativeWriteSources.has('notes') || !appActive || !writableSession() || !isCurrent())return
      const network=await networkStatus()
      if(!network.connected || syncState().settings.wifiOnly && network.connectionType!=='wifi' || !isCurrent())return
      const checkActive=()=>{if(!isCurrent()||!appActive)throw problem('Notes scope changed.','CANCELLED')}
      const tagNames=[...new Set(configs.flatMap(config=>config.tagNames??[]))].sort()
      const key=JSON.stringify([accountKey,epoch,statuses.find(status=>status.source==='notes')?.lastSyncedAt,tagNames])
      const {patches,tagMembership}=await hydrateWidgetNotes({client,state:permitted,records,configs,options,checkActive,
        ...(widgetNoteMembership?.key===key?{tagMembership:widgetNoteMembership.membership}:{})})
      checkActive()
      widgetNoteMembership={key,membership:tagMembership}
      if(!patches.length)return
      const byId=new Map(patches.map(patch=>[patch.id,patch]))
      const changed=[]
      const next=records.map(record=>{
        const patch=byId.get(record.id)
        if(!patch || record.source!=='notes' || record.etag!==patch.etag || String(record.fileId)!==String(patch.fileId))return record
        const update={...record,...patch}
        if(JSON.stringify(record)===JSON.stringify(update))return record
        changed.push(update)
        return update
      })
      if(!changed.length)return
      state={...state,records:next}
      lastReconciliation=undefined
      if(indexedView)void disk(()=>indexedView.patch(active,changed,{presentation:true,isCurrent:()=>account===active&&epoch===generation&&state.records===next})).catch(()=>{})
      widgetPublisher.schedule()
      emit()
    }
    return {state:{...state,records:projected.records},accountKey,sourceRevision:fingerprint,acknowledgedEditWatermark:sequence,isCurrent,enrichNotes}
  }}):undefined
  const emit = () => { if (!disposed) for (const listener of listeners) { try { listener(snapshot()) } catch { /* A view listener cannot fail persistence. */ } } }
  const currentAppearance = (active, epoch) => active && !disposed && account === active && epoch === generation
  const saveAppearanceHint = (active) => {
    const {name, logoUrl, backgroundUrl, backgroundDataUrl, ...colors} = state.theme ?? {}
    launchHints?.save?.(cacheKey(active), colors)
  }
  const showAppearance = (theme, active) => {
    if (theme) state.theme = theme
    else delete state.theme
    saveAppearanceHint(active)
    emit()
  }
  const acceptAppearance = (input, active, epoch) => {
    if (!currentAppearance(active, epoch)) return
    const theme = normalizeTheme(input) || null
    if (input !== undefined && !theme) return
    const encoded = JSON.stringify(theme)
    if (accountAppearance?.encoded === encoded && accountAppearance.saved) return
    const entry = accountAppearance = {encoded, saved: false}
    showAppearance(theme, active)
    const value = {accountKey: cacheKey(active), theme}
    const isCurrent = () => currentAppearance(active, epoch)
    // A confirmed removal replaces both generations. A damaged latest slot
    // must not restore an older wallpaper or account palette.
    void cache.save(appearanceKey(active), value, {isCurrent}).then(async () => {
      if (!theme && isCurrent() && accountAppearance === entry) await cache.save(appearanceKey(active), value, {isCurrent})
      entry.saved = true
    }).catch(() => {})
  }
  const restoreAppearance = async (active, epoch) => {
    const key = cacheKey(active)
    const validate = value => {
      if (value?.accountKey !== key || !Object.hasOwn(value, 'theme')) throw problem('The saved appearance is invalid.', 'CACHE_FORMAT')
      const theme = normalizeTheme(value.theme)
      if (!theme && value.theme !== null) throw problem('The saved appearance is invalid.', 'CACHE_FORMAT')
      return {accountKey: key, theme: theme || null}
    }
    try {
      const saved = await cache.load(appearanceKey(active), validate)
      if (!saved || !currentAppearance(active, epoch) || accountAppearance) return
      const {theme} = cache.validatedLoads ? saved : validate(saved)
      accountAppearance = {encoded: JSON.stringify(theme), saved: true}
      showAppearance(theme, active)
    } catch { /* The next validated read can replace an unavailable appearance. */ }
  }
  const durable=createDurableController({
    call:isNative&&typeof native.durableSync==='function'?args=>native.durableSync(args):undefined,
    captureOnly:collection=>indexedLaunchActive && collection?.source==='calendar' && savedCaptureDestinations.get(collection.id)===collection && !nativeWriteSources.has('calendar'),
    context:()=>({active:account,epoch:generation,visible:appActive&&!disposed}),
    current:({active,epoch})=>!disposed&&account===active&&generation===epoch,
    adopt:adoptDurableReceipt,changed:()=>{emit();widgetPublisher?.schedule()},reconcilePlanner:()=>{
      ++checklistPublication
      lastCleanPlannerSync = -Infinity
      scheduleCloudSync()
    },timers,now,makeId:()=>globalThis.crypto.randomUUID(),
  })
  const emitSync = () => { if (!disposed) for (const listener of syncListeners) { try { listener(clone(visibleSyncState())) } catch { /* A progress listener cannot fail a source read. */ } } }
  const clearCloudTimer = () => { if (cloudTimer !== undefined) timers.clearTimeout(cloudTimer); cloudTimer = undefined }
  const requireReconnection = (context, message = 'Nextcloud authorization is unavailable. Sign in again to reconnect; your saved data is preserved.') => {
    if (context.epoch !== generation || account !== context.active) return false
    cancelSourceReads('RECONNECT_REQUIRED')
    ++generation; refreshPending = null; clearCloudTimer()
    authorized = false; nativeWriteSources.clear(); syncState().plannerSyncing = false; emitSync()
    deferredEntry = false; pendingOnline = false
    state.connection = {...state.connection, connected: false, reconnectRequired: true, restoreError: message}
    state.statuses = state.statuses.map(status => ({...status, state: 'unavailable', message: 'Saved data · authorization is required to refresh.'}))
    emit()
    return true
  }
  const expiredAuthorization = (context, error) => ['PREVIEW_SESSION_EXPIRED', 'RECONNECT_REQUIRED'].includes(error?.code) && requireReconnection(context, error.code === 'PREVIEW_SESSION_EXPIRED' ? 'The preview server restarted. Sign in with Nextcloud again to reconnect; your saved planner remains on this device.' : undefined)
  const createClient = makeClient || ((active, nextCapabilities) => {
    // Observe host expiry before source readers/metadata services turn transport
    // errors into partial results. It is not a Nextcloud permission revocation.
    const transport = {request: async input => {
      if (account !== active) throw problem('The selected Nextcloud account changed.', 'CANCELLED')
      if (state.connection.reconnectRequired || state.connection.recoveryOnly) throw problem('Sign in with Nextcloud to reconnect.', 'UNAVAILABLE')
      const context = {active, epoch: generation}
      const requestedAt=performanceNow()
      try {
        const result = await native.request(input)
        diagnostics.record({kind:'request',method:input.method,durationMs:performanceNow()-requestedAt,status:result?.status,bytes:typeof result?.bodyBase64==='string'?Math.max(0,result.bodyBase64.length*3/4-(result.bodyBase64.endsWith('==')?2:result.bodyBase64.endsWith('=')?1:0)):undefined,success:result?.status>=200&&result?.status<400})
        // readAll turns individual HTTP failures into source statuses. A real
        // 401 still invalidates authorization before that partial-result merge.
        if (result?.status === 401) await deniedAuthentication(context, problem('Nextcloud denied authorization.', 'AUTH'))
        return result
      } catch (error) {diagnostics.record({kind:'request',method:input.method,stage:'error',durationMs:performanceNow()-requestedAt,code:error?.code||'UNKNOWN',success:false}); await deniedAuthentication(context, error); throw error }
    }}
    return new NextcloudClient({serverUrl: active.serverUrl, username: active.username, accountUser: active.username}, {accountKey: cacheKey(active), authentication: 'delegated', incrementalNotes:true, davReadMode: nextCapabilities.davReadMode, davConcurrentReads:isNative ? 2 : 1, concurrentCollectionReads:isNative ? 2 : 1, fileLookupMode: nextCapabilities.davReadMode==='report'?'search':'notes-propfind', onDiagnostic: event => diagnostics.record(event), fetch: createSsoFetch(transport, active, nextCapabilities), ...(makeResourceCache ? {resourceCache: makeResourceCache(active, () => account === active && !disposed)} : {})})
  })
  const scheduleCloudSync = () => {
    clearCloudTimer()
    if (disposed || !appActive || loginPaused() || !account || !metadata || state.storage.syncStatus === 'conflict' || state.connection.recoveryOnly || state.connection.reconnectRequired) return
    const active = account, epoch = generation
    const timer = cloudTimer = timers.setTimeout(() => {
      if (cloudTimer !== timer) return
      cloudTimer = undefined
      void gate.run(() => appActive && account === active && generation === epoch ? syncMetadata({automatic: true}) : undefined).catch(() => {})
    }, METADATA_DEBOUNCE_MS)
    cloudTimer?.unref?.()
  }
  async function armPlannerUpload(store, active, epoch) {
    if (store !== metadata || epoch !== generation || active !== account ||
      state.connection.authorizationMethod !== 'direct' || !store.hasPendingUpload?.() ||
      typeof native.enqueuePlannerUpload !== 'function') return
    try { await native.enqueuePlannerUpload({accountName: active.name}) }
    catch (error) {
      diagnostics.record({kind:'planner',stage:'error',success:false,code:error?.code||'UNKNOWN'})
    }
  }
  const checkExpectedAccount = expected => {
    if (expected && (!account || account.serverUrl !== expected.serverUrl || account.username !== expected.username)) throw Object.assign(new Error('The selected Nextcloud account changed. Reopen this view for the current account.'), {code: 'CANCELLED'})
  }
  function primeArchivedDav(active, archive, recovered, changedIds = new Set(), storedCount = archive.davCheckpoint?.collections.length ?? 0) {
    // Only a validated private generation supplies bodies. A newer acknowledged
    // edit replaces its collection in the overlay, invalidating both DAV kinds
    // for that href. Live calendar windows and pending rows are never inputs.
    const retained = new Set(recovered.collections)
    const live = new Map(state.collections.map(collection=>[collection.id,collection]))
    const dav = archive.collections.filter(collection=>['tasks','calendar'].includes(collection.source))
    const excluded = new Set()
    for (const collection of dav) {
      const current = live.get(collection.id)
      if (!retained.has(collection) || changedIds.has(collection.id) || sourceDenied(recovered.statuses,collection.source,collection.id) ||
          restoredAccessSources.has(collection.source) && (!current || current.remote?.href!==collection.remote?.href || Boolean(current.readonly)!==Boolean(collection.readonly)))
        excluded.add(collection.remote?.href)
    }
    const collections = dav.filter(collection=>!excluded.has(collection.remote?.href))
    const ids = new Set(collections.map(collection=>collection.id))
    const records = archive.records.filter(record=>ids.has(record.collectionId))
    const checkpoint = recovered.davCheckpoint
    restoredDavCheckpoint = checkpoint && {...checkpoint,collections:checkpoint.collections.filter(entry=>!excluded.has(entry.href))}
    const accepted = client?.primeDavState?.({accountKey:cacheKey(active),records,collections,checkpoint:restoredDavCheckpoint})
    const count=restoredDavCheckpoint?.collections.length??0
    const checkpointReason = !storedCount ? 'missing' : count < (archive.davCheckpoint?.collections.length??0) ? 'access-changed' :
      count < storedCount || !accepted ? 'rejected' : 'restored'
    diagnostics.record({kind:'cache',source:'caldav',stage:'cache-read',total:storedCount,count,checkpointReason})
  }
  const updateTransport = value => {
    const next = transportCapabilities(value)
    if (client && capabilities.davReadMode === next.davReadMode && capabilities.nativeEdits === next.nativeEdits) return
    let restored
    if (durableArchive && !acknowledgedEdits?.invalid) {
      restored = acknowledgedEdits?.apply(durableArchive) || durableArchive
      const current = new Map(state.collections.map(collection=>[collection.id,collection]))
      const collections = restored.collections.filter(collection=>{
        const live=current.get(collection.id)
        return live?.remote?.href && live.remote.href===collection.remote?.href &&
          Boolean(live.readonly)===Boolean(collection.readonly) && !sourceDenied(state.statuses,collection.source,collection.id)
      })
      const allowed=new Set(collections.map(collection=>collection.id))
      const records=restored.records.filter(row=>allowed.has(row.collectionId))
      // The old reader has already applied revocations and invalidations.
      // Preserve its membership decision, including an explicitly empty one.
      restored={...restored,collections,records,statuses:state.statuses,davCheckpoint:client?.davCheckpoint?.() ?? restoredDavCheckpoint}
    }
    capabilities = next
    client = createClient(account, capabilities)
    client.primeFileMetadata?.(state.records)
    if (restored) primeArchivedDav(account,durableArchive,restored)
    if (clientTransport) clientTransport.current = client
  }
  const setAccount = async (next, epoch = generation, nextCapabilities, {launch = false, readDenials, authorizationMethod, waitForRestore = !launch} = {}) => {
    if (epoch !== generation) return
    const active = checkedAccount(next)
    clearCloudTimer()
    if (account && !sameAccount(account, active)) {launchHints?.clear?.(cacheKey(account)); diagnostics.clear()}
    cancelPlanner()
    authorizationPending = undefined
    account = active
    client = null
    restoredDavCheckpoint = undefined
    manualRequest = undefined
    manualRestore = undefined
    completedCalendarHistory = undefined
    acknowledgedSequence = 0; sourceArchiveFingerprint = undefined; durableArchive = undefined; sourceWriteIssue = undefined
    archiveWriter?.reset()
    acknowledgedReady = false; sourceCacheReady = false; nativeRecoveryIssue = undefined; retryNativeRecovery = undefined
    rebaseCalendarRecord = undefined; retrySavedSources = undefined; deferredSourceTransfer = undefined
    indexedLaunchActive = false; publicLaunchOnly = false; rebaseIndexedRows = undefined; rebaseCalendarScope = undefined; savedCaptureDestinations.clear()
    indexedCalendarCoverage.clear(); savedCalendarSlices.length=0; indexedWorkScopes.clear(); indexedCalendarReadsBlocked = false; loadIndexedArchive=undefined
    calendarRunway=undefined; nextPanRead=undefined; lastPan=undefined
    indexedView?.reset(); backgroundReadPending = false
    acknowledgedEdits = active ? createSourceEdits({cache,key:sourceEditsKey(active),accountKey:cacheKey(active),serverUrl:active.serverUrl}) : undefined
    launchPending = undefined; timers.clearTimeout(launchTimer); launchTimer = undefined
    accountAppearance = undefined
    clientTransport = null
    capabilities = transportCapabilities(nextCapabilities)
    metadata = null
    metadataRestorePending = undefined
    lastReconciliation = undefined
    backgroundPlannerPending = false
    scheduler = null
    durable.reset()
    widgetNoteMembership=undefined
    sourceEdits = new Map()
    noteTagEdits = new Map()
    collectionLabelEdits = new Map()
    state = empty()
    scopedReads.clear(); scopedPublications.clear(); fullPublications.clear(); loadedCalendarWindow = undefined
    nativeWriteSources.clear(); restoredAccessSources.clear()
    authorized = false; lastAttempts = {}; requestedSources.clear(); lastForegroundEntry = -Infinity; lastCleanPlannerSync = -Infinity
    foregroundVerifiedSources.clear()
    lastBackgroundConfiguration = -Infinity
    deferredEntry = false; pendingOnline = false; pendingEntry = false
    syncState().restoring = Boolean(account)
    if (!account) return
    state.mode = 'live'
    state.connection = withAuthorizationMethod({connected: false, serverUrl: active.serverUrl, username: active.username}, authorizationMethod)
    state.theme = launchHints?.read?.(cacheKey(active))
    const queued=launch?durable.prefetch(active):undefined
    if (launch) try {
      const checkpointStarted = performanceNow()
      const indexed = await (indexedView
        ? boundedLocal(indexedView.read(active,initialSourceViewRange(now()),{firstPaint:true,navigation:launchHints?.navigation,pendingQueue:queued,isCurrent:()=>epoch===generation&&account===active}), 'Reading the saved view timed out.').catch(()=>null)
        : null)
      if (epoch !== generation) return
      if (indexed) {
        const verified = new Map([...indexed.taskDestinations,...indexed.calendarDestinations].map(item=>[item.id,item]))
        const collections = indexed.state.collections.map(collection=>verified.get(collection.id)?.source===collection.source?verified.get(collection.id):collection)
        state = applyReadDenials({...state,...indexed.state,collections,metadata:{ready:false}},readDenials,active.serverUrl)
        for(const collection of state.collections) if (verified.get(collection.id)===collection && !sourceDenied(state.statuses,collection.source,collection.id))
          savedCaptureDestinations.set(collection.id,collection)
        indexedLaunchActive = true
        completedCalendarHistory = indexed.calendarHistoryDays
        if(!indexed.partialWork)indexedWorkScopes.add(JSON.stringify([indexed.selectedScope,indexed.selectedView,state.revision]))
        if(indexed.selectedView==='calendar' && indexed.partialWork) {
          const density=state.records.length / Math.max(1,(indexed.window.to-indexed.window.from)/86_400_000)
          if(density<=16)calendarRunway={active,epoch,scopeId:indexed.selectedScope,window:indexed.window,
            days:Math.min(28,Math.max(3,Math.floor(70/Math.max(1,density))))}
          rememberCalendarSlice(indexed,JSON.stringify([JSON.stringify([indexed.selectedScope,'calendar',state.revision]),null,sourceAccessGeneration,sourceRestoreRevision,acknowledgedSequence]),indexed.window,state.records)
        }
        diagnostics.record({kind:'restore',stage:'first-checkpoint',durationMs:performanceNow()-checkpointStarted,count:state.records.length,success:true})
      } else {
        const saved = await cache.load(launchKey(active), value => checkedLaunchCheckpoint(value, cacheKey(active)))
        if (epoch !== generation) return
        if (saved) {
          const verified = cache.validatedLoads ? saved : checkedLaunchCheckpoint(saved, cacheKey(active))
          state = applyReadDenials({...state, ...verified.state, metadata: {ready: false}},readDenials,active.serverUrl)
          publicLaunchOnly = verified.state.records.length>0 || verified.state.collections.length>0
          diagnostics.record({kind:'restore',stage:'first-checkpoint',durationMs:performanceNow()-checkpointStarted,count:state.records.length,success:true})
        }
      }
    } catch { /* Disposable first-paint cache; the durable stores remain authoritative. */ }
    if (epoch !== generation) return
    if (Array.isArray(readDenials) && readDenials.some(denial => denial?.code === 'AUTH')) acceptAppearance(undefined, active, epoch)
    else void restoreAppearance(active, epoch)
    if(queued) {
      const savedQueue=await boundedLocal(queued,'Reading saved edits timed out.').catch(()=>undefined)
      if(epoch!==generation||account!==active)return
      if(readDenials?.length)state=applyReadDenials(state,readDenials,active.serverUrl)
      if(savedQueue)void durable.refresh(savedQueue).catch(()=>{})
      else durable.schedule(0)
    }else durable.schedule(0)
    updateTransport(capabilities)
    const requireActive = () => { if (account !== active) throw problem('The selected Nextcloud account changed.', 'CANCELLED') }
    scheduler = createSchedulingJournal({cache, key: schedulingKey(active), context: {
      snapshot, resolve: resolveId, measure: measureEvent,
      state: () => { requireActive(); return state },
      record: id => { requireActive(); const canonical = resolveId(id); return state.records.find(record => record.id === canonical) },
      collection: id => { requireActive(); return currentCollection(id, 'calendar') },
      client: () => { requireActive(); return client },
      adoptEvent: async (record, verifiedCollection) => { requireActive(); return adoptRecord(record, {active, epoch: generation}, undefined, verifiedCollection) },
      saveWorkspace: async (workspace, revision) => { requireActive(); await saveLocalWorkspace(workspace, revision) },
    }})
    // Keep the metadata store/baseline alive when this account changes transport.
    // Its guarded client resolves each operation to the current private reader.
    const transport = clientTransport = {current: client}
    const metadataClient = new Proxy({}, {get(_target, name) {
      const value = transport.current[name]
      return typeof value === 'function' ? value.bind(transport.current) : value
    }})
    const store = makeMetadataStore({cache, key: metadataKey(active), client: metadataClient, documentCache: makePlannerDocumentCache?.(active,()=>active===account&&!disposed), getConnection: () => transport.current, isActive: () => account === active})
    metadata = store
    const journal = scheduler
    const edits = acknowledgedEdits
    const restorationStart = deferRestoration()
    // Read the tiny network policy independently. Foreground authorization can
    // overlap the much larger source archive without bypassing Wi-Fi-only rules.
    settingsPending = Promise.resolve(restorationStart).then(() => epoch === generation && account === active ? cache.load(syncSettingsKey(active)) : undefined).then(value => calendarPreferences(value), () => calendarPreferences())
    const current = () => !disposed && epoch === generation && account === active && metadata === store
    if (isNative && authorizationMethod==='direct') manualRestore=Promise.resolve(restorationStart).then(async()=>{
      const [saved,settings]=await Promise.all([boundedLocal(cache.load(manualRefreshKey(active)),'Checking the pending refresh timed out.'),settingsPending])
      if (!current() || !saved || manualRequest || saved.version!==1 || saved.accountKey!==cacheKey(active) ||
          saved.history!==settings.calendarHistoryDays || !Array.isArray(saved.remaining) || !saved.remaining.length ||
          saved.remaining.length>sources.length || new Set(saved.remaining).size!==saved.remaining.length || saved.remaining.some(source=>!sources.includes(source))) return
      manualRequest={account:active,epoch,history:saved.history,remaining:new Set(saved.remaining),
        previousSync:new Map(state.statuses.map(status=>[status.source,status.lastSyncedAt])),suspended:true,running:null}
    }).catch(error=>{if(current())diagnostics.record({kind:'cache',stage:'cache-read',success:false,code:error?.code||'CACHE_READ_FAILED'})})
    const settled = work => work.then(value => ({status:'fulfilled',value}), reason => ({status:'rejected',reason}))
    const local = (work, message) => settled(boundedLocal(work, message))
    const restoreOutcome = result => result?.status === 'rejected'
      ? {success:false,code:DIAGNOSTIC_ENUMS.code.includes(result.reason?.code) ? result.reason.code : 'CACHE_UNREADABLE'}
      : {success:true}
    const recordRestore = (stage, started, result, count) => diagnostics.record({
      kind:'restore',stage,durationMs:performanceNow()-started,...restoreOutcome(result),...(count === undefined ? {} : {count}),
    })
    const archiveKey = cacheKey(active)
    let recoveringSources, pendingArchive, pendingEdits, pendingEditsInstance, sourceFence, recoveredWatermark = 0
    const earlyCalendarWindows = new Map()
    const isLiveCollection = collection => restoredAccessSources.has(collection.source) ||
      nativeWriteSources.has(collection.source) && (collection.source==='calendar' || indexedView&&collection.source==='tasks')
    const preserveLiveCollections = (saved, present) => [...saved.filter(collection=>!isLiveCollection(collection)),...present.filter(isLiveCollection)]
    const sameRestorableCollections = (expected, actual) => {
      if (expected === actual) return true
      if (!restoredAccessSources.size && !nativeWriteSources.has('calendar') && !(indexedView&&nativeWriteSources.has('tasks'))) return false
      const sources = expected.filter(collection=>!isLiveCollection(collection))
      const current = actual.filter(collection=>!isLiveCollection(collection))
      return sources.length === current.length && sources.every((collection, index) => collection === current[index])
    }
    rebaseCalendarRecord = (before, record) => {
      if (!sourceFence || !current() || sourceFence.revision !== sourceRestoreRevision || sourceFence.records !== before.records || !sameRestorableCollections(sourceFence.collections,before.collections)) return
      sourceFence.newCalendarRows.set(nativeKey(record),record)
      sourceFence.records = state.records; sourceFence.collections = state.collections
    }
    rebaseIndexedRows = before => {
      if (sourceFence && current() && sourceFence.revision===sourceRestoreRevision && sourceFence.records===before && sameRestorableCollections(sourceFence.collections,state.collections)) sourceFence.records=state.records
    }
    rebaseCalendarScope = (before, result, scope) => {
      if ((!indexedLaunchActive && !(publicLaunchOnly && sourceFence)) || !current() ||
        sourceFence && (sourceFence.revision!==sourceRestoreRevision || sourceFence.records!==before.records ||
          !sameRestorableCollections(sourceFence.collections,before.collections))) return false
      const key = JSON.stringify(scope)
      earlyCalendarWindows.delete(key)
      earlyCalendarWindows.set(key,{result,scope})
      if (sourceFence) {
        sourceFence.records=state.records
        sourceFence.collections=state.collections
      }
      return true
    }
    const restoreEdits = () => {
      const currentEdits = acknowledgedEdits
      const sameLocalAccount = () => !disposed && account === active && metadata === store && currentEdits === acknowledgedEdits
      if (acknowledgedReady || !currentEdits || !sameLocalAccount()) return
      if (pendingEdits && pendingEditsInstance === currentEdits) return pendingEdits
      const started = performanceNow()
      const raw = Promise.resolve().then(() => currentEdits.load()).then(() => {
        if (!sameLocalAccount()) return
        const before = state
        const recovered = currentEdits.apply({...before, acknowledgedSequence: recoveredWatermark, davCheckpoint: restoredDavCheckpoint})
        acknowledgedSequence = Math.max(acknowledgedSequence, recovered.acknowledgedSequence)
        if (recovered.records !== before.records) {
          const usesFreshSource = source => fullPublications.has(source) || scopedPublications.has(source)
          const denied = (source, id) => before.statuses.some(status => status.source === source && (status.permissionDenied || status.revokedCollectionIds?.includes(id)))
          const records = recovered.records.filter(record => !usesFreshSource(record.source) && !denied(record.source, record.collectionId))
          const recoveredIds = new Set(records.map(record => record.id))
          const collections = recovered.collections.filter(collection => !usesFreshSource(collection.source) && !denied(collection.source, collection.id))
          state = {...before,
            records:[...records, ...before.records.filter(record => usesFreshSource(record.source) && !recoveredIds.has(record.id))],
            collections:preserveLiveCollections([...collections, ...before.collections.filter(collection => usesFreshSource(collection.source))],before.collections),
          }
          restoredDavCheckpoint = recovered.davCheckpoint
          if (sourceFence?.records === before.records && sameRestorableCollections(sourceFence.collections,before.collections)) {
            sourceFence.records = state.records; sourceFence.collections = state.collections
          }
        }
        acknowledgedReady = true; nativeRecoveryIssue = undefined
        durable.schedule(0)
        emit()
      })
      const attempt = local(raw, 'Reading saved native edits timed out.').then(result => {
        if (sameLocalAccount() && result.status === 'rejected' && !acknowledgedReady) {
          nativeRecoveryIssue = restoreOutcome(result).code
          recordRestore('cache-read', started, result)
          emit()
        }
        return result
      })
      pendingEditsInstance = currentEdits; pendingEdits = attempt
      void raw.finally(() => {if (pendingEdits === attempt) {pendingEdits = undefined; pendingEditsInstance = undefined}}).catch(() => {})
      return attempt
    }
    retryNativeRecovery = restoreEdits
    const readArchive = () => {
      if (!pendingArchive) {
        let fingerprint, storedCount
        const validator = sourceCacheValidator(archiveKey, active.serverUrl, value => {
          if (!archiveWriter) fingerprint = sourceCacheFingerprint(value)
          storedCount = value.davCheckpoint?.collections?.length??0
        })
        const transfer = Promise.resolve().then(async () => {
          const result = await cache.load(archiveKey, validator,{receipt:Boolean(archiveWriter)})
          const raw = archiveWriter ? result.value : result
          const archived = raw && (cache.validatedLoads ? raw : checkedSourceCache(raw, archiveKey, active.serverUrl))
          if(archiveWriter && generation===epoch && account===active)archiveWriter.restored(result.raw,result.revision)
          return {archived, storedCount:storedCount??raw?.davCheckpoint?.collections?.length??0,
            fingerprint: archived && (archiveWriter ? result.revision : fingerprint || sourceCacheFingerprint(archived))}
        })
        pendingArchive = transfer
        void transfer.finally(() => { if (pendingArchive === transfer) pendingArchive = undefined }).catch(() => {})
      }
      return pendingArchive
    }
    const restoreSources = initial => recoveringSources ||= (async () => {
      const fence = sourceFence = {revision:sourceRestoreRevision,records:state.records,collections:state.collections,newCalendarRows:new Map()}
      const originalStatuses = state.statuses
      const applicable = () => current() && edits === acknowledgedEdits && sourceRestoreRevision === fence.revision &&
        state.records === fence.records && sameRestorableCollections(fence.collections,state.collections)
      const rawArchive = readArchive()
      const started = performanceNow()
      const result = await local(rawArchive, 'Reading saved sources took longer than expected.')
      if (current()) recordRestore('cache-read',started,result)
      if (!applicable()) {
        if (sourceFence === fence) sourceFence = undefined
        if (current()) sourceCacheReady = true
        const outcome = {status:'rejected',reason:{code:'CANCELLED'}}
        if (current()) recordRestore('source-restore',started,outcome,state.records.length)
        return outcome
      }
      const adopt = sourceResult => {
        const archived = sourceResult.status === 'fulfilled' ? sourceResult.value.archived : undefined
        let saved = archived || {version:1,accountKey:archiveKey,records:[],collections:[],statuses:[]}
        if (archived) {
          publicLaunchOnly = false
          sourceArchiveFingerprint = sourceResult.value.fingerprint
          durableArchive = archived
          recoveredWatermark = saved.acknowledgedSequence || 0
          indexedLaunchActive = false
          loadIndexedArchive = undefined
          indexedWorkScopes.clear()
          savedCaptureDestinations.clear()
          indexedCalendarCoverage.clear()
        }
        acknowledgedSequence = Math.max(acknowledgedSequence, saved.acknowledgedSequence || 0)
        if (acknowledgedReady) saved = edits.apply(saved)
        if (!archived) {
          const recovered = new Map(saved.records.map(record => [record.id,record]))
          const collections = new Map(saved.collections.map(collection => [collection.id,collection]))
          saved.records = [...state.records.filter(record => !recovered.has(record.id) && !edits.excludes(record)), ...recovered.values()]
          saved.collections = [...state.collections.filter(collection => !collections.has(collection.id)), ...collections.values()]
        }
        // Seed the private DAV reader with the complete rows that were
        // validated with the checkpoint. A newer visible window has its own
        // publication guard and may contain different revisions and locators.
        const latestDenials = state.statuses.filter(status=>restoredAccessSources.has(status.source)&&status.permissionDenied)
          .map(status=>({source:status.source,code:'PERMISSION',collection:null}))
        const restoreDenials = latestDenials.length ? [...(readDenials||[]),...latestDenials] : readDenials
        if (archived) primeArchivedDav(active,archived,applyReadDenials(saved,restoreDenials,active.serverUrl),
          new Set([...fence.newCalendarRows.values()].map(record=>record.collectionId)),sourceResult.value.storedCount)
        for (const {result,scope} of earlyCalendarWindows.values()) saved = {...saved,...mergeTimelineRefresh(saved,result,scope)}
        if (archived) earlyCalendarWindows.clear()
        if (fence.newCalendarRows.size) saved.records = [...saved.records.filter(record => !fence.newCalendarRows.has(nativeKey(record))), ...fence.newCalendarRows.values()]
        saved = applyReadDenials(saved,restoreDenials,active.serverUrl)
        state.records = saved.records; state.collections = preserveLiveCollections(saved.collections,state.collections)
        if (archived) restoredAccessSources.clear()
        completedCalendarHistory = calendarHistoryEvidence(saved.calendarHistoryDays)
        if (!accountAppearance && saved.theme) state.theme = saved.theme
        state.statuses = restoreSourceStatuses(sources.map(source => {
          const archivedStatus=saved.statuses.find(status=>status?.source===source),launchStatus=originalStatuses.find(status=>status?.source===source)
          const timestamps = [archivedStatus?.lastSyncedAt,launchStatus?.lastSyncedAt].filter(value=>typeof value==='string'&&Number.isFinite(Date.parse(value))).sort((a,b)=>Date.parse(b)-Date.parse(a))
          const status = {...(archivedStatus||launchStatus||{source,state:'unavailable'}),lastSyncedAt:timestamps[0]}
          return archived ? afterSourceArchiveRead(status) : status
        }),state.records)
        if (sourceResult.status === 'rejected') {
          const code = sourceResult.reason?.code === 'TIMEOUT' ? 'TIMEOUT' : 'CACHE_UNREADABLE'
          state.statuses = state.statuses.map(status => sourceRestoreFailure(status,code))
        }
      }
      adopt(result)
      sourceCacheReady = true
      recordRestore('source-restore',started,result,state.records.length)
      retrySavedSources = result.status === 'rejected' ? () => pendingArchive ? undefined : restoreSources(false) : undefined
      if (result.status === 'rejected' && result.reason?.code === 'TIMEOUT') {
        fence.records = state.records; fence.collections = state.collections
        deferredSourceTransfer = rawArchive
        void rawArchive.then(value => {
          if (!applicable()) return
          adopt({status:'fulfilled',value})
          recordRestore('source-restore',started,undefined,state.records.length)
          retrySavedSources = undefined; queueLaunch(active,epoch)
          emit()
        }).catch(() => {}).finally(() => {
          if (deferredSourceTransfer === rawArchive) deferredSourceTransfer = undefined
          if (sourceFence === fence) sourceFence = undefined
        })
      } else if (sourceFence === fence) sourceFence = undefined
      if (!initial) emit()
      return result
    })().finally(() => { recoveringSources = undefined })
    if (indexedLaunchActive) loadIndexedArchive = () => restoreSources(false)
    metadataRestorePending = Promise.resolve(restorationStart).then(() => {
      if (!current()) return
      const plannerStarted = performanceNow()
      const rawPlanner = Promise.resolve().then(() => store.load())
      return local(rawPlanner, 'Reading saved planner data timed out.').then(result => {
        if (!current()) return
        if (result.status === 'fulfilled') state = {...state,...result.value}
        else {
          state.storage = {...state.storage,syncStatus:'error',errorCode:result.reason?.code==='TIMEOUT'?'TIMEOUT':'CACHE_UNREADABLE',errorStage:'local-cache',message:'Saved planner data could not be loaded. Its files are preserved; retry planner sync.'}
          if (result.reason?.code === 'TIMEOUT') {
            const storage = state.storage
            void rawPlanner.then(value => {
              if (!current() || state.storage !== storage || state.metadata.ready) return
              state = {...state,...value}
              recordRestore('planner-restore',plannerStarted)
              emit()
            }).catch(() => {})
          }
        }
        recordRestore('planner-restore',plannerStarted,result)
        emit()
        return result
      })
    })
    let restoreStarted = performanceNow()
    hydrationPending = (async () => {
      // Yield past the initial checkpoint publication before parsing private stores.
      await restorationStart
      if (epoch !== generation || account !== active) return
      restoreStarted = performanceNow()
      const editsReady = restoreEdits()
      // The indexed first view has all it needs for navigation. Read the
      // private native bodies only for an operation that needs that baseline.
      const sourcesReady = indexedLaunchActive ? undefined : restoreSources(true)
      const plannerReady = metadataRestorePending
      const settingsReady = local(settingsPending,'Reading settings timed out.').then(result => {
        if (!current()) return
        const settings = result.status === 'fulfilled' ? result.value : undefined
        syncState().settings = normalizeSyncSettings(settings)
        state.calendarHistoryDays = calendarPreferences(settings).calendarHistoryDays
        state.priorityUrgencyHours = normalizePriorityUrgencyHours(settings?.priorityUrgencyHours)
        return result
      })
      const firstFailure = outcomes => outcomes.find(result => result?.status === 'rejected')
      const outcomes = await measure({kind:'restore',stage:'local-cache'},
        () => Promise.all([sourcesReady, editsReady, plannerReady, settingsReady, local(journal.load(),'Reading saved calendar requests timed out.')]),
        results => restoreOutcome(firstFailure(results)))
      if (!current()) return
      syncState().restoring = false
      recordRestore('full-restore',restoreStarted,firstFailure(outcomes),state.records.length)
      saveAppearanceHint(active)
      widgetPublisher?.schedule()
      emit()
    })().catch(error => {
      if (epoch === generation && account === active) {
        syncState().restoring = false
        state.storage = {...state.storage, syncStatus: 'error', errorCode: 'CACHE_UNREADABLE', errorStage: 'local-cache', ...syncDiagnostic(error, 'local-cache'), message: error?.code === 'TIMEOUT' ? 'Restoring saved data timed out. The cached view and saved files are preserved; retry planner sync or refresh sources.' : 'Saved data could not be restored completely. Files are preserved; refresh to retry.'}
        if (current()) recordRestore('full-restore',restoreStarted,{status:'rejected',reason:error},state.records.length)
        emit()
      }
    })
    // A missing disposable checkpoint exposes the themed shell, never an I/O barrier.
    if (waitForRestore) await hydrationPending
  }
  function reconciledAliases(records, remap) {
    const aliases = Object.fromEntries(remap)
    const pending = Object.entries(state.recordIdAliases || {}).filter(([id]) => id.startsWith('pending:'))
    if (pending.length) {
      const currentIds = new Set(records.map(record => record.id))
      for (const [id, previous] of pending) {
        const target = remap.get(previous) ?? previous
        if (currentIds.has(target)) aliases[id] = target
      }
    }
    return aliases
  }
  async function reconcileMetadata(store, active, epoch, isCurrent = () => true, stopped) {
    if (!store || indexedLaunchActive || epoch !== generation || account !== active || !isCurrent()) return
    const recordsAtStart = state.records
    // Private source arrays are replaced on refresh/edit/revocation. A metadata
    // poll with the same workspace revision has no new identity work to apply.
    // Never reuse caller snapshots or skip the store's own sync/disk validation.
    if (lastReconciliation?.store === store && lastReconciliation.epoch === epoch &&
      lastReconciliation.records === recordsAtStart && lastReconciliation.revision === state.revision &&
      lastReconciliation.ready === state.metadata.ready) return false
    const resolved = await store.reconcileRecords(recordsAtStart, {isCurrent, stopped})
    if (epoch !== generation || metadata !== store || account !== active || !isCurrent()) return
    // A newer source refresh/revocation wins over a queued projection of old rows.
    if (state.records !== recordsAtStart) return reconcileMetadata(store, active, epoch, isCurrent, stopped)
    const {records:projected, remap, ...metadataState} = resolved
    // Reconciliation only changes canonical identity/dependency references. Do
    // not compare or serialize the large raw source documents to detect that.
    // Keep references for untouched rows. Otherwise each acknowledgement
    // invalidates all worker row caches and clones the entire public archive.
    const sameIdentity = (record,previous) => record.id===previous.id && record.source===previous.source &&
      diskEqual(record.identity,previous.identity) && diskEqual(record.nativeDependencies,previous.nativeDependencies) &&
      diskEqual(record.nativeDependents,previous.nativeDependents) && diskEqual(record.nativeRelatedIds,previous.nativeRelatedIds)
    let records=projected
    if(projected.length===recordsAtStart.length) {
      records=recordsAtStart
      for(let index=0;index<projected.length;index++){
        if(sameIdentity(projected[index],recordsAtStart[index]))continue
        if(records===recordsAtStart)records=recordsAtStart.slice()
        records[index]=projected[index]
      }
    }
    const changed=records!==recordsAtStart
    state = {...state, ...metadataState, records, recordIdAliases: reconciledAliases(records, remap), statuses: state.statuses.map(status => ({...status, count: records.filter(record => record.source === status.source).length}))}
    rebaseIndexedRows?.(recordsAtStart)
    lastReconciliation = state.storage.syncStatus === 'error' ? undefined : {store, epoch, records, revision: state.revision, ready: state.metadata.ready}
    if (state.storage.syncStatus === 'error') diagnostics.record({kind:'planner',stage:'error',success:false,code:state.storage.errorCode||'UNKNOWN'})
    return changed
  }
  async function syncMetadata({automatic = false} = {}) {
    await initialize()
    if (disposed || automatic && (!appActive || loginPaused())) return snapshot()
    if (syncPending) return syncPending
    if (!hostAvailable || !account || !metadata) return unavailable()
    if (state.connection.recoveryOnly || state.connection.reconnectRequired || automatic && state.storage.syncStatus === 'conflict') return snapshot()
    if (isNative && automatic && state.storage.syncStatus === 'synced' && recentlyChecked(lastCleanPlannerSync)) return snapshot()
    clearCloudTimer()
    const active = account, store = metadata, epoch = generation
    let valid = true, stage = 'local-cache', deadline, cancel
    const current = () => valid && !disposed && (!automatic || appActive && !loginPaused()) && epoch === generation && account === active && metadata === store
    const stopped = new Promise((_, reject) => {
      cancel = () => { valid = false; reject(problem('Planner synchronization was cancelled.', 'CANCELLED')) }
      deadline = timers.setTimeout(() => { valid = false; store.cancelSync?.(); reject(Object.assign(problem('Planner synchronization reached its two-minute time limit. Local changes are preserved; retry planner sync.', 'TIMEOUT'), {syncStage: stage})) }, 120_000)
      deadline?.unref?.()
    })
    const wait = value => Promise.race([value, stopped])
    const observedChecklistPublication = checklistPublication
    const pass = plannerPass = {cancel}
    const operation = (async () => {
      try {
        await wait(metadataRestorePending)
        if (!current()) return snapshot()
        await wait(adoptBackgroundPlanner(current, stopped))
        if (!current()) return snapshot()
        stage = 'authorization'
        if (!authorized && !await wait(verifyAuthorization(current))) return snapshot()
        if (!current()) return snapshot()
        stage = 'planner-read'
        syncState().plannerSyncing = true; emitSync()
        const saved = await wait(measure({kind: 'planner', stage: 'finish'}, async () => {
          await store.sync({isCurrent: current, stopped, checklistReconciliation:durable.needsPlannerReconciliation(), onStage: next => {stage = next; diagnostics.record({kind:'planner',stage:next})}})
          return store.getState()
        }, result => {
          const storage = result.storage, success = storage.syncStatus === 'synced'
          return {success, ...(['error', 'conflict'].includes(storage.syncStatus) ? {stage: 'error', code: storage.errorCode || (storage.syncStatus === 'conflict' ? 'CONFLICT' : 'UNKNOWN')} : {})}
        }))
        if (!current()) return snapshot()
        state = {...state, ...saved}
        stage = 'local-cache'
        if (syncState().restoring || deferredSourceTransfer) {
          // The planner result is already durable. Leave the private source
          // transfer in charge of adopting its own records before projecting.
          const sameAccount = () => !disposed && epoch === generation && account === active && metadata === store
          void hydrationPending.then(async () => {
            if (deferredSourceTransfer) await deferredSourceTransfer.catch(() => {})
            if (!sameAccount()) return
            if (await reconcileMetadata(store, active, epoch, sameAccount)) await saveCache(active, epoch, false, sameAccount)
            else queueLaunch(active, epoch)
            if (sameAccount()) emit()
          }).catch(() => {})
        } else if (await wait(reconcileMetadata(store, active, epoch, current, stopped))) await wait(saveCache(active, epoch, false, current))
        else await wait(saveLaunch(active, epoch, current))
        if (current() && state.storage.syncStatus === 'synced') {
          if (observedChecklistPublication === checklistPublication) lastCleanPlannerSync = now()
          if (state.storage.lastSyncedAt) syncState().plannerVerifiedAt = state.storage.lastSyncedAt
        }
      } catch (error) {
        expiredAuthorization({active, epoch}, error)
        if (epoch === generation && account === active && error?.code !== 'CANCELLED') state.storage = {...state.storage, syncStatus: 'error', errorCode: undefined, errorStage: undefined, ...syncDiagnostic(error, error.syncStage || stage), message: error.syncStage === 'authorization' ? 'Planner sync could not check Nextcloud authorization in time. Saved changes are preserved; retry when connected.' : plannerFailureMessage(error, error.syncStage || stage)}
      } finally {
        valid = false; timers.clearTimeout(deadline)
        if (plannerPass === pass) plannerPass = undefined
        if (epoch === generation && account === active && metadata === store) {syncState().plannerSyncing = false; emitSync(); emit()}
      }
      if (epoch === generation && (state.storage.syncStatus === 'pending' || observedChecklistPublication !== checklistPublication)) scheduleCloudSync()
      return snapshot()
    })()
    syncPending = operation
    try { return await operation } finally {if (syncPending === operation) syncPending = null}
  }
  const initialize = () => initialized ||= (async () => {
    if (!hostAvailable) return
    try {
      const savedOnly = typeof native.getSavedAccount === 'function'
      const restored = savedOnly ? await native.getSavedAccount() : await native.getAccount()
      await setAccount(restored.account, generation, restored.capabilities, {launch: savedOnly,readDenials:restored.readDenials,authorizationMethod:restored.authorizationMethod})
      if (!account) launchHints?.clear?.()
      authorized = !savedOnly && Boolean(account) && !restored.reconnectRequired && !restored.recoveryOnly
      if (restored.reconnectRequired) state.connection = {...state.connection, connected: false, reconnectRequired: true, restoreError: 'Nextcloud authorization is unavailable. Saved data is preserved; continue with Nextcloud to reconnect.'}
      if (restored.recoveryOnly) { state.connection.recoveryOnly = true; state.storage = {syncStatus: 'recovery', message: 'The saved account identity could not be recovered. Existing files are preserved; reconnect through Nextcloud.'} }
    }
    catch { state.connection = {...state.connection, reconnectRequired: true, recoveryOnly: !account, restoreError: 'Nextcloud account access is unavailable. Continue with Nextcloud to authorize this app.'} }
  })()
  async function verifyAuthorization(isCurrent = () => true) {
    const active = account, epoch = generation
    if (!authorizationPending || authorizationPending.active !== active || authorizationPending.epoch !== epoch) {
      const operation = (async () => {
        let timeout
        try {
          const restored = await measure({kind:'authorization',stage:'finish'}, () => Promise.race([native.getAccount(), new Promise((_, reject) => {timeout = timers.setTimeout(() => reject(problem('Nextcloud authorization check timed out. Saved data is available; retry when the connection recovers.', 'TIMEOUT')), 45_000); timeout?.unref?.()})]))
          if (disposed || loginPaused() || epoch !== generation || active !== account) return false
          if (restored.reconnectRequired || restored.recoveryOnly || !restored.account) {
            authorized = false
            if (restored.recoveryOnly) state.connection.recoveryOnly = true
            requireReconnection({active, epoch}); return false
          }
          const selected = checkedAccount(restored.account)
          if (!sameAccount(selected, active)) {
            await setAccount(selected, ++generation, restored.capabilities,{readDenials:restored.readDenials,authorizationMethod:restored.authorizationMethod})
            authorized = true; emit(); return false
          }
          updateTransport(restored.capabilities); authorized = true
          delete syncState().foregroundError
          state.connection = withAuthorizationMethod({...state.connection, reconnectRequired: false, recoveryOnly: false, restoreError: undefined}, restored.authorizationMethod)
          return true
        } finally {timers.clearTimeout(timeout)}
      })()
      const pending = authorizationPending = {active, epoch, operation}
      void operation.finally(() => {if (authorizationPending === pending) authorizationPending = undefined}).catch(() => {})
    }
    return await authorizationPending.operation && isCurrent()
  }
  const saveLaunch = async (active, epoch, isCurrent = () => true) => {
    if (!active || epoch !== generation || syncState().restoring || !isCurrent()) return
    saveAppearanceHint(active)
    const current = () => epoch === generation && account === active && isCurrent() &&
      (!indexedView || appActive && !backgroundReadPending)
    try {
      await measure({kind:'cache',stage:'publication'}, () => disk(async () => {
        if (!current()) return
        if (indexedView) {
          // A partial first view never replaces complete saved source rows.
          if (indexedLaunchActive || deferredSourceTransfer) {
            if (indexedLaunchActive && state.metadata.ready) await indexedView.saveNavigation(active,state,{isCurrent:current})
            return
          }
          const sourceRevision=archiveWriter && !sourceWriteIssue && durableArchive?.records===state.records &&
            durableArchive.collections===state.collections ? sourceArchiveFingerprint : undefined
          try {
            const indexed=await measure({kind:'projection',stage:'publication'},()=>indexedView.save(active,state,{
              isCurrent:current,calendarHistoryDays:completedCalendarHistory,acknowledgedSequence,sourceRevision,
            }), saved=>({success:saved,total:state.records.length}))
            if (indexed) return
          }
          catch (error) {
            // A newer native publication must also keep its legacy fallback.
            diagnostics.record({kind:'projection',stage:'publication',success:false,code:error?.code||'UNKNOWN'})
            if (error?.code==='CANCELLED') return
          }
        }
        if (current()) await measure({kind:'cache',stage:'first-checkpoint'},
          ()=>cache.save(launchKey(active),launchCheckpoint(state,cacheKey(active)),{isCurrent:current}),
          ()=>({success:true,count:state.records.length}))
      }), () => ({success:current()}))
      if (current()) widgetPublisher?.schedule()
    }
    catch (error) {
      if (error?.code!=='CANCELLED' && epoch === generation && account === active && isCurrent()) state.storage = {...state.storage, syncStatus: 'error', errorCode: 'CACHE_UNREADABLE', errorStage: 'local-cache', message: 'Changes are saved, but the quick-launch cache could not be updated. Check device storage; the durable planner is preserved.'}
    }
  }
  const queueLaunch = (active, epoch) => {
    launchPending = {active,epoch}
    if (launchTimer !== undefined) return
    launchTimer = timers.setTimeout(() => {
      launchTimer = undefined; const pending = launchPending; launchPending = undefined
      if (!disposed && pending) void saveLaunch(pending.active,pending.epoch).catch(()=>{})
    }, 100)
    launchTimer?.unref?.()
  }
  const archiveValue = (active, sequence = acknowledgedSequence) => ({accountKey:cacheKey(active), acknowledgedSequence:sequence, records:state.records,collections:state.collections,statuses:state.statuses,...(completedCalendarHistory!==undefined?{calendarHistoryDays:completedCalendarHistory}:{}),...(client?.davCheckpoint ? {davCheckpoint:client.davCheckpoint()} : {}),...(state.theme ? {theme:normalizeTheme(state.theme)} : {})})
  const archiveFingerprint = sourceCacheFingerprint
  const compactArchive = value => archiveWriter ? archiveWriter.compact(value) : compactSourceCache(value)
  const persistSourceArchive = async (active,value,isCurrent) => {
    const key=cacheKey(active)
    if (!archiveWriter) {await cache.save(key,value,{isCurrent}); return archiveFingerprint(value)}
    let revision
    await cache.save(key,value,{isCurrent,requireAdopted:true,
      writeParts:async options=>{const result=await archiveWriter.write(active,value,options);revision=result.revision;return revision}})
    return revision
  }
  const saveCache = async (active, epoch, strict = false, isCurrent = () => true, preserveDav = true, onCommitted = undefined) => {
    if (indexedLaunchActive || publicLaunchOnly || !acknowledgedReady || acknowledgedEdits?.invalid) return false
    try {
      await measure({kind:'cache',stage:'cache-write'}, async () => {
        const writes = await disk(async () => {
          if (epoch !== generation || !isCurrent()) return
          const next = archiveValue(active, Math.max(acknowledgedSequence, acknowledgedEdits.sequence))
          if (preserveDav && durableArchive?.davCheckpoint) next.davCheckpoint=retainedArchiveCheckpoint(durableArchive,next)
          if (!sourceWriteIssue && sameSourceArchive(durableArchive,next)) {
            durableArchive = next
            return 0
          }
          const value = compactArchive(next), fingerprint = archiveWriter ? undefined : archiveFingerprint(value)
          const changed = Boolean(archiveWriter || sourceWriteIssue) || fingerprint !== sourceArchiveFingerprint
          if (changed) {
            if (archiveWriter) sourceArchiveFingerprint=await persistSourceArchive(active,value,isCurrent)
            else {await cache.save(cacheKey(active),value,{isCurrent});sourceArchiveFingerprint=fingerprint}
            sourceWriteIssue = undefined
          }
          durableArchive = next
          return Number(changed)
        })
        return writes
      }, writes => ({success:writes!==undefined,count:writes??0}))
      if (onCommitted && epoch===generation && account===active && isCurrent()) await onCommitted()
      await saveLaunch(active, epoch, isCurrent)
      return epoch === generation && account === active && isCurrent()
    }
    catch (error) {
      if (epoch === generation && account === active && isCurrent() && error?.code !== 'CANCELLED') {
        const warning = {...state.storage, syncStatus: 'error', errorCode: undefined, errorStage: undefined, ...syncDiagnostic(error, 'local-cache'), message: 'Sources loaded, but the offline cache could not be saved on this device. Check available device storage and retry.'}
        sourceWriteIssue = warning
        // Public first-paint data has no write bases. Preserve a usable readonly
        // launch even if the larger private archive cannot be persisted.
        await saveLaunch(active, epoch, isCurrent)
        if (epoch === generation && account === active && isCurrent()) emit()
      }
      if (strict) throw error
      return false
    }
  }
  const purgeCache = active => acknowledge(() => disk(async () => {
    lastReconciliation = undefined
    sourceArchiveFingerprint = undefined; durableArchive = undefined
    archiveWriter?.reset()
    if (indexedView) await indexedView.clear(active).catch(()=>{})
    try { await cache.remove(launchKey(active)); await cache.remove(cacheKey(active)); await cache.remove(sourceEditsKey(active)) }
    catch {
      // Non-slot storage adapters must also replace both backup generations.
      const cleared = {version: 1, accountKey: cacheKey(active), records: [], collections: [], statuses: []}
      await cache.save(cacheKey(active), cleared)
      await cache.save(cacheKey(active), cleared)
      await cache.save(launchKey(active), null); await cache.save(launchKey(active), null)
      const edits = {version:1,accountKey:cacheKey(active),sequence:acknowledgedSequence,entries:[]}
      await cache.save(sourceEditsKey(active),edits); await cache.save(sourceEditsKey(active),edits)
    }
    if (account === active) {
      acknowledgedReady = false
      acknowledgedEdits = createSourceEdits({cache,key:sourceEditsKey(active),accountKey:cacheKey(active),serverUrl:active.serverUrl})
      const result = await retryNativeRecovery?.()
      if (result?.status === 'rejected') throw result.reason
    }
  }))
  const purgeDeniedSources = async (active,statuses,priorCollections=[]) => {
    const key=cacheKey(active)
    const locators=[...(durableArchive?.collections||[]),...priorCollections,...state.collections]
    const denials=readDenialsForStatuses(statuses,locators,active.serverUrl)
    if(!denials.length)return
    // Install the access fence before rotating anything. A process death between
    // slots cannot re-expose an older indexed row, widget, or acknowledged edit.
    await native.retainReadDenials?.({accountName:active.name,denials})
    if(denials.some(item=>item.code==='AUTH'))return purgeCache(active)
    await acknowledge(()=>disk(async()=>{
      const current=()=>!disposed && account===active
      if(!current())return
      const validator=sourceCacheValidator(key,active.serverUrl)
      const raw=await cache.load(key,validator)
      const archive=raw && (cache.validatedLoads?raw:validator(raw))
      const edits=acknowledgedEdits||createSourceEdits({cache,key:sourceEditsKey(active),accountKey:key,serverUrl:active.serverUrl})
      await edits.load()
      if(!current())return
      const saved=archive && applyReadDenials(edits.apply(archive),denials,active.serverUrl)
      if(saved){
        const compact=compactArchive(saved)
        await persistSourceArchive(active,compact,current)
        const revision=await persistSourceArchive(active,compact,current)
        if(!current())return
        durableArchive=saved;sourceArchiveFingerprint=revision
      }
      const launchStore=launchKey(active)
      const launch=saved ? launchCheckpoint({...state,...saved},key) : await cache.load(launchStore)
      if(launch){
        const permitted=saved?launch:{...launch,state:applyReadDenials(checkedLaunchCheckpoint(launch,key).state,denials,active.serverUrl)}
        await cache.save(launchStore,permitted,{isCurrent:current})
        await cache.save(launchStore,permitted,{isCurrent:current})
      }
      if(indexedView)await indexedView.clear(active)
      await edits.removeDenied(denials)
    }))
  }
  const adoptCollections = (discovery, selected, isCurrent, startTime, completedAt = now()) => {
    if (!isCurrent() || !Array.isArray(discovery?.sources) || !discovery.sources.length || !Array.isArray(discovery.collections)) return
    const subset = discovery.sources
    if (new Set(subset).size !== subset.length || subset.some(source => !selected.includes(source) || !independentAccessSources.includes(source))) return
    if (discovery.collections.some(collection => !validCollection(collection) || !subset.includes(collection.source)) || new Set(discovery.collections.map(collection => collection.id)).size !== discovery.collections.length) return
    const previousCollections = new Map(state.collections.map(collection => [collection.id, collection]))
    const discovered = clone(discovery.collections).map(collection => {
      const prior = previousCollections.get(collection.id)
      return collection.source === 'deck' && collection.stacks === undefined && prior?.source === 'deck' && prior.stacks ? {...collection, stacks: clone(prior.stacks)} : collection
    })
    // Independent access checks may finish in any order. Keep the same
    // source order as the completed source read, including on partial discovery.
    const collections = sources.flatMap(source=>(subset.includes(source)?discovered:state.collections).filter(item=>item.source===source))
    if (!diskEqual(state.collections,collections)) state.collections=collections
    state.statuses = state.statuses.map(status => subset.includes(status.source) && (status.permissionDenied || status.revokedCollectionIds?.length || ['AUTH','PERMISSION'].includes(status.errorCode)) ? {...status, state:'unavailable', permissionDenied:undefined, revokedCollectionIds:undefined, errorCode:undefined, errorStage:undefined, message:'Source permissions verified · checking for updates.'} : status)
    for (const source of subset) {
      if (indexedLaunchActive || publicLaunchOnly) restoredAccessSources.add(source)
      if (discovery.collections.some(collection => collection.source === source)) nativeWriteSources.add(source)
      else nativeWriteSources.delete(source)
    }
    state.connection = {...state.connection, connected: true, restoreError: undefined}
    diagnostics.record({kind:'source',stage:'discovery',durationMs:Math.max(0,completedAt-startTime),count:discovery.collections.length,success:true})
    emit()
  }
  async function verifySourceAccess(selected, isCurrent, stopped, restoreReady) {
    if (typeof client?.readSourceAccess !== 'function') return
    const active=account,epoch=generation,readingClient=client,started=now(),accessEpoch=sourceAccessGeneration
    let valid=true, timer
    const current=()=>valid&&accessEpoch===sourceAccessGeneration&&isCurrent()&&account===active&&epoch===generation&&client===readingClient&&!state.connection.reconnectRequired
    const publishCollections=value=>{
      const completedAt=now()
      const adopt=discovery=>adoptCollections(discovery,selected,current,started,completedAt)
      const independent = Array.isArray(value?.sources) ? value.sources.filter(source =>
        source==='calendar' || indexedView&&source==='tasks' || indexedLaunchActive&&source==='deck') : []
      if(!restoreReady || !independent.length || !Array.isArray(value.collections) || !value.collections.every(validCollection)) {
        if(restoreReady)void restoreReady.then(()=>adopt(value)).catch(()=>{})
        else adopt(value)
        return
      }
      // Publish verified destinations independently of historical content.
      adopt({sources:independent,collections:value.collections.filter(collection=>independent.includes(collection.source))})
      const remaining = {sources:value.sources.filter(source=>!independent.includes(source)),collections:value.collections.filter(collection=>!independent.includes(collection.source))}
      if(remaining.sources.length) void restoreReady.then(()=>adopt(remaining)).catch(()=>{})
    }
    try {
      if (!current()) return
      const result=await Promise.race([readingClient.readSourceAccess({sources:selected,isActive:current,onCollections:publishCollections}),stopped,new Promise((_,reject)=>{timer=timers.setTimeout(()=>reject(problem('Checking source access timed out. Cached items remain available.','TIMEOUT')),30_000);timer?.unref?.()})])
      timers.clearTimeout(timer);timer=undefined
      if (!current()) return
      const errors=result?.errors||[],authorizationFailure=errors.find(error=>['AUTH','IDENTITY'].includes(error.code))
      if(authorizationFailure?.code==='AUTH'){await deniedAuthentication({active,epoch},problem('Nextcloud denied authorization.','AUTH'));return}
      if(authorizationFailure?.code==='IDENTITY'){requireReconnection({active,epoch},'Nextcloud returned a different account. Reconnect to verify the selected account; saved data is preserved.');return}
      for(const error of errors) {
        if(restoreReady&&!indexedLaunchActive&&error.source!=='calendar')await Promise.race([restoreReady,stopped])
        if (!current()) return
        if(!selected.includes(error.source))continue
        if(error.permissionDenied||error.code==='PERMISSION') {
          nativeWriteSources.delete(error.source)
          if (indexedLaunchActive || publicLaunchOnly) restoredAccessSources.add(error.source)
          state=applyReadDenials(state,[{source:error.source,code:'PERMISSION',collection:null}],active.serverUrl)
          emit()
          await purgeDeniedSources(active,[{source:error.source,permissionDenied:true}])
          if(!current())return
          await saveCache(active,epoch,false,current)
        }
        state.statuses=state.statuses.map(status=>status.source===error.source?{...status,state:'error',errorCode:error.code,errorStage:'discovery',message:error.message}:status)
      }
      if(restoreReady)await Promise.race([restoreReady,stopped])
      if(current())emit()
    } finally {valid=false;timers.clearTimeout(timer)}
  }
  function scheduleDavContinuation() {
    const retry = davContinuation, readGeneration = sourceReadGeneration
    if (!retry || retry.timer !== undefined || retry.probe === readGeneration || !appActive || loginPaused()) return
    const current = () => davContinuation === retry && !disposed && !loginPaused() && appActive && retry.epoch === generation &&
      retry.account === account && readGeneration === sourceReadGeneration && retry.history === state.calendarHistoryDays &&
      !state.connection.reconnectRequired && !state.connection.recoveryOnly
    syncState().continuingSources = [...retry.sources]
    retry.timer = timers.setTimeout(() => {
      retry.timer = undefined
      if (!current()) return
      retry.probe = readGeneration
      void gate.run(async () => {
        try {
          const network = await boundedLocal(networkStatus(), 'Network availability could not be checked.')
          if (!current() || refreshPending || !network.connected || syncState().settings.wifiOnly && network.connectionType !== 'wifi') return
          const missing = retry.sources.filter(source => {
            const status = state.statuses.find(candidate => candidate.source === source)
            return !status?.lastSyncedAt && !status?.permissionDenied && !status?.revokedCollectionIds?.length
          })
          if (missing.length) await refresh(missing, {isCurrent:current,davRetry:retry.progress,trigger:'continuation'})
          else clearDavContinuation()
        } finally {
          if (retry.probe === readGeneration) retry.probe = undefined
          if (davContinuation === retry && retry.timer === undefined) {
            delete syncState().continuingSources
            emitSync()
          }
        }
      }).catch(() => {})
    }, 2_000)
    retry.timer?.unref?.()
    emitSync()
  }
  // The host can resume an interrupted family without a WebView. A manual tap
  // can still read disabled families now, but must never schedule them later.
  async function rememberRead(active,selected,settings) {
    const enabled=selected.filter(source=>source==='tasks'||source==='calendar' ? settings.caldavMinutes>0 :
      source==='deck' ? settings.deckMinutes>0 : source==='notes' && (settings.caldavMinutes>0||settings.deckMinutes>0))
    if(!enabled.length)return undefined
    try {
      const saved=await boundedLocal(native.beginSourceReads({accountName:active.name,sources:enabled}),'Saving pending source checks timed out.')
      return saved?.readTicket
    } catch(error) {
      // Periodic jobs and the current live check remain independent fallbacks.
      diagnostics.record({kind:'cache',stage:'cache-write',success:false,code:error?.code||'CACHE_WRITE_FAILED'})
    }
  }
  async function refresh(selected = sources, {verified = false, isCurrent = () => true, davRetry = {remaining: 8, verified: 0},trigger='manual', foregroundEntry = false, entryRead} = {}) {
    await initialize()
    await hydrationPending
    if (loadIndexedArchive && isCurrent()) await loadIndexedArchive()
    if (!Array.isArray(selected) || !selected.length || selected.some(source => !sources.includes(source)) || new Set(selected).size !== selected.length) throw problem('Choose valid sources to refresh.', 'VALIDATION')
    if (disposed || !hostAvailable || !account || !isCurrent()) return snapshot()
    if (refreshPending) {
      for (const source of selected) if (!activePass?.sources.includes(source)) requestedSources.add(source)
      return refreshPending
    }
    const active = account, epoch = generation, readGeneration = sourceReadGeneration, calendarHistoryDays=state.calendarHistoryDays
    const scopedAtStart = new Map(scopedPublications)
    const notSuperseded = source => scopedAtStart.get(source) === scopedPublications.get(source)
    const calendarWindows = []
    const currentScope = result => {
      if (!result || selected.every(notSuperseded)) return result
      // Adopt the private rows outside newer visible-date reads. Reapply each
      // newer range including its confirmed deletions and permissions.
      const replay = calendarWindows.length && !notSuperseded('calendar') && result.davCheckpoint?.collections?.length &&
        result.statuses.some(status=>status.source==='calendar' && status.state==='connected' && !status.metadataStale && !status.permissionDenied && !status.revokedCollectionIds?.length) &&
        result.collections.filter(collection=>collection.source==='calendar').every(collection=>result.davCheckpoint.collections.some(entry=>
          entry.href===collection.remote?.href && entry.components.includes('VEVENT')))
      if (replay) for (const {result:window,scope} of calendarWindows) result={...result,...mergeTimelineRefresh(result,window,scope)}
      const keep = item => notSuperseded(item.source) || replay && item.source==='calendar'
      const statuses = result.statuses.flatMap(status => keep(status) ? [status] :
        status.permissionDenied || status.revokedCollectionIds?.length ? [{...status,state:'error'}] : [])
      return {...result, records:result.records.filter(keep), collections:result.collections.filter(keep), statuses}
    }
    const firstDavSources = isNative ? selected.filter(source => ['tasks','calendar'].includes(source) && !state.statuses.find(status => status.source===source)?.lastSyncedAt) : []
    if (davContinuation?.sources.some(source => selected.includes(source))) clearDavContinuation()
    let valid = true, deadline, cancel, lastProgress = -Infinity, persistAfterTimeout = false, partialRevocation = false
    let davProgress, publishedDav = false, timedOutDav = [], pausedDav = false, readTicket
    let revocationCleanup = Promise.resolve()
    const finishedSources = new Set(), verifiedSources = new Set()
    const currentRead = () => valid && !disposed && epoch === generation && account === active && readGeneration === sourceReadGeneration && calendarHistoryDays===state.calendarHistoryDays
    const startTime = now()
    diagnostics.record({kind:'source',stage:'start',count:selected.length,trigger})
    let terminalRecorded = false
    const terminal = (code, success = false) => {
      if (terminalRecorded) return
      terminalRecorded = true
      if (!disposed && epoch === generation && account === active) diagnostics.record({kind:'source',stage:code?'error':'finish',durationMs:Math.max(0,now()-startTime),...(code?{code}:{}),completed:finishedSources.size,total:selected.length,success})
    }
    if (selected.some(source => ['tasks', 'calendar'].includes(source))) lastAttempts.caldav = startTime
    if (selected.includes('deck')) lastAttempts.deck = startTime
    if (selected.some(source => ['notes', 'collectives'].includes(source))) lastAttempts.other = startTime
    syncState().activity = {sources: [...selected], stage: verified ? 'discovery' : 'authorization', startedAt: stamp(), lastProgressAt: stamp(), completed: 0, message: verified ? 'Checking selected Nextcloud sources.' : 'Checking Nextcloud authorization.'}
    delete syncState().waitingForWifi
    emitSync()
    const onProgress = progress => {
      if (!currentRead()) return
      const activity = syncState().activity
      if (!activity) return
      if (['authorization', 'discovery', 'source-read', 'local-cache'].includes(progress?.stage)) activity.stage = progress.stage
      if (Array.isArray(progress?.sources) && progress.sources.length && progress.sources.every(source => selected.includes(source))) activity.sources = [...new Set(progress.sources)]
      if (Number.isSafeInteger(progress?.completed) && progress.completed >= 0) activity.completed = progress.completed
      if (Number.isSafeInteger(progress?.total) && progress.total >= activity.completed) activity.total = progress.total
      else delete activity.total
      activity.lastProgressAt = stamp()
      activity.message = typeof progress?.message === 'string' && progress.message.length <= 200 && !/[\x00-\x1f\x7f]/.test(progress.message) ? progress.message : activity.stage === 'discovery' ? 'Checking available sources.' : 'Updating selected Nextcloud sources.'
      if (now() - lastProgress >= 250) { lastProgress = now(); diagnostics.record({kind:'source',stage:activity.stage==='source-read'?'download':activity.stage,completed:activity.completed,total:activity.total});emitSync() }
    }
    const stopped = new Promise((_, reject) => {
      cancel = (code = 'CANCELLED', enteringBackground = false) => { pausedDav = enteringBackground; terminal(code); valid = false; reject(problem('The source refresh was cancelled.', 'CANCELLED')) }
      deadline = timers.setTimeout(() => { terminal('TIMEOUT'); valid = false; reject(problem('Source refresh reached its two-minute time limit. Saved items are preserved; retry continues from downloaded resources.', 'TIMEOUT')) }, 120_000)
      deadline?.unref?.()
    })
    const pass = activePass = {sources: selected, cancel, calendarWindows, generation:readGeneration, committed:[]}
    const operation = (async () => {
      try {
        if (!verified && !await Promise.race([verifyAuthorization(currentRead), stopped])) return snapshot()
        if (!currentRead()) return snapshot()
        if(isNative && typeof native.beginSourceReads==='function'){
          readTicket=await Promise.race([entryRead||rememberRead(active,selected,syncState().settings),stopped])
          if(!currentRead())return snapshot()
        }
        // The public view is already usable. Entry checks must preserve the
        // late private records of other families even when only Notes is due.
        if (deferredSourceTransfer && (foregroundEntry || client?.primeDavState && selected.some(source=>source==='calendar'||source==='tasks'))) {
          await Promise.race([deferredSourceTransfer.catch(()=>{}),stopped])
          if (!currentRead()) return snapshot()
        }
        ++sourceRestoreRevision
        const editsAtStart = new Map(sourceEdits)
        const tagsAtStart = new Map(noteTagEdits)
        const labelsAtStart = new Map(collectionLabelEdits)
        const readingClient = client
        const sequenceAtStart = acknowledgedSequence, accessAtStart = sourceAccessGeneration
        const captureDavDiscovery = Boolean(archiveWriter && state.connection.authorizationMethod==='direct' && capabilities.davReadMode==='report' &&
          selected.includes('tasks') && selected.includes('calendar') && !durable.hasPending())
        const isActive = () => currentRead() && client === readingClient && !state.connection.reconnectRequired && !state.connection.recoveryOnly
        onProgress({stage: 'discovery', completed: 0})
        const certifySources = statuses => {
          for (const status of statuses) {
            if (status.permissionDenied || status.revokedCollectionIds?.length || ['AUTH', 'PERMISSION'].includes(status.errorCode)) nativeWriteSources.delete(status.source)
            else if (status.state === 'connected') nativeWriteSources.add(status.source)
          }
        }
        let appearancePublished = false, appearanceDenied = false
        const onTheme = update => {
          if (!isActive() || appearanceDenied || !Object.hasOwn(update ?? {}, 'theme')) return
          appearancePublished = true
          acceptAppearance(update.theme, active, epoch)
        }
        const onCollections = discovery => {
          if (!Array.isArray(discovery?.sources) || !Array.isArray(discovery.collections)) return
          const included = discovery.sources.filter(notSuperseded)
          if (included.length) adoptCollections({...discovery,sources:included,collections:discovery.collections.filter(item=>included.includes(item.source))},selected,isActive,startTime)
        }
        const onSource = (result, complete = true) => {
          const partial = currentScope(result)
          if (!isActive() || !partial?.statuses?.length) return
          const subset=partial.statuses.map(status=>status.source).filter(source=>selected.includes(source))
          if (!subset.length || subset.length!==partial.statuses.length) return
          const hasNewRevocation = partial.statuses.some(status => status.permissionDenied || status.revokedCollectionIds?.some(id =>
            complete || !state.statuses.find(previous => previous.source === status.source)?.revokedCollectionIds?.includes(id)))
          const previousCollections=state.collections
          partial.statuses=partial.statuses.map(({cached,...status})=>status.state==='connected'?status:{...status,lastSyncedAt:state.statuses.find(old=>old.source===status.source)?.lastSyncedAt})
          const merged=projectContentPublication(state,mergeEditedRefresh(state,partial,editsAtStart,sourceEdits,tagsAtStart,noteTagEdits,subset,labelsAtStart,collectionLabelEdits),subset)
          if (complete) for (const status of partial.statuses) {
            finishedSources.add(status.source)
            if (status.state==='connected'&&!status.metadataStale&&!status.permissionDenied&&!status.revokedCollectionIds?.length) verifiedSources.add(status.source)
          }
          noteFullPublication(subset)
          certifySources(partial.statuses)
          state={...state,...merged,connection:{...state.connection,connected:nativeWriteSources.size>0||merged.statuses.some(status=>status.state==='connected')}}
          // A verified, previously committed non-DAV family can finish while
          // history is still loading. DAV also needs its newly issued token.
          if (complete && activeManualRequest() && durableArchive && !sourceWriteIssue &&
              !acknowledgedEdits?.invalid && durableArchive.accountKey===cacheKey(active) &&
              (durableArchive.acknowledgedSequence||0)===acknowledgedSequence) {
            const unchanged=subset.filter(source=>!['tasks','calendar'].includes(source) && verifiedSources.has(source) &&
              sameStoredFamily(durableArchive,state,source))
            if (unchanged.length) void confirmManualSources(unchanged).then(()=>{if(isActive()) emit()})
          }
          if(lastReconciliation?.records!==merged.records)lastReconciliation=undefined
          if (partial.statuses.some(status => status.errorCode === 'AUTH')) {
            appearanceDenied = true
            acceptAppearance(undefined, active, epoch)
          }
          if (hasNewRevocation) {
            ++sourceAccessGeneration
            partialRevocation = true
            // Revocation is already authoritative even if another source never
            // finishes. Queue both-slot invalidation before any replacement save;
            // cleanup deliberately outlives cancellation of this read pass.
            revocationCleanup=revocationCleanup.then(()=>purgeDeniedSources(active,partial.statuses,previousCollections))
            void revocationCleanup.catch(error => {
              if (!disposed && epoch === generation && account === active) {
                state.storage = {...state.storage, syncStatus: 'error', ...syncDiagnostic(error, 'local-cache'), message: 'Revoked source content could not be cleared from the offline cache. Check device storage and retry.'}
                emit()
              }
            })
          }
          emit()
        }
        const onDavProgress = firstDavSources.length ? publication => {
          if (!isActive()) return
          davProgress = publication
          const statuses = publication.statuses.filter(status => firstDavSources.includes(status.source) || status.revokedCollectionIds?.length)
          if (!statuses.length) return
          const scope = new Set(statuses.map(status => status.source))
          const existingDenials = state.statuses.filter(status => scope.has(status.source))
          const retainDenials = status => {
            const existing = existingDenials.find(previous => previous.source === status.source)
            const revokedCollectionIds = [...new Set([...(existing?.revokedCollectionIds || []), ...(status.revokedCollectionIds || [])])]
            return revokedCollectionIds.length ? {...status,revokedCollectionIds} : status
          }
          publishedDav = true
          onSource({...publication,statuses:statuses.map(retainDenials)},false)
        } : undefined
        const fetched = await Promise.race([readingClient.readAll({sources: selected, calendarHistoryDays, isActive, onProgress, onSource, onCollections, onDavProgress, onTheme, includeIntermediateCheckpoints:false, captureDavDiscovery}), stopped])
        if (!isActive()) return snapshot()
        const result = currentScope(fetched)
        timedOutDav = result.statuses.filter(status => status.errorCode === 'TIMEOUT' && !status.revokedCollectionIds?.length).map(status => status.source)
        if(result.statuses.some(status=>status.source==='calendar'&&status.state==='connected'))completedCalendarHistory=calendarHistoryDays
        result.statuses = result.statuses.map(({cached,...status}) => status.state === 'connected' ? status : {...status, lastSyncedAt: state.statuses.find(old => old.source === status.source)?.lastSyncedAt})
        const retained = selected.filter(source => notSuperseded(source) || result.statuses.some(status => status.source === source))
        const merged = mergeEditedRefresh(state, result, editsAtStart, sourceEdits, tagsAtStart, noteTagEdits, retained, labelsAtStart, collectionLabelEdits)
        // A successful network check updates statuses even when all native
        // rows remain identical. Keep the prior identity projection in that
        // case. reconcileMetadata still checks store, epoch and planner revision.
        if(lastReconciliation?.records===state.records && state.records.length===merged.records.length &&
          merged.records.every((row,index)=>{
            const previous=state.records[index]
            if(previous.id===row.id)return diskEqual(previous,row)
            // Only reuse a connector ID already resolved by this exact
            // registry. Any change to aliases, locator or links is a miss.
            return !!row.identity && state.recordIdAliases?.[row.id]===previous.id &&
              diskEqual(previous,{...row,id:previous.id})
          }))merged.records=state.records
        else lastReconciliation=undefined
        if(diskEqual(state.collections,merged.collections))merged.collections=state.collections
        const {records, collections, statuses} = merged
        noteFullPublication(retained)
        certifySources(result.statuses)
        const connected = nativeWriteSources.size>0||statuses.some(status => status.state === 'connected')
        state = {...state, records, collections, statuses, connection: withAuthorizationMethod({connected, serverUrl: active.serverUrl, username: active.username, ...(!connected ? {restoreError: statuses.some(status => status.errorCode === 'AUTH') ? 'Nextcloud authorization expired. Reconnect to refresh your sources.' : 'Sources could not be refreshed. Open Details to review the cause and retry.'} : {})}, state.connection.authorizationMethod)}
        if ((publicLaunchOnly || indexedView && (backgroundReadPending || indexedLaunchActive)) && sources.every(source=>result.statuses.some(status=>status.source===source&&status.state==='connected'&&!status.metadataStale&&!status.permissionDenied&&!status.revokedCollectionIds?.length))) {
          if (backgroundReadPending) indexedView?.reset()
          backgroundReadPending=false; indexedLaunchActive=false; publicLaunchOnly=false; loadIndexedArchive=undefined
          savedCaptureDestinations.clear(); indexedWorkScopes.clear(); indexedCalendarCoverage.clear()
        }
        if (!appearanceDenied && (result.statuses.some(status => status.errorCode === 'AUTH') || statuses.every(status => status.permissionDenied))) acceptAppearance(undefined, active, epoch)
        else if (!appearancePublished) onTheme(result)
        onProgress({stage: 'local-cache'})
        if (metadata && state.metadata.ready) await Promise.race([reconcileMetadata(metadata, active, epoch, currentRead, stopped), stopped])
        if (!currentRead()) return snapshot()
        if (result.cacheWarning) state.storage = {...state.storage, syncStatus: 'error', ...result.cacheWarning}
        if (statuses.some(status => status.permissionDenied || status.revokedCollectionIds?.length)) {
          try { await Promise.race([partialRevocation?revocationCleanup:purgeDeniedSources(active,statuses), stopped]) }
          catch (error) { if (['TIMEOUT', 'CANCELLED'].includes(error?.code)) throw error; if (epoch === generation) state.storage.message = 'Revoked source content could not be cleared from the offline cache.' }
        }
        emit()
        onProgress({stage: 'local-cache'})
        const davVerified = selected.some(source => ['tasks','calendar'].includes(source)) &&
          result.statuses.filter(status => ['tasks','calendar'].includes(status.source)).some(status=>status.state==='connected'&&!status.metadataStale)
        if (calendarWindows.length && result.davCheckpoint && readingClient.primeDavState && !indexedLaunchActive && !publicLaunchOnly) {
          // A changed visible event can invalidate its own collection token.
          // Restore against the rows actually adopted, preserving its siblings.
          readingClient.primeDavState({accountKey:cacheKey(active),records:state.records,collections:state.collections,checkpoint:result.davCheckpoint})
        }
        const successful = result.statuses.filter(status=>status.state==='connected'&&!status.metadataStale&&!status.permissionDenied&&!status.revokedCollectionIds?.length).map(status=>status.source)
        const confirmFreshness = async () => {
          pass.committed = successful
          if (isNative && appActive && currentRead()) for (const source of successful) foregroundVerifiedSources.add(source)
          if (!activeManualRequest()) return
          await confirmManualSources(successful)
          if (currentRead()) emit()
        }
        // A revocation must also fence the old saved view before completing.
        const waitForView=partialRevocation || statuses.some(status=>status.permissionDenied || status.revokedCollectionIds?.length)
        const saved = await Promise.race([saveCache(active, epoch, false, currentRead, !davVerified, waitForView ? undefined : confirmFreshness), stopped])
        if (saved && currentRead() && waitForView) await confirmFreshness()
        if (saved && currentRead() && typeof native.confirmSourceReads === 'function') {
          const canHandoff = captureDavDiscovery && !partialRevocation && !waitForView && !durable.hasPending() &&
            !activeManualRequest()?.remaining.has('tasks') && !activeManualRequest()?.remaining.has('calendar') &&
            accessAtStart===sourceAccessGeneration && sequenceAtStart===acknowledgedSequence && acknowledgedReady && !acknowledgedEdits?.invalid &&
            !indexedLaunchActive && !backgroundReadPending && !sourceWriteIssue && notSuperseded('tasks') && notSuperseded('calendar') &&
            sourceEdits.size===editsAtStart.size && [...editsAtStart].every(([id,value])=>sourceEdits.get(id)===value) &&
            durableArchive?.records===state.records && durableArchive.collections===state.collections && indexedView?.certifiesSource(active,sourceArchiveFingerprint)
          const davReceipt=canHandoff ? foregroundDavReceipt({result,archive:durableArchive,sourceRevision:sourceArchiveFingerprint,acknowledgedSequence,calendarHistoryDays,startedAt:startTime}) : undefined
          await native.confirmSourceReads({accountName:active.name,sources:successful,...(readTicket?{readTicket}:{}),...(davReceipt?{davReceipt}:{})})
        }
        for (const status of result.statuses) finishedSources.add(status.source)
        // A successful HTTP read may still have lost its conditional local
        // commit or its manual completion receipt. Preserve that distinction
        // in diagnostics without recording any account or document content.
        const uncommitted=!saved || activeManualRequest()?.journalFailure
        terminal(uncommitted?'CACHE_WRITE_FAILED':undefined, !uncommitted && selected.every(source=>successful.includes(source)))
      } catch (error) {
        terminal(error?.code || 'UNKNOWN')
        if (disposed || epoch !== generation || account !== active || error?.code === 'CANCELLED') return snapshot()
        if (expiredAuthorization({active, epoch}, error)) return snapshot()
        const revoked = ['AUTH', 'PERMISSION'].includes(error?.code)
        if (revoked) { nativeWriteSources.clear(); state.records = []; state.collections = []; client = null }
        state.connection.connected = false
        if (revoked) state.connection.reconnectRequired = true
        state.connection.restoreError = revoked ? 'Nextcloud access was revoked. Continue with Nextcloud to authorize this app again.' : state.records.length ? 'Could not refresh Nextcloud. Cached items remain available.' : 'Could not refresh Nextcloud. No saved items are available on this device yet.'
        state.statuses = state.statuses.map(status => selected.includes(status.source) && !finishedSources.has(status.source) || revoked ? {...status, state: 'error', errorCode: undefined, errorStage: undefined, ...syncDiagnostic(error, syncState().activity?.stage === 'authorization' ? 'authorization' : syncState().activity?.stage === 'local-cache' ? 'local-cache' : 'source-read'), count: state.records.filter(record => record.source === status.source).length, message: error?.code === 'TIMEOUT' ? error.message : state.connection.restoreError} : status)
        if (error?.code === 'TIMEOUT') timedOutDav = firstDavSources.filter(source => !finishedSources.has(source))
        persistAfterTimeout = !revoked && (finishedSources.size > 0 || publishedDav) && error?.code === 'TIMEOUT'
        state.connection.connected = nativeWriteSources.size>0||state.statuses.some(status => status.state === 'connected')
        if (revoked) {
          acceptAppearance(undefined, active, epoch)
          try { await Promise.race([purgeCache(active), stopped]) }
          catch { if (epoch === generation) state.storage.message = 'Access was revoked, but the offline cache could not be cleared on this device.' }
        }
      } finally {
        terminal('CANCELLED')
        valid = false; timers.clearTimeout(deadline)
        if (activePass?.cancel === cancel) { activePass = undefined; delete syncState().activity }
        const keepCompleted = (pausedDav || persistAfterTimeout) && (activeManualRequest() || readTicket) && verifiedSources.size > 0
        if ((persistAfterTimeout || partialRevocation || pausedDav && publishedDav || keepCompleted) && epoch === generation && account === active) {
          const current = () => !disposed && epoch===generation && account===active && calendarHistoryDays===state.calendarHistoryDays
          const saving = revocationCleanup.then(() => saveCache(active,epoch,false,current)).catch(()=>false)
          if (keepCompleted && await saving && current()) {
            await confirmManualSources(verifiedSources)
            // A cancellation can acknowledge durable work for this exact
            // ticket only. It never certifies live permissions or a DAV token.
            if(readTicket&&current())await native.confirmSourceReads({accountName:active.name,sources:[...verifiedSources],readTicket,ticketOnly:true}).catch(()=>{})
          }
        }
      }
      return snapshot()
    })()
    refreshPending = operation
    try { await operation } finally {
      if (refreshPending === operation) refreshPending = null
      const remainingDav = firstDavSources.filter(source => {
        const status = state.statuses.find(candidate => candidate.source === source)
        return (pausedDav && !finishedSources.has(source) || timedOutDav.includes(source) && status?.errorCode === 'TIMEOUT') &&
          !status?.permissionDenied && !status?.revokedCollectionIds?.length
      })
      const canContinue = !disposed && !loginPaused() && epoch === generation && active === account &&
        readGeneration + (pausedDav ? 1 : 0) === sourceReadGeneration && calendarHistoryDays === state.calendarHistoryDays &&
        !state.connection.reconnectRequired && !state.connection.recoveryOnly
      if (canContinue && !activeManualRequest()?.suspended && remainingDav.length && davRetry.remaining > 0 && (davProgress?.downloaded > 0 || davProgress?.verified > davRetry.verified)) {
        clearDavContinuation()
        davContinuation = {account:active,epoch,history:calendarHistoryDays,sources:remainingDav,
          progress:{remaining:davRetry.remaining-1,verified:Math.max(davRetry.verified,davProgress.verified)}}
      }
      scheduleDavContinuation()
      if (epoch === generation && account === active) {emitSync(); emit()}
      if (requestedSources.size && appActive && epoch === generation && account === active) {
        const queued = [...requestedSources]; requestedSources.clear()
        const isCurrent = () => appActive && epoch === generation && account === active && readGeneration === sourceReadGeneration
        void gate.run(() => refresh(queued, {isCurrent,trigger})).catch(() => {})
      }
    }
    return snapshot()
  }
  function requireLive(allowWhileRestoring = false) {
    if (acknowledgedEdits?.invalid) throw problem('Saved native edits need recovery before another edit can be made. Existing files are preserved.', 'CACHE_UNREADABLE')
    if (!acknowledgedReady && nativeRecoveryIssue) throw problem('Saved native edits are still being checked. Refresh sources to retry.', nativeRecoveryIssue)
    if ((syncState().restoring && !allowWhileRestoring) || !writableSession() || !hostAvailable || !client || !state.connection.connected) throw problem('Connect and refresh Nextcloud first. Saved items remain read-only until verified.', 'UNAVAILABLE')
  }
  function requireSource(source, allowWhileRestoring) {
    requireLive(allowWhileRestoring)
    if (!nativeWriteSources.has(source)) throw problem('Verify this Nextcloud source before editing. Saved items remain read-only until its permissions are checked.', 'UNAVAILABLE')
  }
  function currentRecord(id, source, writable = true) {
    boundedString(id, 'Record id', 2048)
    if (writable) requireSource(source); else requireLive()
    const canonical = resolveId(id)
    const record = state.records.find(item => item.id === canonical && (!source || item.source === source))
    if (!record) throw problem('That record is no longer available. Refresh and try again.', 'UNAVAILABLE')
    if (writable && record.readonly) throw problem('This record is read-only in NextGlance.', 'PERMISSION')
    if (writable && durable.hasPendingRecord(record)) throw problem('This item has a pending edit. Wait for it to sync or review it before making this change.','CONFLICT')
    if (writable) currentCollection(record.collectionId, record.source)
    return record
  }
  function currentCollection(id, source, allowWhileRestoring) {
    requireSource(source, allowWhileRestoring); boundedString(id, 'Source collection', 2048)
    const collection = state.collections.find(item => item.id === id && item.source === source)
    if (!collection || collection.readonly) throw problem('Choose an available writable Nextcloud source.', 'PERMISSION')
    return collection
  }
  function assertContext(context) {
    if (context.epoch !== generation || account !== context.active) throw problem('The selected Nextcloud account changed. This result belongs to its original account.', 'CANCELLED')
  }
  async function deniedAuthentication(context, error) {
    if (expiredAuthorization(context, error)) return
    if (error?.code !== 'AUTH' || context.epoch !== generation || account !== context.active) return
    cancelSourceReads('AUTH')
    const epoch = ++generation; refreshPending = null; clearCloudTimer()
    authorized = false; nativeWriteSources.clear(); syncState().plannerSyncing = false; emitSync()
    deferredEntry = false; pendingOnline = false
    state.records = []; state.collections = []; client = null
    state.connection = {...state.connection, connected: false, reconnectRequired: true, restoreError: 'Nextcloud access was revoked. Sign in again to reconnect.'}
    state.statuses = state.statuses.map(status => ({...status, state: 'error', permissionDenied: true, count: 0, message: 'Nextcloud denied access.'}))
    acceptAppearance(undefined, context.active, epoch)
    try { await purgeCache(context.active); await saveCache(context.active, epoch) }
    catch { if (epoch === generation) state.storage.message = 'Access was revoked, but the offline cache could not be cleared on this device.' }
    finally { emit() }
  }
  function nativeOperation(operation, work, detailId) {
    const creationSource = operation === 'createTask' ? 'tasks' : operation === 'createEvent' || operation === 'createLinkedEvent' ? 'calendar' : undefined
    const queuedAt = creationSource && diagnostics.summary().recording ? performanceNow() : undefined
    return gate.run(() => {
      const pending = mutationQueue.then(async () => {
        if (queuedAt !== undefined) diagnostics.record({kind:'source',source:creationSource,stage:'mutation-queue',durationMs:performanceNow()-queuedAt,success:true})
        await initialize()
        if (operation && (!hostAvailable || capabilities.nativeEdits !== 'notes-dates-scheduling')) return unavailable()
        if (loadIndexedArchive && operation!=='createEvent') {
          const deleting=['deleteTask','deleteEvent','deleteNote','archiveCard'].includes(operation)
          if (detailId && (!deleting || !syncState().restoring && state.records.some(row=>row.id===detailId))) await api.readSavedRecordDetails({id:detailId})
          else await loadIndexedArchive()
        }
        requireLive(operation === 'createEvent' && earlyCalendarCreation())
        const context = {active: account, epoch: generation, client}
        try { return await work(context) }
        catch (error) {
          const denied = error?.nativePermissionDenied
          if (context.epoch === generation && context.active === account && error?.code === 'PERMISSION' && denied && sources.includes(denied.source) && typeof denied.collectionId === 'string' && state.collections.some(collection => collection.id === denied.collectionId && collection.source === denied.source)) {
            // An older inventory may still be scanning bodies. It must not
            // recertify permissions after the targeted server check disproves it.
            cancelSourceReads('PERMISSION')
            const target = state.collections.find(collection => collection.id === denied.collectionId && collection.source === denied.source)
            const affected = new Set()
            state.collections = state.collections.map(collection => {
              const sameTarget = collection.id === target.id && collection.source === target.source
              const sameDavCollection = ['tasks','calendar'].includes(target.source) && ['tasks','calendar'].includes(collection.source) && target.remote?.href && collection.remote?.href === target.remote.href
              if (!sameTarget && !sameDavCollection) return collection
              affected.add(collection.source); return {...collection, readonly:true}
            })
            for (const source of affected) if (!state.collections.some(collection => collection.source === source && !collection.readonly)) nativeWriteSources.delete(source)
            state.statuses = state.statuses.map(status => affected.has(status.source) ? {...status, state:'error',errorCode:'PERMISSION',errorStage:'source-read',message:'A Nextcloud destination became read-only. Refresh to check its permissions; other writable destinations remain available.'} : status)
            emit()
          }
          await deniedAuthentication(context, error); throw error
        }
      })
      mutationQueue = pending.catch(() => {})
      return pending
    })
  }
  async function saveLocalWorkspace(workspace, revision) {
    if (!metadata || !state.metadata.ready) throw problem('Load your saved Spaces before changing planner links.', 'METADATA_NOT_READY')
    const store = metadata, epoch = generation, active = account
    await adoptBackgroundPlanner()
    await store.saveWorkspace(workspace, revision, state.records)
    if (epoch !== generation || metadata !== store) throw problem('The selected Nextcloud account changed.', 'CANCELLED')
    state = {...state, ...store.getState()}
    queueLaunch(account, epoch)
    await armPlannerUpload(store, active, epoch)
    scheduleCloudSync(); emit()
  }
  async function adoptRecord(record, context, previous, verifiedCollection, {tagOnly = false, deferMetadata = false, pendingId = undefined} = {}) {
    assertContext(context)
    if (state.statuses.some(status => status.source === record.source && (status.permissionDenied || status.revokedCollectionIds?.includes(record.collectionId)))) throw problem('Nextcloud access to this source changed. Refresh before editing again.', 'PERMISSION')
    const key = nativeKey(record), previousId = previous && resolveId(previous.id)
    const old = previous ? state.records.find(item => item.id === previousId) : state.records.find(item => nativeKey(item) === key)
    const updated = {...record, ...(old ? {id: old.id} : {})}
    // An exact category edit can keep the current planner projection if it
    // changes neither identity/aliases nor any native relationship references.
    const priorProjection = lastReconciliation
    const keepProjection = tagOnly && old?.identity?.key && record.identity?.key === old.identity.key &&
      record.identity.locator === old.identity.locator && record.identity.source === old.identity.source && record.collectionId === old.collectionId &&
      (record.identity.aliases || []).every(alias => old.identity.aliases?.includes(alias)) &&
      ['nativeDependencies','nativeDependents','nativeRelatedIds'].every(field => JSON.stringify(old[field]) === JSON.stringify(record[field])) &&
      priorProjection?.records === state.records && priorProjection.revision === state.revision && priorProjection.store === metadata
    if (keepProjection) updated.identity = old.identity
    const collections = [...state.collections]
    if(verifiedCollection){
      const index=collections.findIndex(item=>item.id===updated.collectionId&&item.source===updated.source)
      if(index<0||!validCollection(verifiedCollection)||verifiedCollection.id!==collections[index].id||verifiedCollection.source!==collections[index].source||verifiedCollection.remote?.href!==collections[index].remote?.href)throw problem('The acknowledged calendar belongs to another source. Refresh before editing again.','SECURITY')
      collections[index]=verifiedCollection
    }
    if (updated.source === 'notes' && !collections.some(item => item.id === updated.collectionId)) collections.push({id: updated.collectionId, source: 'notes', title: updated.collectionTitle, remote: {category: updated.remote?.category || ''}})
    if (!keepProjection) lastReconciliation = undefined
    // Update a known stable row in place in the ordering, without sending
    // the UI a complete new order for a one-item edit.
    const replace=old && nativeKey(old)===key
    let records = replace ? state.records.map(item=>item===old?updated:item) :
      state.records.filter(item => nativeKey(item) !== key && item.id !== updated.id)
    const changedKeys = new Set([key])
    if (previous?.eventSeries) records = records.map(item => {
      const sibling = item===updated ? item : adoptCalendarSeriesEdit(item, previous, updated)
      if (sibling !== item) changedKeys.add(nativeKey(sibling))
      return sibling
    })
    const before = state
    // Install the verified native record and its temporary ID in one state
    // change. An observer may run while reconciliation or persistence awaits.
    state = {...state, collections, records: replace ? records : [...records, updated],
      ...(pendingId?{recordIdAliases:{...state.recordIdAliases,[pendingId]:updated.id}}:{})}
    if (deferMetadata && ['tasks','calendar'].includes(updated.source)) rebaseCalendarRecord?.(before,updated)
    for (const changed of changedKeys) sourceEdits.set(changed, (sourceEdits.get(changed) || 0) + 1)
    if (keepProjection) lastReconciliation = {...priorProjection,records:state.records}
    else if (metadata && !deferMetadata) await reconcileMetadata(metadata, context.active, context.epoch)
    assertContext(context)
    state.statuses = state.statuses.map(status => indexedLaunchActive
      ? status.source===updated.source && !old && !previous ? {...status,count:(status.count||0)+1} : status
      : {...status,count:state.records.filter(item=>item.source===status.source).length})
    const stored = state.records.find(item => nativeKey(item) === key) || updated
    const collection = state.collections.find(item => item.id === stored.collectionId && item.source === stored.source)
    const acknowledgement = changedKeys.size > 1 ? state.records.filter(item => changedKeys.has(nativeKey(item))) : [stored]
    await persistAcknowledged(acknowledgement, collection, context)
    assertContext(context); emit()
    if (metadata && deferMetadata) {
      const store = metadata
      void metadataRestorePending.then(async () => {
        if (metadata === store && state.metadata.ready && await reconcileMetadata(store,context.active,context.epoch)) emit()
      }).catch(() => {})
    }
    return state.records.find(item => nativeKey(item) === key) || updated
  }
  async function persistAcknowledged(records, collection, context, deleted = false) {
    const edits = acknowledgedEdits
    const current = () => !disposed && context.epoch === generation && account === context.active && edits === acknowledgedEdits
    await acknowledge(async () => {
      assertContext(context)
      if (!current()) throw problem('The saved source changed while this edit was confirmed.', 'CANCELLED')
      // A compact edit acknowledgement can commit while a large source archive
      // is streaming. An older archive watermark leaves this overlay intact.
      acknowledgedSequence = await edits.saveBatch(records,collection,acknowledgedSequence,{isCurrent:current,deleted,withFold:disk,fold:async sequence=>{
        if (!current()) throw problem('The saved source changed while this edit was confirmed.', 'CANCELLED')
        if (indexedLaunchActive || deferredSourceTransfer) throw problem('Wait for saved source details before folding acknowledged edits.','METADATA_NOT_READY')
        const next=archiveValue(context.active,sequence),value=compactArchive(next)
        sourceArchiveFingerprint=await persistSourceArchive(context.active,value,current)
        durableArchive=next
      }})
    })
    if (indexedView) void disk(()=>indexedView.patch(context.active,records,{deleted,isCurrent:current})).catch(()=>false).then(indexed=>{
      if (!current()) return
      if (indexed) widgetPublisher?.schedule()
      else queueLaunch(context.active,context.epoch)
    })
    else queueLaunch(context.active,context.epoch)
  }
  async function adoptRemoval(result, record, collection, context) {
    assertContext(context)
    if ((record.source==='deck'?result?.archived:result?.deleted) !== true) throw problem('Nextcloud did not confirm this change. Refresh before retrying.', 'NEXTCLOUD')
    const before = state.records
    const after = record.source==='calendar' ? afterEventDeletion(before,record,result) :
      before.filter(item=>item.id!==record.id && nativeKey(item)!==nativeKey(record))
    // A one-occurrence delete replaces the shared resource. Record the
    // reviewed tombstone and surviving siblings in one recovery transaction.
    const removed = new Set(), changes = []
    if (record.eventSeries) {
      const byId = new Map(after.map(item=>[item.id,item]))
      for (const item of before) {
        if (byId.get(item.id)===item) continue
        if (!byId.has(item.id)) removed.add(item.id)
        changes.push(byId.get(item.id) || item)
      }
      // The selected occurrence itself can also have a newer server
      // version by the time the earlier deletion is acknowledged.
      if (!byId.has(record.id) && !removed.has(record.id)) {
        removed.add(record.id)
        changes.push(record)
      }
      if (!changes.length) return snapshot()
    } else {
      removed.add(record.id)
      changes.push(record)
    }
    cancelSourceReads()
    state.records = after
    if (state.recordIdAliases) state.recordIdAliases = Object.fromEntries(
      Object.entries(state.recordIdAliases).filter(([,target]) => !removed.has(target)))
    lastReconciliation = undefined
    state.statuses = state.statuses.map(status => status.source===record.source ?
      {...status, count: Math.max(0,(status.count ?? before.filter(item=>item.source===record.source).length)-removed.size)} : status)
    try { await persistAcknowledged(changes, collection, context, removed) }
    catch {
      assertContext(context)
      const message = `The ${record.kind} was ${record.source==='deck'?'archived':'deleted'} in Nextcloud, but recovery data could not be saved. Refresh before retrying.`
      state.storage = {...state.storage, syncStatus: 'error', errorCode: 'CACHE_WRITE', errorStage: 'local-cache', message}
      emit()
      throw problem(message, 'CACHE_WRITE')
    }
    assertContext(context)
    emit()
    return snapshot()
  }
  async function commitRecord(record, saved, context, options) {
    const collection = state.collections.find(item => item.id === record.collectionId && item.source === record.source)
    const updated = await context.client.savedRecord(record, collection, saved)
    await adoptRecord(updated, context, record, saved?.verifiedCollection, options)
    return snapshot()
  }
  async function adoptCreated(source, saved, collection, context, options) {
    try {
      const stage = (name, work) => ['calendar','tasks'].includes(source) ? measure({kind:'source',source,stage:name},work) : work()
      const confirm = () => context.client.createdRecord(source, saved, collection)
      const {creationWarning, ...record} = await stage('confirmation', confirm)
      const adopt = () => adoptRecord(record, context, undefined, saved?.verifiedCollection, options)
      const created = await stage('local-adopt', adopt)
      const currentId = state.records.find(item => nativeKey(item) === nativeKey(created))?.id ?? created.id
      return {...snapshot(), createdRecordId: currentId, ...(creationWarning || saved?.warning ? {creationWarning: creationWarning || saved.warning} : {})}
    } catch (error) {
      throw problem('The item was created in Nextcloud, but its local details could not be saved. Refresh this source before creating another item.', error.code === 'CANCELLED' ? 'CANCELLED' : 'CREATED_NOT_ADOPTED')
    }
  }
  async function adoptDurableReceipt(row, context) {
    assertContext(context)
    const early = indexedView && ['createTask','createEvent'].includes(row.entry.operation) && (syncState().restoring || indexedLaunchActive) &&
      (generalDurableAdmission() || earlyCapture() && state.collections.some(item=>item.id===row.entry.collection.id && item.source===row.entry.collection.source && captureDestination(item)))
    if (!acknowledgedReady||syncState().restoring&&!early||acknowledgedEdits?.invalid) return false
    const result=verifiedDurableOutcome(row,state)
    if (!result) return false
    const {record,alreadyCurrent,previous,collection,tempId}=result
    const denied=state.statuses.some(status=>status.source===record.source&&(status.permissionDenied||status.revokedCollectionIds?.includes(record.collectionId)))
    if (denied) return true
    if(result.deleted){
      // Adopt the confirmed deletion before retiring its queue overlay.
      // Do not erase a replacement discovered after the native operation.
      const visible=state.records.find(item=>nativeKey(item)===nativeKey(record) ||
        !item.identity?.key && item.source===record.source && item.collectionId===record.collectionId && item.id===record.id)
      if(visible && (visible.remote && (visible.remote.uid!==record.remote.uid || visible.remote.href!==record.remote.href) ||
         visible.etag!==record.etag && visible.etag!==previous.etag)){
        const current=()=>!disposed && account===context.active && context.epoch===generation &&
          state.records.includes(visible) && !sourceDenied(state.statuses,record.source,record.collectionId)
        const replacement=visible.remote?.raw?visible:indexedLaunchActive && await indexedView.readDetail(account,visible,current)
        if(!current() || !replacement?.remote?.raw)return false
        await persistAcknowledged([replacement],collection,context)
      }else if(visible)await adoptRemoval({deleted:true},record,collection,context)
      else {
        cancelSourceReads()
        await persistAcknowledged([record],collection,context,new Set([record.id]))
      }
      return true
    }
    const canApplyCollection=collection&&state.collections.some(item=>item.id===collection.id&&item.source===collection.source)
    if (alreadyCurrent) {
      const confirmed=state.records.find(item=>nativeKey(item)===nativeKey(record))
      if(!confirmed)return false
      if(tempId)state={...state,recordIdAliases:{...state.recordIdAliases,[tempId]:confirmed.id}}
      const confirmedCollection=state.collections.find(item=>item.id===confirmed.collectionId&&item.source===confirmed.source)
      // The same version may be visible after an earlier failed local write.
      // Confirm its durable overlay before consuming the only upload receipt.
      await persistAcknowledged([confirmed],confirmedCollection,context)
    } else await adoptRecord(record,context,previous,canApplyCollection?collection:undefined,{deferMetadata:early,pendingId:tempId})
    if(row.entry.checklist){
      // The queue confirmed the server's property, dependency and identity.
      // Reconcile that server publication once for the burst of acknowledgements.
      ++checklistPublication
      lastCleanPlannerSync = -Infinity
      scheduleCloudSync()
    }
    return true
  }
  function eventRecord(id, operation) {
    const record = currentRecord(id, 'calendar', false)
    const collection = currentCollection(record.collectionId, 'calendar')
    if (durable.hasPendingRecord(record)) throw problem('Review the pending edit on this event first.','CONFLICT')
    if (record.kind !== 'event') throw problem('Choose an available Nextcloud event.', 'VALIDATION')
    // Generic invitation writes stay locked. Explicit operations use protocol
    // evidence here and independently revalidate native authority before PUT.
    const selector = operation === 'updateEvent' ? eventEditOperation : operation === 'deleteEvent' ? eventDeleteOperation : eventRespondOperation
    if (selector(record,[collection]) !== operation) throw problem('This event action is unavailable. Open the event in Nextcloud for its current permissions.', 'PERMISSION')
    return {record, collection}
  }
  async function rememberTags(record, result, context) {
    assertContext(context)
    const canonical = resolveId(record.id)
    const current = state.records.find(item => item.id === canonical)
    if (!current) throw problem('This note is no longer available.', 'UNAVAILABLE')
    if (JSON.stringify(current.fileTags) === JSON.stringify(result.tags)) return result
    const updated = {...current, fileTags: result.tags, tagDetails: result.tags, tags: [...new Set([...(current.favorite ? ['Favorite'] : []), ...result.tags.map(tag => tag.title)])]}
    lastReconciliation = undefined
    state.records = state.records.map(item => item.id === current.id ? updated : item)
    const key = nativeKey(current)
    noteTagEdits.set(key, (noteTagEdits.get(key) || 0) + 1)
    await persistAcknowledged([updated],state.collections.find(item=>item.id===updated.collectionId),context)
    assertContext(context); emit()
    return result
  }
  async function rememberAttachments(record,result,context,refreshCard=false){
    assertContext(context)
    const {card, ...publicResult} = result
    let current=state.records.find(item=>nativeKey(item)===nativeKey(record))
    if(!current)throw problem('This card is no longer available.','UNAVAILABLE')
    if(refreshCard||card){current=await context.client.savedRecord(current,state.collections.find(item=>item.id===current.collectionId),card||{});assertContext(context)}
    const fileIds=[...new Set(publicResult.attachments.map(item=>item.fileId).filter(Boolean).map(String))]
    if(refreshCard||card||JSON.stringify(current.attachmentFileIds||[])!==JSON.stringify(fileIds))await adoptRecord({...current,attachmentFileIds:fileIds},context,current)
    return publicResult
  }
  let deckUploadSelection
  const attachmentStage = (stage, work, outcome) => measure({kind:'source',source:'deck',stage},work,outcome)
  const chooseDeckAttachment = input => gate.observe(async () => {
    await initialize(); inputObject(input)
    if (!hostAvailable || capabilities.nativeEdits !== 'notes-dates-scheduling') return unavailable()
    const record = currentRecord(input.id,'deck'), context = {active:account,epoch:generation,client}
    const picked = await attachmentStage('attachment-picker', () => native.chooseAttachment({accountName:context.active.name}), value => ({success:true,count:value.cancelled?0:1}))
    assertContext(context)
    if (picked.cancelled) {
      const {attachments} = await context.client.readDeckAttachments(record,{cached:true}).catch(() => ({attachments:[]}))
      assertContext(context)
      return {attachments,cancelled:true}
    }
    deckUploadSelection = {token:picked.token,key:nativeKey(record),context}
    return {cancelled:false}
  })
  const finishDeckAttachment = input => nativeOperation('uploadDeckAttachment', async context => {
    inputObject(input)
    const record = currentRecord(input.id,'deck'), selection = deckUploadSelection
    if (!selection || selection.key !== nativeKey(record)) throw problem('Choose the attachment again.','CANCELLED')
    assertContext(selection.context)
    deckUploadSelection = undefined
    await context.client.assertDeckAttachmentWritable(record); assertContext(context)
    const saved = await attachmentStage('attachment-upload', async () => {
      try {
        return await native.uploadAttachment({accountName:context.active.name,token:selection.token,boardId:record.remote.boardId,stackId:record.remote.stackId,cardId:record.remote.nativeId})
      } catch (error) {
        if (!['TIMEOUT','NETWORK','FILES_TRANSPORT'].includes(error?.code)) throw error
        throw problem('Deck did not confirm the upload. Refresh attachments before choosing the file again.',error.code)
      }
    })
    assertContext(context)
    const result = await attachmentStage('attachment-verify', async () => {
      const verified = await context.client.readDeckAttachmentState(record,{checkActive:()=>assertContext(context)})
      if (saved?.uploaded !== true || !verified.attachments.some(item=>item.type==='file'&&item.id===saved.attachmentId))
        throw problem('Deck did not confirm the uploaded file. Refresh attachments before choosing the file again.','UNAVAILABLE')
      return verified
    })
    return attachmentStage('attachment-adopt', () => rememberAttachments(record,result,context,true))
  })
  const boundedLocal = async (operation, message) => {
    let timer
    try {return await Promise.race([operation, new Promise((_, reject) => {timer = timers.setTimeout(() => reject(problem(message, 'TIMEOUT')), 10_000); timer?.unref?.()})])}
    finally {timers.clearTimeout(timer)}
  }
  async function configureBackground(active, epoch, settings = syncState().settings) {
    if (!isNative || typeof native.configureSync !== 'function') {
      syncState().background = {supported: false, scheduled: false}; return
    }
    try {
      const result = await boundedLocal(native.configureSync({accountName: active.name, settings: normalizeSyncSettings(settings)}), 'Android background scheduling timed out.')
      if (epoch === generation && account === active) {
        syncState().background = result.background
        lastBackgroundConfiguration = now()
      }
    } catch {
      if (epoch === generation && account === active) syncState().background = {supported: true, scheduled: false, error: 'Android could not schedule background checks. Retry in Settings.'}
    }
    emitSync()
  }
  function dueSources(scheduling) {
    const settings=syncState().settings,selected=dueSyncSources(settings,state.statuses,lastAttempts,now(),scheduling)
    const last=lastAttempts.caldav
    if(!indexedLaunchActive&&settings.caldavMinutes>0&&completedCalendarHistory!==state.calendarHistoryDays&&(!Number.isFinite(last)||last>now()||now()-last>=settings.caldavMinutes*60_000)&&!selected.includes('calendar'))selected.push('calendar')
    return selected
  }
  async function adoptBackgroundPlanner(isCurrent = () => true, stopped) {
    if (plannerAdoption) return plannerAdoption
    const store = metadata, active = account, epoch = generation
    if (!backgroundPlannerPending || !store?.adoptSaved || !state.metadata.ready) return
    const current = () => !disposed && appActive && account === active && metadata === store && generation === epoch && isCurrent()
    if (!current()) return
    const pending = plannerAdoption = (async () => {
      let valid = true
      try {
        const changed = await boundedLocal(store.adoptSaved({isCurrent:()=>valid&&current(),stopped}),'Checking saved planner updates timed out.')
        if (!current()) return
        backgroundPlannerPending = false
        if (!changed) return
        state = {...state,...store.getState()}
        lastReconciliation = undefined
        if (state.storage.syncStatus === 'synced' && state.storage.lastSyncedAt) syncState().plannerVerifiedAt = state.storage.lastSyncedAt
        diagnostics.record({kind:'planner',stage:'finish',success:state.storage.syncStatus==='synced'})
        emitSync(); emit()
      } catch (error) {
        if (error?.code === 'CANCELLED') throw error
        diagnostics.record({kind:'planner',stage:'error',success:false,code:error?.code||'CACHE_UNREADABLE'})
        throw error
      } finally { valid = false }
    })()
    try { return await pending } finally { if (plannerAdoption === pending) plannerAdoption = undefined }
  }
  async function checkBackgroundPlanner(isCurrent, stopped) {
    try { await adoptBackgroundPlanner(isCurrent, stopped) }
    catch (error) { if (error?.code === 'CANCELLED') throw error }
  }
  async function adoptBackgroundRead(isCurrent, preserveVerified) {
    if (!backgroundReadPending || typeof cache.loadChanged !== 'function' || typeof native.getSavedAccount !== 'function') return
    if (!indexedView) backgroundReadPending = false
    const active=account, epoch=generation, watermark=acknowledgedSequence, history=state.calendarHistoryDays
    let recordsBefore=state.records
    const current=()=>isCurrent()&&account===active&&epoch===generation&&state.calendarHistoryDays===history&&state.records===recordsBefore&&acknowledgedSequence===watermark&&!acknowledgedEdits?.invalid
    const descriptor=await native.getSavedAccount()
    if (!current()) return
    if (!sameAccount(checkedAccount(descriptor.account),active)) {requireReconnection({active,epoch},'The selected Nextcloud account changed. Reconnect to verify it; saved data is preserved.');return}
    // Native background denial evidence is applied even if the projector could
    // not publish a new archive. It must precede both cached display and access.
    let denied
    try {denied=applyReadDenials({...state},descriptor.readDenials,active.serverUrl)}
    catch(error) {
      nativeWriteSources.clear();++sourceAccessGeneration
      state.storage={...state.storage,syncStatus:'error',errorCode:'CACHE_UNREADABLE',errorStage:'local-cache',message:'Saved source access restrictions could not be read. Cached items are preserved; refresh to verify access before editing.'}
      emit();throw error
    }
    if (descriptor.readDenials?.length) {
      ++sourceAccessGeneration
      for(const entry of descriptor.readDenials)nativeWriteSources.delete(entry.source)
      state={...state,records:denied.records,collections:denied.collections,statuses:denied.statuses}
      recordsBefore=state.records
      if (descriptor.readDenials.some(denial => denial.code === 'AUTH')) acceptAppearance(undefined, active, epoch)
      emit()
    }
    const changed=await cache.loadChanged(cacheKey(active),{receipt:Boolean(archiveWriter)})
    if (!current()) return
    if (!changed.changed) {backgroundReadPending=false;return}
    if (!changed.value || (changed.value.acknowledgedSequence||0)!==watermark) return
    const archived=cache.validatedLoads?changed.value:checkedSourceCache(changed.value,cacheKey(active),active.serverUrl)
    let saved=archived
    const savedHistory=calendarHistoryEvidence(saved.calendarHistoryDays)
    if(savedHistory!==history&&savedHistory!==completedCalendarHistory)return
    saved=applyReadDenials(acknowledgedEdits.apply(saved),descriptor.readDenials,active.serverUrl)
    // Reconcile against the current authoritative workspace; never replace it,
    // pending requests or local navigation from a background launch checkpoint.
    const resolved=await metadata.reconcileRecords(saved.records,{isCurrent:current})
    if (!current()) return
    const {records,remap,...metadataState}=resolved
    let statuses=restoreSourceStatuses(saved.statuses.map(afterSourceArchiveRead),records)
    if(preserveVerified)statuses=statuses.map(status=>{
      if(!preserveVerified.has(status.source) || status.permissionDenied || status.revokedCollectionIds?.length)return status
      const live=state.statuses.find(row=>row.source===status.source)
      // Reusing a prior check requires the same saved rows and destinations.
      // A newer background generation alone never confers live authority.
      return live?.state==='connected' && !live.cached && !live.metadataStale && !live.permissionDenied &&
        !live.revokedCollectionIds?.length && sameStoredFamily(saved,state,status.source) ? live : status
    })
    state={...state,...metadataState,records,collections:saved.collections,statuses,recordIdAliases:reconciledAliases(records,remap)}
    noteFullPublication(TIMELINE_SOURCES)
    if(!accountAppearance&&saved.theme)state.theme=saved.theme
    completedCalendarHistory=calendarHistoryEvidence(saved.calendarHistoryDays)
    primeArchivedDav(active,archived,saved)
    durableArchive=archived
    publicLaunchOnly=false
    lastReconciliation=undefined
    changed.confirm?.()
    if(archiveWriter){
      // The background service can replace either slot using the archive protocol.
      // A stale piece map must never be applied to a different generation.
      archiveWriter.restored(changed.raw,changed.revision)
      sourceArchiveFingerprint=changed.revision
    }else sourceArchiveFingerprint=sourceCacheFingerprint(changed.value)
    backgroundReadPending = false
    if (indexedView) {indexedView.reset();queueLaunch(active,epoch)}
    diagnostics.record({kind:'restore',stage:'publication',count:records.length,success:true})
    emit()
  }
  // A tap may join an in-flight check after some families have published.
  // Only a durable verification finishes the request. A scoped read or a
  // cancelled local commit can leave an attempted family unconfirmed.
  async function finishManualCheck(request,selected,stillCurrent) {
    const current=()=>request && activeManualRequest()===request && !disposed && appActive && !loginPaused() &&
      !request.suspended && stillCurrent() && authorized && !state.connection.reconnectRequired && !state.connection.recoveryOnly
    if(!current())return
    if(request.continuation)return request.continuation
    const eligible=()=>selected.filter(source=>{
      if(!request.remaining.has(source))return false
      const status=state.statuses.find(row=>row.source===source)
      return status?.state==='connected' && !status.permissionDenied && !status.revokedCollectionIds?.length &&
        !status.metadataStale && !status.errorCode
    })
    const candidates=eligible()
    if(request.journalFailure || sourceWriteIssue || !acknowledgedReady || acknowledgedEdits?.invalid || !candidates.length)return
    const operation=(async()=>{
      if(typeof cache.loadChanged==='function' && typeof native.getSavedAccount==='function'){
        // A background generation can win between verification and the
        // conditional cache write. Never write over its unadopted baseline.
        backgroundReadPending=true
        let adopting=true
        const verified=new Set(sources.filter(source=>!request.remaining.has(source)))
        try {await boundedLocal(adoptBackgroundRead(()=>adopting&&current(),verified),'Checking saved source updates timed out.')}
        catch(error) {
          diagnostics.record({kind:'restore',stage:'publication',success:false,code:error?.code||'CACHE_UNREADABLE'})
          return
        } finally {adopting=false}
        if(!current()||backgroundReadPending)return
      }
      const missing=eligible().filter(source=>candidates.includes(source))
      if(!missing.length || !current())return
      await refresh(missing,{verified:true,isCurrent:current,trigger:'continuation'})
    })()
    request.continuation=operation
    try {await operation} finally {
      if(request.continuation===operation)request.continuation=undefined
      if(current())emit()
    }
  }
  async function resumeSync(reason) {
    if (!['open', 'resume', 'timer', 'online'].includes(reason)) throw problem('Invalid refresh trigger.', 'VALIDATION')
    await initialize()
    if (disposed || !appActive || loginPaused() || !hostAvailable || !account || state.connection.reconnectRequired || state.connection.recoveryOnly) return snapshot()
    const entering = reason === 'open' || reason === 'resume'
    if (entering||reason==='online') {durable.wake();scheduleDavContinuation();void retryNativeRecovery?.()}
    const newEntry = entering && (isNative ? !Number.isFinite(lastForegroundEntry) : !recentlyChecked(lastForegroundEntry))
    if (resumePending) {
      if (entering && (resumePass?.generation !== sourceReadGeneration || isNative && newEntry)) pendingEntry = true
      if (reason === 'online' && deferredEntry) pendingOnline = true
      return snapshot()
    }
    if (isNative && entering && !newEntry) return snapshot()
    const entryWork = newEntry || reason === 'online' && deferredEntry
    const nativeEntry = isNative && entryWork
    if (newEntry) {
      deferredEntry = true
      if (isNative) lastForegroundEntry = now()
    }
    const active = account, epoch = generation, foregroundGeneration = sourceReadGeneration
    const currentEntry = () => !disposed && appActive && !loginPaused() && epoch === generation && account === active && sourceReadGeneration === foregroundGeneration
    let cancel
    const stopped = new Promise((_, reject) => {cancel = () => reject(problem('Foreground checking was cancelled.', 'CANCELLED'))})
    const pass = resumePass = {cancel, generation: foregroundGeneration}
    if (nativeEntry) {
      pass.activity = {sources:[],stage:'authorization',startedAt:stamp(),lastProgressAt:stamp(),completed:0,message:'Checking connection for source updates.'}
      emitSync()
    }
    const wait = value => Promise.race([value, stopped])
    const restoreReady = (async () => {
      await wait(hydrationPending)
      if (!currentEntry()) return
      if (entering && backgroundReadPending) {
        let adopting = true
        try {await wait(boundedLocal(adoptBackgroundRead(()=>adopting&&currentEntry()),'Checking saved background updates timed out.'))}
        catch (error) {if(error?.code==='CANCELLED')throw error;diagnostics.record({kind:'restore',stage:'publication',success:false,code:error?.code||'CACHE_UNREADABLE'})}
        finally {adopting = false}
      }
    })()
    void restoreReady.catch(() => {})
    let checkStage = 'network'
    const operation = (async () => {
      try {
        const [settings] = await wait(Promise.all([settingsPending,manualRestore]))
        if (disposed || !currentEntry()) return
        // Restoring the saved job policy is local work. It must not depend on
        // connectivity, a responsive SSO provider or the larger source archive.
        if (entering && (!syncState().background.scheduled || !recentlyChecked(lastBackgroundConfiguration))) void configureBackground(active, epoch, settings)
        if (entering) void wait(metadataRestorePending).then(() => checkBackgroundPlanner(currentEntry, stopped)).catch(() => {})
        if (!currentEntry()) return
        const scheduling={foregroundEntry:nativeEntry,independentAccessSources:typeof client?.readSourceAccess==='function'?independentAccessSources:[]}
        const restoring = syncState().restoring
        const due = restoring ? dueSyncSources(settings,state.statuses,lastAttempts,now(),scheduling) : dueSources(scheduling)
        const pendingPlanner = state.storage.syncStatus === 'pending' && (entering || reason === 'online')
        if (entering) diagnostics.record({kind:'restore',stage:'lifecycle-resume',count:due.length,completed:Number(entryWork || pendingPlanner || due.length > 0)})
        if (!entryWork && !due.length && !pendingPlanner && !activeManualRequest()?.suspended) return
        const network = await wait(boundedLocal(networkStatus(), 'Network availability could not be checked.'))
        const policy = syncState().restoring ? settings : syncState().settings
        if (!currentEntry()) return
        const waitingForWifi = network.connected && policy.wifiOnly && network.connectionType !== 'wifi'
        if (nativeEntry && waitingForWifi) syncState().waitingForWifi = true
        else if (!waitingForWifi) delete syncState().waitingForWifi
        if (!network.connected || waitingForWifi) return
        checkStage = 'authorization'
        pass.activity = {sources: [], stage: 'authorization', startedAt: stamp(), lastProgressAt: stamp(), completed: 0, message: 'Checking Nextcloud authorization.'}
        emitSync()
        const verified = await wait(verifyAuthorization(currentEntry))
        if (!verified || !currentEntry()) return
        // Persist before the heavier private archive restore. The user can
        // leave as soon as the saved screen appears, including widget launches.
        const entryRead=nativeEntry && !refreshPending && typeof native.beginSourceReads==='function'
          ? rememberRead(active,due,settings) : undefined
        if (nativeEntry) pass.activity = {...pass.activity,stage:'discovery',sources:due,lastProgressAt:stamp(),message:'Checking selected Nextcloud sources.'}
        else delete pass.activity
        delete syncState().foregroundError; emitSync()
        if (entryWork || pendingPlanner) void gate.run(() => currentEntry() ? syncMetadata({automatic: true}) : undefined).catch(() => {})
        const earlyDue = (syncState().restoring || indexedLaunchActive) && entryWork ? dueSyncSources(settings,state.statuses,lastAttempts,now(),{...scheduling,foregroundEntry:false}) : undefined
        const earlySources = earlyDue ? scheduling.independentAccessSources.filter(source => (indexedLaunchActive || source === 'calendar' || !earlyDue.includes(source)) && !activePass?.sources.includes(source)) : []
        const accessChecks = []
        const checkAccess = (sources, ready) => {
          if (sources.length) accessChecks.push(gate.run(() => verifySourceAccess(sources,currentEntry,stopped,ready)).catch(error => {
            if(currentEntry()&&error?.code!=='CANCELLED')diagnostics.record({kind:'source',stage:'discovery',code:error?.code||'UNKNOWN',success:false})
          }))
        }
        checkAccess(earlySources,restoreReady)
        await restoreReady
        if (!currentEntry()) return
        // A cancelled foreground request may still be committing families
        // which finished before Android suspended it. Join that commit first.
        if ((nativeEntry || activeManualRequest()?.suspended) && refreshPending) await wait(refreshPending)
        if (!currentEntry()) return
        const interrupted = activeManualRequest()
        const dueNow = dueSources(scheduling)
        const selected = nativeEntry
          ? sources.filter(source => !foregroundVerifiedSources.has(source) && (dueNow.includes(source) || interrupted?.suspended && interrupted.remaining.has(source)))
          : interrupted?.suspended ? [...interrupted.remaining] : dueNow
        if (interrupted?.suspended) interrupted.suspended=false
        if (entryWork) {deferredEntry = false; pendingOnline = false}
        const accessSources = entryWork ? scheduling.independentAccessSources.filter(source => !earlySources.includes(source) && !selected.includes(source) && !(nativeEntry && foregroundVerifiedSources.has(source)) && !activePass?.sources.includes(source)) : []
        checkAccess(accessSources)
        const reading = selected.length ? gate.run(async () => {
          await refresh(selected, {verified: true, isCurrent: currentEntry,trigger:reason,foregroundEntry:nativeEntry,entryRead})
          if(interrupted && !interrupted.running)await finishManualCheck(interrupted,selected,currentEntry)
        }) : undefined
        const checkedAccess = Promise.all(accessChecks).then(() => {
          // Bulk reads already track their own attempts and can outlive entry checks.
          if (entryWork && currentEntry()) lastForegroundEntry = now()
        })
        await wait(Promise.all([checkedAccess, reading]))
      } catch (error) {
        if (epoch !== generation || account !== active || !appActive || error?.code === 'CANCELLED') return
        if (expiredAuthorization({active, epoch}, error)) return
        syncState().foregroundError = error?.code === 'TIMEOUT' ? `${checkStage === 'authorization' ? 'Nextcloud authorization' : 'Network availability'} check timed out. Retry when connected; saved data is preserved.` : 'Nextcloud could not be checked. Retry or reconnect in Settings.'
      } finally {
        if (resumePass === pass) resumePass = undefined
        if (epoch === generation && account === active) emitSync()
      }
    })()
    resumePending = operation
    void operation.finally(() => {
      if (resumePending === operation) resumePending = undefined
      if (pendingEntry && appActive && !disposed) {pendingEntry = false; void resumeSync('resume').catch(() => {})}
      else if (pendingOnline && currentEntry() && !disposed) {
        pendingOnline = false
        if (deferredEntry) void resumeSync('online').catch(() => {})
      }
    }).catch(() => {})
    return snapshot()
  }
  const refreshManually = () => gate.run(async () => {
    await initialize(); durable.wake()
    if (syncState().waitingForWifi) {delete syncState().waitingForWifi; emitSync()}
    const recoveringNativeEdits = retryNativeRecovery?.()
    await hydrationPending
    await Promise.all([retrySavedSources?.(),recoveringNativeEdits])
    if (!isNative || state.connection.authorizationMethod!=='direct' || !account) return refresh()
    await manualRestore
    const request = activeManualRequest() || {account,epoch:generation,history:state.calendarHistoryDays,remaining:new Set(sources),
      previousSync:new Map(state.statuses.map(status=>[status.source,status.lastSyncedAt])),suspended:false,running:null}
    manualRequest=request
    if (request.running) {await request.running;return snapshot()}
    if (request.continuation) {await request.continuation;return snapshot()}
    request.journalFailure=false
    request.suspended=!appActive
    const foreground = sourceReadGeneration
    const current = () => appActive && foreground===sourceReadGeneration && activeManualRequest()===request
    const run = (async()=>{
      const joined = refreshPending, pass = activePass?.generation===foreground ? activePass : undefined
      // Commit the request before an upload-free network read can be lost to
      // process death. Replaying a read after an uncertain local commit is safe.
      await persistManual(request)
      if (joined) await joined
      // The tap can arrive after this pass certified its data but while the
      // native handoff is still completing. Credit that exact commit once.
      if (pass?.committed.length && current()) await confirmManualSources(pass.committed)
      if (current()) {
        const missing = [...request.remaining].filter(source=>!pass?.sources.includes(source))
        if (missing.length) await refresh(missing,{isCurrent:current})
        await finishManualCheck(request,sources,current)
      }
    })()
    request.running=run
    try {await run} finally {
      if(request.running===run)request.running=null
      if(current())emit()
    }
    return snapshot()
  })
  const withCalendarScope = (input, run) => gate.observe(async () => {
    const scope = normalizeTimelineScope(input)
    if (!scope) throw problem('Choose a valid Calendar period.', 'VALIDATION')
    await initialize()
    const active = account, epoch = generation, readingClient = client, reads = sourceReadGeneration
    const current = () => !disposed && appActive && !loginPaused() && authorized && active === account && epoch === generation &&
      readingClient === client && reads === sourceReadGeneration && !state.connection.reconnectRequired && !state.connection.recoveryOnly
    if (!readingClient || !current()) throw problem('Connect to Nextcloud to load Calendar dates.', 'UNAVAILABLE')
    const key = JSON.stringify(scope)
    const previous = scopedReads.get(key)
    if (previous?.current()) return previous.operation
    const operation = run(scope, {active,epoch,client:readingClient,current})
    const tracked = {current,operation}
    scopedReads.set(key, tracked)
    try { return await operation } finally { if (scopedReads.get(key) === tracked) scopedReads.delete(key) }
  })
  const loadCalendarWindow = input => withCalendarScope(input, async (scope, context) => {
    if (typeof context.client.readTimeline !== 'function') throw problem('This source cannot load the selected Calendar dates.', 'UNAVAILABLE')
    const ticket = ++scopedReadGeneration
    const current = () => context.current() && scopedReadGeneration === ticket
    for (let attempt = 0; attempt < 2; attempt++) {
      const full = new Map(fullPublications)
      const access = sourceAccessGeneration
      const before = new Map(sourceEdits), tagsBefore = new Map(noteTagEdits), labelsBefore = new Map(collectionLabelEdits)
      const {records,collections,statuses} = await measure({kind:'source',stage:'download',page:'calendar'},
        () => context.client.readTimeline(scope, {isActive:current,sources:['calendar']}), value => ({success:value.statuses.every(status=>status.state==='connected'), count:value.records.length}))
      const result={records,collections,statuses}
      if (!current()) throw problem('The selected Calendar period changed.', 'CANCELLED')
      const refreshed = result.statuses.map(status => status.source)
      if (!refreshed.length) return null
      if (access !== sourceAccessGeneration || refreshed.some(source => full.get(source) !== fullPublications.get(source))) {
        if (attempt === 0) continue
        throw problem('Another sync updated Calendar. Try loading these dates again.', 'CONFLICT')
      }
      const authorization = result.statuses.find(status => status.errorCode === 'AUTH')
      if (authorization) {
        const error = problem('Nextcloud authorization expired while loading Calendar.', 'AUTH')
        await deniedAuthentication(context,error)
        throw error
      }
      const denied = result.statuses.some(status => status.permissionDenied || status.revokedCollectionIds?.length)
      const merged = mergeTimelineRefresh(state,result,scope)
      const retained = mergeEditedRefresh(state,result,before,sourceEdits,tagsBefore,noteTagEdits,refreshed,labelsBefore,collectionLabelEdits,merged)
      if (activePass?.sources.includes('calendar') && refreshed.includes('calendar')) {
        activePass.calendarWindows.push({result,scope})
      }
      for (const source of refreshed) scopedPublications.set(source, (scopedPublications.get(source) || 0) + 1)
      const publicationAccess = ++sourceAccessGeneration
      const accepted = () => current() && sourceAccessGeneration === publicationAccess
      if (denied) for (const status of result.statuses) {
        if (status.permissionDenied || !retained.collections.some(item => item.source === status.source && !item.readonly)) nativeWriteSources.delete(status.source)
      }
      const previous = state
      state = {...state,...retained}
      if (denied || !rebaseCalendarScope?.(previous,result,scope)) ++sourceRestoreRevision
      if (indexedLaunchActive && result.statuses.some(status=>status.source==='calendar'&&status.state==='connected'&&!status.metadataStale)) {
        indexedCalendarCoverage.set(JSON.stringify(scope),{...scope,ids:scope.collectionIds&&new Set(scope.collectionIds)})
        if (indexedCalendarCoverage.size>64) {indexedCalendarCoverage.clear();indexedCalendarReadsBlocked=true}
      }
      lastReconciliation = undefined
      if (denied) await purgeDeniedSources(context.active,result.statuses,previous.collections)
      if (metadata && state.metadata.ready) await reconcileMetadata(metadata, context.active, context.epoch, accepted)
      if (!accepted()) throw problem('The selected Calendar period changed.', 'CANCELLED')
      if (result.statuses.some(status => status.source === 'calendar' && status.state === 'connected' && !status.metadataStale && !status.permissionDenied && !status.revokedCollectionIds?.length)) loadedCalendarWindow = scope
      emit()
      // The renderer adopts the scoped rows first. Normal scan checkpoints and
      // complete-history timestamps still belong to the periodic source pass.
      if (denied) void saveCache(context.active,context.epoch,false,context.current)
      else queueLaunch(context.active,context.epoch)
      if (result.statuses.some(status => status.state !== 'connected' && !status.permissionDenied && !status.revokedCollectionIds?.length)) throw problem('Calendar could not load these dates. Saved items remain available.', 'NEXTCLOUD')
      return true
    }
  })
  const readCalendarWindow = async input => {
    const window = normalizeCalendarWindow(input)
    if (!window) throw problem('Choose a calendar period of at most 120 days.', 'VALIDATION')
    const before = state, connection = state.connection, epochBefore = generation, accessBefore = sourceAccessGeneration
    // A settled swipe can overlap account restoration, access verification or another read.
    // Return the current view in those cases even when these dates are already covered.
    const publishOnly=input.publishOnly===true && listeners.size>0
    const unchanged = () => publishOnly || input.changesOnly === true && state === before && state.connection === connection &&
      generation === epochBefore && sourceAccessGeneration === accessBefore ? null : snapshot()
    await initialize()
    // History metadata belongs to the complete durable generation. Only a
    // bounded part of that generation has crossed into the indexed opening view.
    const activeAtRead=account
    const saved=indexedLaunchActive && await readIndexedCalendarWindow(input,window,true).catch(()=>null)
    if(activeAtRead!==account)return unchanged()
    if (indexedView && !authorized && appActive && account && client && !state.connection.reconnectRequired && !state.connection.recoveryOnly) {
      const active = account, epoch = generation
      const current = () => !disposed && appActive && account===active && generation===epoch && !loginPaused()
      const [network,savedSettings] = await Promise.all([
        boundedLocal(networkStatus(),'Network availability could not be checked.').catch(()=>null),
        settingsPending,
      ])
      const settings = syncState().restoring ? savedSettings : syncState().settings
      if (current() && network?.connected && (!settings?.wifiOnly || network.connectionType==='wifi')) await verifyAuthorization(current)
      if (!current()) return unchanged()
    }
    if (!authorized || !appActive || !account || !client || state.connection.reconnectRequired || state.connection.recoveryOnly) return unchanged()
    const currentAccount = account, epoch = generation
    const advertisedHistory = indexedLaunchActive && syncState().restoring ? (await settingsPending).calendarHistoryDays : state.calendarHistoryDays
    if (account!==currentAccount || generation!==epoch || !appActive || !authorized) return unchanged()
    const seen = state.statuses.find(item => item.source === 'calendar')?.lastSyncedAt
    const anchor = advertisedHistory === completedCalendarHistory && seen && Number.isFinite(Date.parse(seen)) ? Date.parse(seen) : now()
    const normal = davProjectionWindow(anchor,{calendarHistoryDays:advertisedHistory})
    const covers = known => known && known.from <= window.from && known.to >= window.to
    const collectionIds = Array.isArray(input.collectionIds)?input.collectionIds:state.collections.filter(item => item.source === 'calendar').map(item => item.id)
    const sameCollections = !loadedCalendarWindow?.collectionIds || collectionIds.length>0&&collectionIds.every(id=>loadedCalendarWindow.collectionIds.includes(id))
    if (covers(loadedCalendarWindow) && sameCollections || covers(normal) && (!indexedView || completedCalendarHistory === advertisedHistory && seen &&
      (indexedLaunchActive ? saved?.populated && saved.current() : !publicLaunchOnly && !syncState().restoring))) return unchanged()
    if(Array.isArray(input.collectionIds)&&!collectionIds.length)return unchanged()
    const changed = await loadCalendarWindow({...window,collectionIds:collectionIds.length ? collectionIds : null})
    return changed && !publishOnly?snapshot():unchanged()
  }
  function rememberCalendarSlice(local,key,window,readable) {
    const emptySource=local.state.statuses.some(status=>status.source==='calendar'&&status.count===0&&status.lastSyncedAt&&!status.permissionDenied&&!status.metadataStale)
    const events=[]
    for(const row of readable)if(row.source==='calendar'&&events.length<128)events.push({start:row.start,end:row.end})
    if(savedCalendarSlices.length===48)savedCalendarSlices.pop()
    savedCalendarSlices.unshift({key,...window,revision:local.revision,events,emptySource})
  }
  const readIndexedCalendarWindow = async (input,window,settled=false,edgeDirection=0) => {
    if (!indexedView || !account || !indexedLaunchActive || indexedCalendarReadsBlocked || !appActive) return null
    const active = account, epoch = generation, access = sourceAccessGeneration, revision = sourceRestoreRevision
    const workspaceRevision=state.revision
    const current = () => !disposed && appActive && account === active && generation === epoch && indexedLaunchActive &&
      access === sourceAccessGeneration && revision === sourceRestoreRevision && state.revision===workspaceRevision
    const collectionIds = Array.isArray(input.collectionIds)?[...new Set(input.collectionIds)].sort():null
    const scopeId = typeof input.scopeId==='string'?input.scopeId:undefined
    const view = input.view??state.workspace.planner.view
    const scopeKey=JSON.stringify([scopeId,view,state.revision])
    const includeWork = scopeId!==undefined && !indexedWorkScopes.has(scopeKey)
    if (view==='list' && scopeId!==undefined && !includeWork) return null
    const sliceKey=JSON.stringify([scopeKey,collectionIds,access,revision,acknowledgedSequence])
    // A broad nonempty slice can contain empty dates. Settled verification
    // needs evidence for the requested period; panning only needs its rows.
    const covers=slice=>slice.key===sliceKey && slice.from<=window.from && slice.to>=window.to &&
      (!settled || slice.from===window.from && slice.to===window.to)
    const speculative=edgeDirection!==0
    // A speculative interval may narrow to a fraction of its requested
    // dates. Only a mandatory read can promise that its whole window fits.
    const inflight=[...savedCalendarReads].find(read=>read.active===active && read.epoch===epoch && !read.speculative && covers(read))
    if(inflight)return inflight.promise
    const prior=savedCalendarSlices.find(covers)
    const coveredSlices=savedCalendarSlices.filter(slice=>slice.key===sliceKey)
    if(!settled && !speculative && view==='calendar' && coveredSlices.length &&
      !uncoveredDates(window,coveredSlices.filter(slice=>slice.revision===coveredSlices[0].revision)).length){
      // The gesture can already paint these rows from this access epoch.
      // Settling still validates the native revision and server coverage.
      return {changed:false,current}
    }
    const hasEvent=version=>coveredSlices.some(slice=>slice.revision===version && (slice.emptySource || slice.events.some(event=>inTimelineWindow(event,window))))
    const read = async () => {
      const readStats=diagnostics.summary().recording?{count:0,bytes:0}:undefined
      const local = await measure({kind:'cache',page:'calendar',stage:speculative?'prefetch-date-read':'visible-date-read'},()=>indexedView.read(active,window,{
        calendarOnly:!includeWork,collectionIds,scopeId,view,scopeWorkspace:state.workspace,scopeRecords:state.records,rowsOnly:true,speculative,edgeDirection,visibleWindow:input.visibleWindow,coveredSlices,
        pendingQueue:includeWork&&view==='calendar'?{entries:durable.pendingRows()}:undefined,coveredRevision:prior?.revision,readStats,isCurrent:current,
      }),result=>({...readStats,success:true,...(result?.overBudget||result?.narrowed?{code:'LIMIT'}:{})}))
      if (!local || !current()) return null
      if(local.overBudget)return {overBudget:true,changed:false,current}
      if (local.alreadyRead) return {populated:hasEvent(local.revision),changed:false,current}
      if (includeWork && !local.partialWork) indexedWorkScopes.add(scopeKey)
      const before = state.records, known = new Set(before.map(record=>record.id)), covered = [...indexedCalendarCoverage.values()]
      const readable = record => !sourceDenied(state.statuses,record.source,record.collectionId) && !acknowledgedEdits?.excludes(record)
      const newRows = local.state.records.filter(record=>!known.has(record.id)&&readable(record)&&
        (record.source!=='calendar'||!covered.some(scope=>(scope.ids===null||scope.ids.has(record.collectionId))&&inTimelineWindow(record,scope))))
      const visible=local.state.records.filter(readable)
      const populated = hasEvent(local.revision) || visible.some(record=>record.source==='calendar') ||
        local.state.statuses.some(status=>status.source==='calendar' && status.count===0 && status.lastSyncedAt && !status.permissionDenied && !status.metadataStale)
      for(const period of local.periods)rememberCalendarSlice(local,sliceKey,period,visible)
      const period=local.periods.length===1?local.periods[0]:undefined
      if (!newRows.length) return {populated,period,changed:false,current}
      state = {...state,records:[...before,...newRows]}
      rebaseIndexedRows?.(before)
      emit()
      return {populated,period,changed:true,current}
    }
    const entry={key:sliceKey,...window,active,epoch,speculative,promise:read()}
    savedCalendarReads.add(entry)
    try {return await entry.promise} finally {savedCalendarReads.delete(entry)}
  }
  const readSavedCalendarWindow = async input => {
    const window = normalizeCalendarWindow(input)
    if (!window) throw problem('Choose a calendar period of at most 120 days.', 'VALIDATION')
    const visible=input.visibleWindow && normalizeCalendarWindow(input.visibleWindow)
    if(input.visibleWindow && (!visible || visible.from<window.from || visible.to>window.to))throw problem('Choose visible dates inside the saved Calendar period.','VALIDATION')
    await initialize()
    if(calendarRunway && (input.view && input.view!=='calendar' || input.scopeId && input.scopeId!==calendarRunway.scopeId))calendarRunway=undefined
    const extra=visible && (visible.from!==window.from || visible.to!==window.to)
    let direction=0,panIntent
    if(extra){
      const previous=lastPan && lastPan.scope===input.scopeId && lastPan.active===account && lastPan.epoch===generation ? lastPan.from : undefined
      direction=previous!==undefined && previous!==visible.from ? Math.sign(visible.from-previous) :
        (visible.from-window.from>window.to-visible.to?-1:1)
      lastPan=panIntent={scope:input.scopeId,active:account,epoch:generation,from:visible.from}
      // Let the required view take priority. Already-running native reads can
      // still publish their verified slice; subsequent warm work follows the pan.
      calendarRunway=undefined
    }
    const result=await readIndexedCalendarWindow(input,visible??window)
    const continuePan=extra && panIntent===lastPan && panIntent.active===account && panIntent.epoch===generation
    // Publish the viewport before asking SQLite for affordable adjacent days.
    if(input.publishOnly===true && listeners.size){
      if(continuePan)schedulePanRead(input,window,direction)
      return null
    }
    const additional=continuePan && await readIndexedCalendarWindow(input,window,false,direction)
    return result?.changed || additional?.changed?snapshot():null
  }
  function schedulePanRead(input,window,direction) {
    nextPanRead={input,window,direction,active:account,epoch:generation}
    if(panRead)return
    // Let the next visible request proceed while an earlier speculative
    // window completes. Only the most recent remaining runway is useful.
    const drain=async()=>{
      while(nextPanRead){
        const job=nextPanRead
        nextPanRead=undefined
        if(job.active===account && job.epoch===generation && appActive && indexedLaunchActive)
          await readIndexedCalendarWindow(job.input,job.window,false,job.direction).catch(()=>{})
      }
    }
    panRead=drain().finally(()=>{panRead=undefined;if(nextPanRead)schedulePanRead(nextPanRead.input,nextPanRead.window,nextPanRead.direction)})
  }
  function warmInitialCalendar() {
    const warm=calendarRunway
    if(!warm || warm.started)return
    warm.started=true
    const current=()=>calendarRunway===warm && indexedLaunchActive && !disposed && appActive && account===warm.active && generation===warm.epoch
    const distance=warm.days*86_400_000
    const sides=[{edge:warm.window.from,sign:-1},{edge:warm.window.to,sign:1}]
    const step=async number=>{
      if(!current() || number>=4)return
      const side=sides[number%2]
      if(!side.dense){
        const next=side.edge+side.sign*distance
        const period={from:Math.min(next,side.edge),to:Math.max(next,side.edge)}
        const result=await readIndexedCalendarWindow({scopeId:warm.scopeId,view:'calendar'},period,false,side.sign)
        if(!current())return
        side.dense=!result || result.overBudget
        side.edge=result?.period ? (side.sign<0?result.period.from:result.period.to) : next
      }
      if(!sides.every(side=>side.dense))timers.setTimeout(()=>void step(number+1).catch(()=>{}),10)?.unref?.()
    }
    // The opening view has already been returned to its caller. Each
    // optional side gets at most two short queries between foreground work.
    timers.setTimeout(()=>void step(0).catch(()=>{}),50)?.unref?.()
  }
  function deckCommentOperation(input,send){
    const context = {active: account, epoch: generation, client}, session = loginEpoch
    return gate.observe(async () => {
      inputObject(input)
      const id = boundedString(input.id, 'Deck card', 2048)
      const checkAccess = () => {
        assertContext(context)
        if (loginEpoch !== session) throw problem('The account selection changed.', 'CANCELLED')
        if (!hostAvailable || !appActive || disposed || loginPaused() || !authorized || !client || client !== context.client ||
            state.connection.reconnectRequired || state.connection.recoveryOnly)
          throw problem('Connect to Nextcloud to read Deck comments.', 'UNAVAILABLE')
        const resolvedId = resolveId(id)
        const card = state.records.find(item => item.id === resolvedId && item.source === 'deck' && item.kind === 'card')
        if (!card) throw problem('This Deck card is no longer available.', 'UNAVAILABLE')
        if (!canReadCardComments(state, card)) throw problem('This Deck board is unavailable for reading.', 'UNAVAILABLE')
        return card
      }
      checkAccess()
      if(!(await networkStatus()).connected)throw problem('Connect to Nextcloud to use Deck comments.', 'UNAVAILABLE')
      const selected = checkAccess()
      let card = selected
      if (!card.remote && indexedLaunchActive && indexedView) {
        const detail = await indexedView.readDetail(account, selected, () => checkAccess() === selected)
        card = detail || checkAccess()
      }
      const checkActive = () => {
        const current = checkAccess()
        if (current.collectionId !== card.collectionId || (current.identity && card.identity && nativeKey(current) !== nativeKey(card)) ||
            (current.remote && String(current.remote.nativeId) !== String(card.remote?.nativeId)))
          throw problem('This Deck card changed. Reopen its comments.', 'CANCELLED')
      }
      try {
        checkActive()
        const result = await send(context.client,card,checkActive)
        checkActive()
        return result
      } catch (error) {
        await deniedAuthentication(context, error)
        throw error
      }
    })
  }

  const api = {
    isNative,
    startDiagnostics: () => diagnostics.start(),
    stopDiagnostics: () => diagnostics.stop(),
    getDiagnostics: () => diagnostics.summary(),
    clearDiagnostics: () => diagnostics.clear(),
    readDiagnostics: () => diagnostics.read(),
    recordDiagnostic: event => diagnostics.record(event),
    saveDiagnostics: async () => {if (typeof saveDiagnostics !== 'function') return {saved:false}; return saveDiagnostics(diagnostics.read())},
    copyDiagnostics: async () => {if (typeof copyDiagnostics !== 'function') return {copied:false}; return copyDiagnostics(diagnostics.read())},
    canAuthenticate: hostAvailable,
    getState: async () => { await initialize(); const ready=snapshot();warmInitialCalendar();return ready },
    getViewPreferences: () => (isNative ? gate.observe : gate.run)(async () => {
      await initialize(); await hydrationPending
      if (!account || !client || !authorized) throw problem('Connect to load saved filters.', 'UNAVAILABLE')
      const active = account, epoch = generation, authEpoch = loginEpoch
      if (loginPaused()) throw problem('Finish browser sign-in before loading saved filters.', 'CANCELLED')
      const result = await new ViewPreferencesClient(client).read()
      if (account !== active || epoch !== generation || loginPaused() || isNative && loginEpoch !== authEpoch) throw problem('The account changed.', 'CANCELLED')
      return result
    }),
    saveViewPreferences: input => gate.run(async () => {
      await initialize(); await hydrationPending
      if (!account || !client || !authorized) throw problem('Connect to save shared filters.', 'UNAVAILABLE')
      const active = account, epoch = generation
      const guarded = new Proxy(client, {get(target, name) { const value = target[name]; return typeof value === 'function' ? (...args) => { if (account !== active || epoch !== generation) throw problem('The account changed.', 'CANCELLED'); return value.apply(target, args) } : value }})
      const result = await new ViewPreferencesClient(guarded).save(input)
      if (account !== active || epoch !== generation) throw problem('The account changed.', 'CANCELLED')
      return result
    }),
    refresh: refreshManually, retryConnection: refreshManually,
    readCalendarWindow, readSavedCalendarWindow,
    readSavedRecordDetails: async ({id}) => {
      await initialize()
      if (!indexedLaunchActive || !loadIndexedArchive) return null
      const active=account, epoch=generation, access=sourceAccessGeneration
      const preview=state.records.find(row=>row.id===id)
      // The Notes reader loads the selected body directly from its indexed row.
      if (!preview || preview.source==='notes') return null
      await retryNativeRecovery?.()
      if (!acknowledgedReady || acknowledgedEdits?.invalid) return null
      const current=()=>active===account && epoch===generation && access===sourceAccessGeneration && !disposed && indexedLaunchActive &&
        state.records.includes(preview) && !sourceDenied(state.statuses,preview.source,preview.collectionId) && !acknowledgedEdits?.excludes(preview)
      if (!current()) return null
      if (['tasks','deck','calendar'].includes(preview.source)) {
        if (preview.remote && (preview.source!=='calendar' || isOrdinaryDurableEvent(preview)&&preview.remote.raw&&preview.remote.uid&&preview.etag)) return null
        const detail=preview.remote ? null : await indexedView.readDetail(active,preview,current)
        if (!current()) return null
        if (detail) {
          const before=state.records
          state={...state,records:before.map(row=>row===preview?detail:row)}
          rebaseIndexedRows?.(before)
          emit()
          return snapshot()
        }
      }
      await loadIndexedArchive()
      return active===account && epoch===generation && !disposed && !indexedLaunchActive ? snapshot() : null
    },
    takeWidgetAction: async()=>{
      if(!widgets)return null
      await initialize()
      if(!account)return null
      const active=account,epoch=generation
      if(indexedLaunchActive && !acknowledgedReady)await retryNativeRecovery?.()
      if(!indexedLaunchActive || !earlyCapture())await hydrationPending
      if(account!==active||generation!==epoch||acknowledgedEdits?.invalid||syncState().restoring&&!earlyCapture())return null
      const value=await widgets.consumeAction({accountKey:cacheKey(active)})
      if(!value)return null
      if(account!==active||generation!==epoch)throw problem('The selected account changed. Open the widget again.','CANCELLED')
      // Creating an ordinary item needs the verified destination, never a
      // private body. A real Space also needs its saved membership rules.
      const kinds=value.action?.kind?[value.action.kind]:value.config?.kinds
      const creating=value.action?.action==='create' && Array.isArray(kinds) && kinds.some(kind=>kind==='event'||kind==='task')
      if(!creating)await hydrationPending
      else if(value.config?.scopeId!=='all' && !state.metadata.ready)await metadataRestorePending
      if(account!==active||generation!==epoch)throw problem('The selected account changed. Open the widget again.','CANCELLED')
      const early=creating && indexedLaunchActive && earlyCapture()
      if(!early && loadIndexedArchive)await loadIndexedArchive()
      if(account!==active||generation!==epoch)throw problem('The selected account changed. Open the widget again.','CANCELLED')
      if(acknowledgedEdits?.invalid)return null
      if(value?.readDenials?.length){
        const denied=applyReadDenials({...state},value.readDenials,active.serverUrl)
        ++sourceAccessGeneration
        for(const entry of value.readDenials)nativeWriteSources.delete(entry.source)
        state={...state,records:denied.records,collections:denied.collections,statuses:denied.statuses}
        if (value.readDenials.some(denial => denial.code === 'AUTH')) acceptAppearance(undefined, active, epoch)
        emit()
      }
      // Recheck local grants after consuming any new denials. Make only
      // durable targets available to validation, without granting live access.
      const projected=early && durable.project(state,false,earlyCapture(),indexedEditAdmission())
      const checked=projected?{...state,collections:projected.collections.map(c=>({...c,readonly:!c.localEdit}))}:state
      const resolved=resolveWidgetAction(value,checked,{accountKey:cacheKey(active),now:now(),timeZone,locale})
      return resolved&&value?.readDenials?.length?{...resolved,state:snapshot()}:resolved
    },
    subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener) } },
    subscribeSync: listener => {syncListeners.add(listener); return () => {syncListeners.delete(listener)}},
    resumeSync,
    setAppActive: async active => {
      if (typeof active !== 'boolean') throw problem('Invalid app activity state.', 'VALIDATION')
      if (active === appActive) return
      appActive = active
      if (!active) {
        lastForegroundEntry = -Infinity
        if (isNative) lastCleanPlannerSync = -Infinity
        foregroundVerifiedSources.clear()
        delete syncState().waitingForWifi
        const interrupted=activeManualRequest()
        if (interrupted) interrupted.suspended=true
        deferredEntry = false; pendingOnline = false; pendingEntry = false; backgroundReadPending = true
        if (state.connection.authorizationMethod === 'direct') backgroundPlannerPending = true
        clearCloudTimer(); cancelSourceReads('CANCELLED',true); cancelPlanner(); requestedSources.clear(); emitSync()
        durable.schedule(0)
        if (isNative) diagnostics.record({kind:'restore',stage:'lifecycle-background',success:true})
        else diagnostics.stop('background')
      }
      else {durable.schedule(0);queueAuthorizationRefresh();scheduleDavContinuation()}
    },
    setSyncSettings: settings => gate.run(()=>changeSettings(async () => {
      const checked = validateSyncSettings(settings)
      await initialize(); await hydrationPending
      if (!account) throw problem('Connect an account before changing sync settings.', 'UNAVAILABLE')
      const active = account, epoch = generation
      await cache.save(syncSettingsKey(active), {...checked,calendarHistoryDays:state.calendarHistoryDays,priorityUrgencyHours:state.priorityUrgencyHours})
      if (epoch !== generation || account !== active) throw problem('The account changed.', 'CANCELLED')
      syncState().settings = checked
      if (appActive && deferredEntry && syncState().waitingForWifi && !checked.wifiOnly) void resumeSync('online').catch(() => {})
      await configureBackground(active, epoch); emit()
      return snapshot()
    })),
    setPriorityUrgencyHours: async hours => {
      if (normalizePriorityUrgencyHours(hours)!==hours) throw problem('Choose a valid urgency window.','VALIDATION')
      await initialize()
      if (!account) throw problem('Connect an account before changing the urgency window.','UNAVAILABLE')
      const active=account,epoch=generation
      await hydrationPending
      return changeSettings(async()=>{
        if (epoch!==generation||account!==active) throw problem('The account changed.','CANCELLED')
        if (state.priorityUrgencyHours===hours) return
        await cache.save(syncSettingsKey(active),{...syncState().settings,calendarHistoryDays:state.calendarHistoryDays,priorityUrgencyHours:hours})
        if (epoch!==generation||account!==active) throw problem('The account changed.','CANCELLED')
        state.priorityUrgencyHours=hours
        emit()
        widgetPublisher?.schedule()
      })
    },
    setCalendarHistoryDays: async days => {
      const checked=checkedCalendarHistoryDays(days)
      await initialize();await hydrationPending
      if(!account)throw problem('Connect an account before changing Calendar history.','UNAVAILABLE')
      const active=account,epoch=generation
      cancelSourceReads()
      return gate.run(()=>changeSettings(async()=>{
        if(epoch!==generation||active!==account)throw problem('The account changed.','CANCELLED')
        if(state.calendarHistoryDays===checked)return snapshot()
        cancelSourceReads()
        if (state.connection.authorizationMethod==='direct') {
          manualRequest=undefined
          await cache.remove(manualRefreshKey(active))
        }
        await cache.save(syncSettingsKey(active),{...syncState().settings,calendarHistoryDays:checked,priorityUrgencyHours:state.priorityUrgencyHours})
        if(epoch!==generation||active!==account)throw problem('The account changed.','CANCELLED')
        state.calendarHistoryDays=checked
        state.statuses=state.statuses.map(status=>status.source==='calendar'?{...status,state:'unavailable',cached:true,message:'Calendar history changed. Refreshing the selected coverage.'}:status)
        emit()
        if(appActive)void gate.run(()=>refresh(['calendar'])).catch(()=>{})
        return snapshot()
      }))
    },
    dispose: () => { widgetPublisher?.close();durable.reset();timers.clearTimeout(launchTimer); launchPending = undefined; cancelSourceReads(); diagnostics.stop('background'); disposed = true; ++generation; cancelPlanner(); refreshPending = null; clearCloudTimer(); listeners.clear(); syncListeners.clear() },
    selectAccount: async () => {
      await initialize()
      if (!isNative) throw new Error('Install the Android app to connect through Nextcloud Files.')
      cancelSourceReads()
      ++loginEpoch; currentFlow = null
      await native.cancelLogin?.({})
      let epoch
      await gate.transition(async () => {
        const result = await native.selectAccount()
        if (!result?.account) throw problem('Nextcloud account selection was cancelled. Your current account is unchanged.', 'CANCELLED')
        if (result.reconnectRequired || result.recoveryOnly) throw problem('Nextcloud did not authorize this account. Choose an account or use browser sign-in.', 'UNAVAILABLE')
        await adoptAuthorization(result)
        epoch = generation
      })
      return epoch === generation ? gate.run(refresh) : snapshot()
    },
    disconnect: async () => {
      await initialize()
      cancelPlanner(); cancelSourceReads()
      ++loginEpoch; currentFlow = null
      await native.cancelLogin?.({})
      await gate.transition(async () => {
        if (account && state.connection.authorizationMethod==='direct') {
          manualRequest=undefined
          await cache.remove(manualRefreshKey(account))
        }
        // Clear native selection before reporting a successful disconnect.
        await native.disconnect()
        const epoch = ++generation; refreshPending = null; clearCloudTimer()
        await setAccount(null, epoch)
      })
      return snapshot()
    },
    readPage: ({id}) => gate.run(async () => {
      await initialize()
      const record = state.records.find(record => record.id === id && record.source === 'collectives')
      if (!record || !account || !state.connection.connected) throw new Error('Connect to Nextcloud to read this page.')
      const epoch = generation, active = account
      if (!client) updateTransport(capabilities)
      try {
        const result = await client.readPage(record)
        if (epoch !== generation) throw new Error('The selected Nextcloud account changed.')
        return result
      } catch (error) {
        expiredAuthorization({active, epoch}, error)
        if (epoch === generation && ['AUTH', 'PERMISSION'].includes(error?.code)) {
          cancelSourceReads(error.code)
          const nextEpoch = ++generation
          refreshPending = null; client = null
          const remove = error.code === 'AUTH' ? () => true : item => item.source === 'collectives'
          state.records = state.records.filter(record => !remove(record))
          state.collections = state.collections.filter(collection => !remove(collection))
          state.statuses = state.statuses.map(status => remove(status) ? {...status, state: 'error', permissionDenied: true, count: 0, message: 'Nextcloud denied access to this source.'} : status)
          state.connection.connected = state.statuses.some(status => status.state === 'connected')
          if (error.code === 'AUTH') { state.connection.reconnectRequired = true; acceptAppearance(undefined, active, nextEpoch) }
          // Empty/filtered snapshots supersede any queued pre-revocation write.
          try { if(error.code==='AUTH')await purgeCache(active);else await purgeDeniedSources(active,state.statuses) }
          catch { if (nextEpoch === generation) state.storage.message = 'Revoked source content could not be cleared from the offline cache.' }
          await saveCache(active, nextEpoch)
        }
        throw error
      }
    }),
    createNote: input => nativeOperation('createNote', async context => {
      requireSource('notes'); inputObject(input)
      if (!metadata || !state.metadata.ready) throw problem('Load your saved planner before creating a note.', 'METADATA_NOT_READY')
      const title = boundedString(input.title, 'Note title', 500), content = boundedString(input.content, 'Note content', 500000, true)
      const collection = input.collectionId ? currentCollection(input.collectionId, 'notes') : undefined
      const category = input.category === undefined ? collection?.remote?.category ?? '' : boundedString(input.category, 'Note category', 200, true)
      const saved = await context.client.createNote({title, content, category, tagIds:input.tagIds, newTags:input.newTags})
      try {
        const {creationWarning, ...record} = await context.client.createdRecord('notes', saved, collection)
        const created = await adoptRecord(record, context)
        if(input.tagIds?.length||input.newTags?.length){
          try{await rememberTags(created,await context.client.addNoteTags(input,created),context)}
          catch(error){assertContext(context);return {...snapshot(),createdRecordId:created.id,creationWarning:'The note was created. Its tags still need to be applied.'}}
        }
        return {...snapshot(), createdRecordId: created.id, ...(creationWarning || saved?.warning ? {creationWarning: creationWarning || saved.warning} : {})}
      } catch (error) {
        throw problem('The note was created in Nextcloud, but its local details could not be saved. Refresh Notes before creating another note.', error.code === 'CANCELLED' ? 'CANCELLED' : 'CREATED_NOT_ADOPTED')
      }
    }),
    listNoteFolders: input=>gate.observe(async()=>{
      await initialize();requireLive();inputObject(input)
      const context={active:account,epoch:generation,client}
      const category=boundedString(input.category,'Note category',200,true)
      validateNoteFolder(category)
      try {
        const folders=await context.client.listNoteFolders({category})
        assertContext(context)
        if(!Array.isArray(folders) || !folders.every(item=>validCollection(item) && item.source==='notes'))throw problem('Invalid Notes folders.','NEXTCLOUD')
        return folders
      }catch(error){await deniedAuthentication(context,error);throw error}
    }),
    createNoteFolder: input=>nativeOperation('createNoteFolder',async context=>{
      inputObject(input);checkExpectedAccount(inputObject(input.expectedAccount));requireSource('notes')
      const category=boundedString(input.category,'Note category',200)
      validateNoteFolder(category)
      const folder=await context.client.createNoteFolder({category})
      assertContext(context)
      if(!validCollection(folder)||folder.source!=='notes'||folder.remote?.category!==category)throw problem('Nextcloud did not confirm the requested folder.','NEXTCLOUD')
      if(!state.collections.some(item=>item.id===folder.id && item.source==='notes'))state.collections=[...state.collections,folder]
      queueLaunch(context.active,context.epoch);emit()
      return snapshot()
    }),
    deleteNote: input=>nativeOperation('deleteNote',async context=>{
      inputObject(input);checkExpectedAccount(inputObject(input.expectedAccount))
      const record=currentRecord(input.id,'notes'),collection=currentCollection(record.collectionId,'notes')
      if(record.id!==input.id || record.kind!=='note' || !record.etag || record.etag!==input.etag)throw problem('This note changed. Refresh and review it before deleting.','CONFLICT')
      return adoptRemoval(await context.client.deleteNote(input,record),record,collection,context)
    },input?.id),
    updateNote: input => nativeOperation('updateNote', async context => {
      inputObject(input)
      const record = currentRecord(input.id, 'notes'), change = noteUpdate(input)
      return commitRecord(record, await context.client.updateNote({...change, etag: change.etag ?? record.etag}, record), context)
    }),
    readNote: input => gate.observe(async () => {
      await initialize();inputObject(input)
      const active=account,epoch=generation
      const current=()=>account===active && epoch===generation && !disposed
      const id=resolveId(input.id)
      const readable=()=>{
        if(!current())throw problem('The selected account changed.','CANCELLED')
        if(state.connection.reconnectRequired||state.connection.recoveryOnly)throw problem('Reconnect this account before opening the note.','UNAVAILABLE')
        const row=state.records.find(item=>item.id===id && item.source==='notes')
        if(!active||!row || sourceDenied(state.statuses,'notes',row.collectionId))throw problem('This note is unavailable.','PERMISSION')
        return row
      }
      let record=readable()
      if(!record.remote?.nativeId && indexedView && indexedLaunchActive){
        const preview=record,detail=await indexedView.readDetail(active,preview,current)
        record=readable()
        if(detail && record===preview)record=detail
        else if(!record.remote?.nativeId && loadIndexedArchive){
          // Oversize and older saved rows may have a full body only in the archive.
          await loadIndexedArchive()
          record=readable()
        }
      }
      const cached=()=> {
        const latest=readable()
        const saved=latest.etag===record.etag && latest.collectionId===record.collectionId ? record : latest
        if(typeof saved.body!=='string')throw problem('Open this note online once to read its full text offline.','UNAVAILABLE')
        return {id:saved.id,title:saved.title,content:saved.body,category:saved.remote?.category??'',etag:saved.etag,readonly:saved.readonly===true||latest.readonly===true}
      }
      if(!writableSession()||!state.connection.connected||!client||!record.remote?.nativeId)return cached()
      const context={active,epoch,client}
      try{
        const note=await context.client.readNote(record);assertContext(context)
        const latest=state.records.find(item=>item.id===id && item.source==='notes')
        if(!latest||sourceDenied(state.statuses,'notes',latest.collectionId))throw problem('This note is unavailable.','PERMISSION')
        // Only add the full text to the inventory revision that certified it.
        if(latest.etag===note.etag && latest.body!==note.content){
          const updated={...latest,body:note.content,noteExcerpt:noteExcerpt({body:note.content}),noteExcerptFormat:'markdown'}
          state={...state,records:state.records.map(item=>item===latest?updated:item)}
          lastReconciliation=undefined
          queueLaunch(active,epoch)
          widgetPublisher?.schedule()
        }
        return {id:record.id,title:note.title,content:note.content,category:note.category,etag:note.etag,readonly:Boolean(note.readonly)}
      }catch(error){
        await deniedAuthentication(context,error)
        if(current() && ['NETWORK','TIMEOUT','FILES_TRANSPORT'].includes(error?.code) && !sourceDenied(state.statuses,'notes',record.collectionId))return cached()
        throw error
      }
    }),
    readNoteTags: input => nativeOperation(null, async context => {
      inputObject(input)
      const record = currentRecord(input.id, 'notes', false)
      return rememberTags(record, await context.client.readNoteTags(record), context)
    }),
    listNoteTags: () => nativeOperation(null,async context=>{
      requireSource('notes')
      const tags=await context.client.listNoteTags();assertContext(context);return tags
    }),
    readNoteTagMembers: input => nativeOperation(null,async context=>{
      requireSource('notes')
      const records=state.records.filter(record=>record.source==='notes'&&record.kind==='note'&&record.remote?.nativeId)
      const ids=await context.client.noteTagMemberFileIds(input.tagId,records);assertContext(context)
      return state.records.filter(record=>record.source==='notes'&&record.remote?.nativeId&&ids.has(String(record.remote.nativeId))).map(record=>record.id)
    }),
    addNoteTags: input => nativeOperation('setNoteTags',async context=>{
      const record=currentRecord(input.id,'notes')
      return rememberTags(record,await context.client.addNoteTags(input,record),context)
    }),
    setNoteTags: input => nativeOperation('setNoteTags', async context => {
      inputObject(input)
      const record = currentRecord(input.id, 'notes')
      return rememberTags(record, await context.client.setNoteTags(input, record), context)
    }),
    readDeckComments: input=>deckCommentOperation(input,(client,card,checkActive)=>client.readDeckComments(card,{offset:input.offset,checkActive})),
    createDeckComment: input=>deckCommentOperation(input,(client,card,checkActive)=>client.createDeckComment(card,{message:input.message,checkActive})),
    readDeckCommentAvatar: input=>deckCommentOperation(input,(client,card,checkActive)=>client.readDeckCommentAvatar(card,{actorId:input.actorId,checkActive})),
    readRelatedResources: input => gate.observe(async () => {
      await initialize(); inputObject(input)
      const record = currentRecord(input.id, undefined, false), context = {active: account, epoch: generation, client}
      try {
        const result = await context.client.readRelatedResources(record)
        assertContext(context); return result
      } catch (error) { await deniedAuthentication(context, error); throw error }
    }),
    refreshRecordForEdit: input => {
      const requested = {active: account, epoch: generation}
      return nativeOperation('refreshRecordForEdit', async context => {
        assertContext(requested); inputObject(input)
        const record = currentRecord(input.id, undefined, false)
        if (!['tasks', 'deck'].includes(record.source)) throw problem('Choose a task or Deck card to review.', 'VALIDATION')
        const collection = currentCollection(record.collectionId, record.source)
        const result = await context.client.refreshRecordForEdit(record, collection, {checkActive:()=>assertContext(context)})
        assertContext(context)
        const current = currentRecord(input.id, record.source, false), updated = result.record
        const latestCollection = currentCollection(collection.id, collection.source), verified = result.verifiedCollection
        if (current.collectionId !== collection.id || nativeKey(current) !== nativeKey(record) || !validRecord(updated) ||
            updated.readonly || updated.source !== record.source || updated.collectionId !== collection.id || nativeKey(updated) !== nativeKey(record) ||
            verified && (!validCollection(verified) || verified.readonly || verified.id !== collection.id || verified.source !== collection.source ||
              verified.remote?.href !== latestCollection.remote?.href || verified.remote?.nativeId !== latestCollection.remote?.nativeId)) {
          throw problem('The edited source is no longer available under the same identity.', 'CONFLICT')
        }
        if (state.statuses.some(status=>status.source===record.source&&(status.permissionDenied||status.revokedCollectionIds?.includes(collection.id))))
          throw problem('Nextcloud access to this source changed. Refresh before editing again.', 'PERMISSION')
        const sameRevision = (left,right) => left.etag===right.etag && left.remote?.lastModified===right.remote?.lastModified && left.remote?.stackId===right.remote?.stackId
        if (!sameRevision(current,record) && !sameRevision(current,updated)) throw problem('This item changed during the targeted refresh. Review it again before editing.', 'CONFLICT')
        const key = nativeKey(current)
        let collections = state.collections
        if (record.source === 'deck' && verified?.stacks && JSON.stringify(verified.stacks)!==JSON.stringify(latestCollection.stacks)) {
          if (JSON.stringify(latestCollection.stacks)!==JSON.stringify(collection.stacks)) throw problem('This Deck board changed during the targeted refresh. Review it again before editing.', 'CONFLICT')
          collections = collections.map(item=>item===latestCollection?{...item,stacks:verified.stacks}:item)
        }
        // A one-card review bypasses full metadata reconciliation. Resolve
        // native prerequisites while private account identities are available.
        const reviewed = record.source === 'deck' ? resolveDeckDependencyIds(updated, state.records, state.workspace) : updated
        state = {...state,collections,records:state.records.map(item=>item===current?{...reviewed,id:current.id}:item)}
        sourceEdits.set(key, (sourceEdits.get(key) || 0) + 1)
        lastReconciliation = undefined
        queueLaunch(context.active,context.epoch)
        emit(); return snapshot()
      })
    },
    readPageAsset: input => nativeOperation(null, async context => {
      inputObject(input)
      const record = currentRecord(input.id, 'collectives', false)
      const result = await context.client.readPageAsset(record, boundedString(input.path, 'Page image path', 4096))
      assertContext(context); return result
    }),
    createDeckLabel: input => nativeOperation('createDeckLabel', async context => {
      inputObject(input)
      const collection = currentCollection(input.collectionId, 'deck')
      const label = await context.client.createDeckLabel(input, collection)
      assertContext(context)
      state.collections = state.collections.map(item => item.id === collection.id ? {...item, labels: [...(item.labels || []).filter(value => value.id !== label.id), label]} : item)
      collectionLabelEdits.set(collection.id, (collectionLabelEdits.get(collection.id) || 0) + 1)
      await saveCache(context.active, context.epoch, true)
      assertContext(context); emit(); return {label, state: snapshot()}
    }),
    updateRecordAppearance: input => nativeOperation('updateRecordAppearance', async context => {
      inputObject(input)
      const selected = currentRecord(input.id, undefined, false)
      if (!['tasks', 'calendar', 'deck'].includes(selected.source)) throw problem('Choose a task, event or Deck card.', 'VALIDATION')
      const record = currentRecord(input.id, selected.source), collection = currentCollection(record.collectionId, record.source)
      const tagOnly = record.source === 'tasks' && input.tags !== undefined && input.color === undefined
      return commitRecord(record, await context.client.updateRecordAppearance(input, record, collection), context, {tagOnly})
    }),
    updateTaskStatus: input => nativeOperation('updateTaskStatus', async context => {
      inputObject(input)
      const record = currentRecord(input.id, 'tasks')
      if (record.kind !== 'task') throw problem('Choose an available Nextcloud task.', 'VALIDATION')
      return commitRecord(record, await context.client.updateTaskStatus(input, record), context)
    }),
    moveCard: input => nativeOperation('moveCard', async context => {
      inputObject(input)
      const record = currentRecord(input.id, 'deck'), collection = currentCollection(record.collectionId, 'deck')
      const stackId = boundedString(input.stackId, 'Deck stack', 2048)
      const saved = await context.client.moveCard({stackId}, record, collection)
      return commitRecord(record, saved, context)
    }),
    setDeckDependency: input => nativeOperation('setDeckDependency', async context => {
      inputObject(input)
      const from = currentRecord(input.fromId, 'deck'), to = currentRecord(input.toId, 'deck', false)
      if (input.remove !== undefined && typeof input.remove !== 'boolean') throw problem('Choose a valid card link action.', 'VALIDATION')
      return commitRecord(from, await context.client.setDeckDependency({remove: input.remove === true}, from, to), context)
    }),
    updateRecordDates: input => nativeOperation('updateRecordDates', async context => {
      inputObject(input)
      const candidate = currentRecord(input.id, undefined, false)
      if (!['tasks', 'calendar', 'deck'].includes(candidate.source)) throw problem('Choose a task, card or event to edit its dates.', 'VALIDATION')
      const record = currentRecord(input.id, candidate.source)
      return commitRecord(record, await context.client.updateRecordDates(dateUpdate(input, record), record), context)
    }),
    updateEvent: input => nativeOperation('updateEvent', async context => {
      inputObject(input)
      const {record,collection}=eventRecord(input.id,'updateEvent')
      return commitRecord(record,await context.client.updateEvent(input,record,collection),context)
    }),
    respondToEvent: input => nativeOperation('respondToEvent', async context => {
      inputObject(input)
      const {record,collection}=eventRecord(input.id,'respondToEvent')
      return commitRecord(record,await context.client.respondToEvent(input,record,collection),context)
    }),
    updateDescription: input => nativeOperation('updateDescription', async context => {
      inputObject(input)
      const selected=currentRecord(input.id,undefined,false)
      if(!((selected.source==='tasks'&&selected.kind==='task')||(selected.source==='deck'&&selected.kind==='card')))throw problem('Choose an available Nextcloud task or Deck card.','VALIDATION')
      const record=currentRecord(selected.id,selected.source)
      currentCollection(record.collectionId,record.source)
      const description=boundedString(input.description,'Description',500000,true)
      return commitRecord(record,await context.client.updateDescription({description,...(input.etag!==undefined?{etag:input.etag}:{})},record),context)
    }),
    createCard: input => nativeOperation('createCard', async context => {
      inputObject(input)
      const collection=currentCollection(input.collectionId,'deck')
      if(!metadata||!state.metadata.ready)throw problem('Load your saved planner before creating a card.','METADATA_NOT_READY')
      const change={title:boundedString(input.title,'Card title',255),stackId:boundedString(input.stackId,'Deck stack',2048),description:input.description===undefined?'':boundedString(input.description,'Card description',500000,true)}
      if(input.assignToMe!==undefined){if(typeof input.assignToMe!=='boolean')throw problem('Choose whether to assign the card to you.','VALIDATION');change.assignToMe=input.assignToMe}
      if(input.highPriority!==undefined){if(typeof input.highPriority!=='boolean')throw problem('Choose a valid card priority.','VALIDATION');change.highPriority=input.highPriority}
      for(const field of ['start','due'])if(input[field]!==undefined)change[field]=boundedString(input[field],'Card date',80,true)
      return adoptCreated('deck',await context.client.createCard(change,collection),collection,context)
    }),
    queueCardTasks: input => gate.run(async()=>{
      await initialize()
      checkExpectedAccount(input?.expectedAccount)
      if(!isNative || !account || !durableStorageReady() || !state.metadata?.ready || state.connection.authorizationMethod!=='direct' ||
          state.connection.reconnectRequired || state.storage.syncStatus==='conflict' || !(generalDurableAdmission() || earlyTaskAdmission()))
        throw problem('Open your saved planner and check its connection before submitting a checklist.','UNAVAILABLE')
      inputObject(input)
      if(!input.expectedAccount || !Array.isArray(input.entries))throw problem('Choose a checklist and task destination.','VALIDATION')
      const selection={active:account,epoch:generation}
      if(!generalDurableAdmission() && input.entries.some(({receipt})=>!state.collections.some(item=>item.id===receipt?.collectionId&&taskCaptureDestination(item))))
        throw problem('Choose a verified writable task list.','PERMISSION')
      await durable.enqueueChecklist(input,selection,()=>state,metadata?.folderGeneration?.())
      return snapshot()
    }),
    createTask: input => nativeOperation('createTask', async context => {
      inputObject(input)
      checkExpectedAccount(input.expectedAccount)
      const options=taskCreationOptions(input)
      const collection=currentCollection(input.collectionId,'tasks')
      if(!metadata||!state.metadata.ready)throw problem('Load your saved planner before creating a task.','METADATA_NOT_READY')
      const change={title:boundedString(input.title,'Task title',500),description:input.description===undefined?'':boundedString(input.description,'Task description',500000,true),...options}
      for(const field of ['start','due'])if(input[field]!==undefined)change[field]=boundedString(input[field],'Task date',80,true)
      const saved=await measure({kind:'source',source:'tasks',stage:'native-write'},()=>context.client.createTask(change,collection))
      return adoptCreated('tasks',saved,collection,context)
    }),
    createEvent: input => nativeOperation('createEvent', async context => {
      inputObject(input)
      const ordinary = (input.attendees === undefined || Array.isArray(input.attendees) && !input.attendees.length) && (input.repeat === undefined || input.repeat === 'none')
      const collection=currentCollection(input.collectionId,'calendar',ordinary && earlyCalendarCreation())
      if(!ordinary && (!metadata||!state.metadata.ready))throw problem('Load your saved planner before creating an event.','METADATA_NOT_READY')
      const change=Object.fromEntries(['title','start','end','allDay','description','location','reminders','attendees','busy','repeat','tags'].filter(key=>input[key]!==undefined).map(key=>[key,input[key]]))
      const saved=await measureEvent('native-write',()=>context.client.createEvent(change,collection))
      const deferMetadata = ordinary && (!state.metadata.ready || syncState().restoring)
      return adoptCreated('calendar',saved,collection,context,{deferMetadata})
    }),
    setTaskCompleted: input => nativeOperation('setTaskCompleted', async context => {
      const change = completionUpdate(input), record = currentRecord(input.id, 'tasks')
      if (record.kind !== 'task') throw problem('Choose an available Nextcloud task.', 'VALIDATION')
      currentCollection(record.collectionId, 'tasks')
      return commitRecord(record, await context.client.setTaskCompleted(change, record), context)
    }),
    setCardCompleted: input => nativeOperation('setCardCompleted', async context => {
      const change = completionUpdate(input), record = currentRecord(input.id, 'deck')
      if (record.kind !== 'card') throw problem('Choose an available Deck card.', 'VALIDATION')
      currentCollection(record.collectionId, 'deck')
      return commitRecord(record, await context.client.setCardCompleted(change, record), context)
    }),
    listFiles: input => gate.observe(async () => {
      await initialize();requireLive()
      const context = {active:account,epoch:generation,client}
      try {const result=await context.client.listFiles(input||{});assertContext(context);return result}
      catch (error) {await deniedAuthentication(context,error);throw error}
    }),
    readDeckAttachments: input=>nativeOperation(null,async context=>{
      inputObject(input);const record=currentRecord(input.id,'deck',false)
      return rememberAttachments(record,await context.client.readDeckAttachments(record),context)
    },input?.id),
    attachDeckFile: input=>nativeOperation('attachDeckFile',async context=>{
      inputObject(input);const record=currentRecord(input.id,'deck');currentCollection(record.collectionId,'deck')
      if(Boolean(input.path)===Boolean(input.noteId))throw problem('Choose one file or note.','VALIDATION')
      const note=input.noteId?currentRecord(input.noteId,'notes',false):undefined
      const result=await attachmentStage('attachment-share',()=>context.client.attachDeckFile({path:input.path,note},record,{includeCard:true,checkActive:()=>assertContext(context)}))
      return attachmentStage('attachment-adopt',()=>rememberAttachments(record,result,context,true))
    }),
    removeDeckAttachment: input=>nativeOperation('removeDeckAttachment',async context=>{
      inputObject(input);const record=currentRecord(input.id,'deck');currentCollection(record.collectionId,'deck')
      const result=await context.client.removeDeckAttachment({attachmentId:input.attachmentId},record,{includeCard:true,checkActive:()=>assertContext(context)})
      return rememberAttachments(record,result,context)
    }),
    chooseDeckAttachment,finishDeckAttachment,
    uploadDeckAttachment: async input => {
      const picked = await chooseDeckAttachment(input)
      return picked.cancelled ? picked : finishDeckAttachment(input)
    },
    archiveCard: input=>nativeOperation('archiveCard',async context=>{
      inputObject(input);checkExpectedAccount(inputObject(input.expectedAccount))
      const record=currentRecord(input.id,'deck'),collection=currentCollection(record.collectionId,'deck')
      if(record.kind!=='card'||record.id!==input.id || !input.stackId || String(record.stackId)!==input.stackId ||
        input.etag!==record.etag || input.updatedAt!==record.updatedAt)throw problem('This card changed. Refresh and review it before archiving.','CONFLICT')
      return adoptRemoval(await context.client.archiveCard(input,record,collection),record,collection,context)
    },input?.id),
    deleteEvent: input=>nativeOperation('deleteEvent',async context=>{
      inputObject(input);checkExpectedAccount(input.expectedAccount)
      const {record,collection}=eventRecord(input.id,'deleteEvent')
      if (record.id!==input.id || input.etag!==undefined && input.etag!==record.etag) throw problem('This event changed. Refresh and review it before deleting.', 'CONFLICT')
      if (record.eventSeries && (!record.etag || input.etag!==record.etag || !['occurrence','series'].includes(input.recurrenceScope)) ||
         !record.eventSeries && input.recurrenceScope!==undefined) throw problem('Review the recurring event and choose what to delete.','VALIDATION')
      return adoptRemoval(await context.client.deleteEvent(input,record,collection), record, collection, context)
    },input?.recurrenceScope?undefined:input?.id),
    deleteTask: input => nativeOperation('deleteTask', async context => {
      inputObject(input)
      checkExpectedAccount(inputObject(input.expectedAccount))
      const record = currentRecord(input.id, 'tasks'), collection = currentCollection(record.collectionId, 'tasks')
      if (record.id !== input.id || record.etag !== input.etag) throw problem('This task changed. Refresh and review it before deleting.', 'CONFLICT')
      if (taskDeleteOperation(record, [collection]) !== 'deleteTask') throw problem('This task cannot be deleted in NextGlance.', 'PERMISSION')
      return adoptRemoval(await context.client.deleteTask({id: input.id, etag: input.etag}, record, collection), record, collection, context)
    },input?.id),
    createLinkedEvent: input => nativeOperation('createLinkedEvent', async () => {
      requireSource('calendar')
      if (!metadata || !state.metadata.ready) throw problem('Load your saved planner before scheduling work.', 'METADATA_NOT_READY')
      try { return await scheduler.create(input) } finally { emit() }
    }),
    openExternal: async url => {
      const parsed = new URL(url)
      if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)) throw problem('Only secure web links can be opened.', 'SECURITY')
      await openExternal(parsed.href)
    },
    saveWorkspace: (workspace, expectedRevision, expectedAccount, options) => gate.run(async () => {
      await initialize()
      if (syncState().restoring) throw problem('Wait for saved planner data to finish restoring before saving changes.', 'METADATA_NOT_READY')
      checkExpectedAccount(expectedAccount)
      if (!hostAvailable || !account || !metadata) return unavailable()
      const store = metadata, epoch = generation, active = account
      await adoptBackgroundPlanner()
      await store.saveWorkspace(workspace, expectedRevision, state.records)
      if (epoch !== generation || metadata !== store) throw new Error('The selected Nextcloud account changed. Your edit remains saved for its original account.')
      const saved = store.getState()
      state = {...state, ...saved}
      // Arm Android immediately after the local commit. Publication stays asynchronous.
      await armPlannerUpload(store, active, epoch)
      if (options?.coalesceLaunch === true) queueLaunch(account, epoch)
      else await saveLaunch(account, epoch)
      scheduleCloudSync(); emit()
      return {workspace: saved.workspace, revision: saved.revision, storage: saved.storage}
    }),
    syncWorkspace: expectedAccount => gate.run(async () => {
      await initialize()
      if (!hostAvailable) return unavailable()
      checkExpectedAccount(expectedAccount)
      durable.wake()
      const result = await syncMetadata()
      checkExpectedAccount(expectedAccount)
      return result
    }),
    resolveWorkspaceConflict: (choice, expectedRevision, expectedAccount) => gate.run(async () => {
      await initialize()
      if (syncState().restoring) throw problem('Wait for saved planner data to finish restoring.', 'METADATA_NOT_READY')
      checkExpectedAccount(inputObject(expectedAccount))
      if (!metadata || !account) return unavailable()
      const store = metadata, active = account, epoch = generation
      // A manual retry can discover a different cloud copy. Let it finish
      // before applying the revision the user reviewed.
      if (syncPending) await syncPending
      await adoptBackgroundPlanner()
      checkExpectedAccount(expectedAccount)
      if (epoch !== generation || metadata !== store) throw problem('The selected Nextcloud account changed.', 'CANCELLED')
      await store.resolveConflict(choice, expectedRevision)
      if (epoch !== generation || metadata !== store) return snapshot()
      state = {...state, ...store.getState()}
      await armPlannerUpload(store, active, epoch)
      await reconcileMetadata(store, active, epoch)
      return syncMetadata()
    }),
    saveDeviceState: (deviceState, expectedAccount) => gate.run(async () => {
      await initialize()
      await hydrationPending
      checkExpectedAccount(expectedAccount)
      if (!metadata || !account) return snapshot()
      const store = metadata, epoch = generation
      await adoptBackgroundPlanner()
      await store.saveDeviceState(deviceState)
      if (epoch === generation && metadata === store) state = {...state, ...store.getState()}
      await saveLaunch(account, epoch)
      return snapshot()
    }),
    beginLogin: async (serverUrl, options) => {
      authAvailable(); await initialize()
      serverUrl = normalizeServerUrl(serverUrl)
      const sameAccountOnly = options?.sameAccount === true
      if (sameAccountOnly && (!isNative || !account || serverUrl !== account.serverUrl)) throw problem('Open Settings to switch the current Nextcloud account’s connection.', 'VALIDATION')
      const expectedAccount = sameAccountOnly ? account : null
      const epoch = ++loginEpoch
      const flow = currentFlow = {id: null, expectedAccount, check: null}
      if (isNative) pauseLoginSync()
      try {
        const result = await native.beginLogin({serverUrl, ...(expectedAccount ? {expectedAccount} : {})})
        if (epoch !== loginEpoch) { await native.cancelLogin({flowId: result?.flowId}); throw problem('This sign-in was cancelled or replaced.', 'CANCELLED') }
        if (!result || typeof result.flowId !== 'string' || !/^[A-Za-z0-9-]{1,128}$/.test(result.flowId) || typeof result.loginUrl !== 'string') throw problem('Nextcloud returned an invalid sign-in flow.', 'FORMAT')
        flow.id = result.flowId
        let loginUrl, server
        try { loginUrl = new URL(result.loginUrl); server = new URL(serverUrl) }
        catch { throw problem('Nextcloud returned an invalid sign-in URL.', 'FORMAT') }
        if (loginUrl.origin !== server.origin || loginUrl.username || loginUrl.password || loginUrl.hash || !['https:', 'http:'].includes(loginUrl.protocol) || loginUrl.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(loginUrl.hostname))
          throw problem('Nextcloud returned an unsafe sign-in URL.', 'SECURITY')
        await openExternal(loginUrl.href)
        if (epoch !== loginEpoch) throw problem('This sign-in was cancelled or replaced.', 'CANCELLED')
        return {flowId: result.flowId, loginUrl: loginUrl.href}
      } catch (error) {
        releaseLogin(flow)
        if (flow.id) await native.cancelLogin({flowId:flow.id}).catch(() => {})
        throw error
      }
    },
    pollLogin: async flowId => {
      authAvailable(); await initialize()
      const flow = currentFlow
      if (!flow?.id || flowId !== flow.id) throw problem('This sign-in flow is no longer active.', 'CANCELLED')
      if (!flow.check) flow.check = (async () => {
        if (isNative) pauseLoginSync()
        else cancelSourceReads()
        let result, adopted = false
        const requireFlow = () => { if (flow !== currentFlow) throw problem('This sign-in flow is no longer active.', 'CANCELLED') }
        try {
          await gate.transition(async () => {
            requireFlow()
            result = await native.pollLogin({flowId})
            requireFlow()
            if (result?.pending === true) return
            if (result?.pending !== false || !result.account) throw problem('Nextcloud returned an invalid authorization result.', 'FORMAT')
            if (flow.expectedAccount && !sameAccount(checkedAccount(result.account), flow.expectedAccount)) throw problem('The browser signed in as a different Nextcloud user. Sign in as your current account to switch its connection.', 'AUTH')
            adopted = await adoptAuthorization(result, {waitForRestore:!isNative})
            releaseLogin(flow)
          })
          if (result.pending) return {pending: true}
          if (!adopted) return {pending:false,state:snapshot()}
          return {pending:false,state:isNative ? publishBrowserAuthorization() : await gate.run(refresh)}
        } catch (error) {
          if (!browserPollCanRetry({nativeAndroid:isNative,code:error?.code})) releaseLogin(flow)
          throw error
        } finally { flow.check = null }
      })()
      return flow.check
    },
    cancelLogin: async flowId => {
      authAvailable(); await initialize()
      const flow = !flowId || currentFlow?.id === flowId ? currentFlow : null
      if (!flowId || flow) { ++loginEpoch; if (flow) releaseLogin(flow) }
      // Invalidate natively before waiting for a polling barrier. A committed response
      // still returns its selected account, matching the shared cancellation contract.
      const result = await native.cancelLogin(flowId ? {flowId} : {})
      cancelSourceReads()
      let adopted = false
      await gate.transition(async () => {
        const nextCapabilities = transportCapabilities(result?.capabilities)
        if (result?.account && flow?.expectedAccount && !sameAccount(checkedAccount(result.account), flow.expectedAccount)) throw problem('The browser signed in as a different Nextcloud user. Your current account remains selected.', 'AUTH')
        if (result?.account && !result.reconnectRequired && !result.recoveryOnly && (!sameAccount(checkedAccount(result.account), account) || state.connection.reconnectRequired || state.connection.recoveryOnly || methodFor(result.authorizationMethod) !== state.connection.authorizationMethod || nextCapabilities.davReadMode !== capabilities.davReadMode || nextCapabilities.nativeEdits !== capabilities.nativeEdits)) adopted = await adoptAuthorization(result, {waitForRestore:!isNative})
      })
      if (!adopted) return snapshot()
      return isNative ? publishBrowserAuthorization() : gate.run(refresh)
    },
    connect: unavailable,
    exportWorkspace: () => gate.run(async () => {
      await initialize(); await hydrationPending
      if (!metadata || !state.metadata.ready || typeof exportPlanner !== 'function') throw problem('Load your saved planner before exporting it.', 'METADATA_NOT_READY')
      const result = await exportPlanner(plannerExportDocument(state.workspace))
      if (result?.exported !== true && result?.exported !== false) throw problem('The export destination did not confirm the saved file.', 'UNAVAILABLE')
      return {exported: result.exported}
    }),
  }
  for (const operation of DURABLE_OPERATIONS) {
    const interactive=api[operation]
    api[operation]=async input=>{
      await initialize()
      const enqueue=()=>gate.run(()=>{
        const early = ['createTask','createEvent'].includes(operation) && earlyCapture() &&
          state.collections.some(collection=>collection.id===input?.collectionId && collection.source===durableCreationSource(operation) && captureDestination(collection))
        const indexedEdit = !durableCreationSource(operation) && indexedEditAdmission()
        return generalDurableAdmission() || early || indexedEdit
          ? durable.enqueue(operation,input,{active:account,epoch:generation},()=>state,resolveId)
          : undefined
      })
      const saved=await (operation==='createTask'&&input?.requireRemote===false ? measure({kind:'source',source:'tasks',stage:'cache-write'},enqueue,result=>({success:Boolean(result)})) : enqueue())
      if (!saved && input?.requireRemote === false) throw problem('This edit cannot be saved on this device right now. Keep your draft and try again when its destination is available.','UNAVAILABLE')
      if (!saved) return interactive(input)
      return {...snapshot(),queuedNativeEditId:saved.id,...(!saved.record?{createdRecordId:saved.optimistic.id}:{})}
    }
  }
  return {...api,retryNativeEdit:async input=>{await initialize();await durable.action('retry',input?.id);return snapshot()},
    discardNativeEdit:async input=>{await initialize();await durable.action('discard',input?.id);return snapshot()}}
}
