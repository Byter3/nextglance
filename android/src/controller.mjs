import {applyReadDenials} from './read-denials.mjs'
import {createEmptyState} from '@nextspace/core/planner.mjs'
import {NextcloudClient, normalizeServerUrl} from '@nextspace/nextcloud-client'
import {sha256} from '@nextspace/nextcloud-client/runtime.mjs'
import {syncDiagnostic, plannerFailureMessage} from '@nextspace/nextcloud-client/sync-diagnostics.mjs'
import {createSsoFetch, transportCapabilities} from './transport.mjs'
import {createMetadataStore} from './metadata.mjs'
import {SOURCES, METADATA_DEBOUNCE_MS, checkedAccount, checkedSourceCache, sourceCacheValidator, sourceCacheFingerprint, compactSourceCache, publicSnapshot, problem, validRecord, validCollection} from './foundation.mjs'
import {createOperationGate} from './operation-gate.mjs'
import {normalizeTheme} from '@nextspace/core/theme-cache.mjs'
import {NATIVE_OPERATIONS, nativeKey, inputObject, boundedString, noteUpdate, dateUpdate, completionUpdate, mergeEditedRefresh} from './native-edits.mjs'
import {taskCreationOptions} from '@nextspace/core/card-tasks.mjs'
import {createSchedulingJournal} from './scheduling.mjs'
import {createSourceEdits} from './source-edits.mjs'
import {normalizeSyncSettings, validateSyncSettings, dueSyncSources} from '@nextspace/core/sync-policy.mjs'
import {calendarPreferences,calendarHistoryEvidence,checkedCalendarHistoryDays} from './calendar-history.mjs'
import {restoreSourceStatuses} from '@nextspace/core/cached-sources.mjs'
import {checkedLaunchCheckpoint, launchCheckpoint} from './launch-cache.mjs'
import {createPerformanceDiagnostics, DIAGNOSTIC_ENUMS} from '@nextspace/core/performance-diagnostics.mjs'
import {eventEditOperation,eventDeleteOperation,eventRespondOperation,taskDeleteOperation} from '@nextspace/core/native-operations.mjs'
import {adoptCalendarSeriesEdit} from '@nextspace/core/event-details.mjs'
import {plannerExportDocument} from './planner-export.mjs'
import {ViewPreferencesClient} from '@nextspace/nextcloud-client/view-preferences.mjs'
import {createWidgetPublisher,resolveWidgetAction} from './widgets.mjs'
import {browserPollCanRetry} from '@nextspace/core/auth-entry.mjs'
import {DURABLE_OPERATIONS} from './durable-edits.mjs'
import {createDurableController,verifiedDurableOutcome} from './durable-controller.mjs'

const sources = SOURCES
const clone = value => structuredClone(value)
const empty = () => ({...createEmptyState(), calendarHistoryDays:null, metadata: {ready: false}, deviceState: {}, storage: {syncStatus: 'local', message: 'Connect through Nextcloud to load your sources and saved Spaces.'}})
import {cacheKey,metadataKey,schedulingKey,launchKey,appearanceKey,syncSettingsKey,sourceEditsKey} from './account-cache-keys.mjs'
export {cacheKey,metadataKey,schedulingKey,launchKey,syncSettingsKey,sourceEditsKey} from './account-cache-keys.mjs'
const sameAccount = (a, b) => Boolean(a && b && cacheKey(a) === cacheKey(b))
const unavailable = async () => { throw problem('This Android milestone is read-only. Open the source in Nextcloud to edit it.', 'UNAVAILABLE') }

/** Account and request generations keep late results out of a newly selected account. */
export function createMobileController({native, cache, openExternal, widgets, timeZone='UTC', locale='en', isNative = true, hostAvailable = isNative, timers = globalThis, now = Date.now, performanceNow = () => globalThis.performance?.now() ?? Date.now(), appVersion = 'Development', saveDiagnostics, copyDiagnostics, exportPlanner, diagnostics: suppliedDiagnostics, makeMetadataStore = createMetadataStore, makeClient = undefined, makeResourceCache, launchHints = /** @type {any} */ (undefined), deferRestoration = () => new Promise(resolve => globalThis.setTimeout(resolve, 0)), networkStatus = async () => ({connected: true, connectionType: 'unknown'}), projectSnapshot = publicSnapshot}) {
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
  let acknowledgedEdits, acknowledgedSequence = 0, sourceArchiveFingerprint
  let acknowledgedReady = false, sourceRestoreRevision = 0, retrySavedSources, deferredSourceTransfer
  let launchPending, launchTimer
  let accountAppearance
  let lastReconciliation
  let authorizationPending, plannerPass, hydrationPending, metadataRestorePending, settingsPending, resumePending, pendingEntry = false, appActive = true, authorized = false, lastForegroundEntry = -Infinity
  let deferredEntry = false, pendingOnline = false, lastCleanPlannerSync = -Infinity
  let backgroundReadPending = false, backgroundPlannerPending = false, plannerAdoption
  let sourceAccessGeneration = 0
  let lastAttempts = {}, requestedSources = new Set(), activePass, resumePass, davContinuation
  // Session authority is deliberately separate from source completeness and is
  // never restored from either cache. A fresh inventory can precede a long scan.
  const nativeWriteSources = new Set()
  const independentAccessSources = ['tasks','calendar','deck']
  const stamp = () => new Date(now()).toISOString()
  const recentlyChecked = timestamp => {const age = now() - timestamp; return age >= 0 && age < 30_000}
  const syncState = () => state.deviceSync ||= {settings: normalizeSyncSettings(), restoring: false, background: {supported: false, scheduled: false}}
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
      return refresh(sources, {verified:true,isCurrent:() => current() && appActive && !loginPaused()})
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
  const writableSession = () => account && !syncState().restoring && acknowledgedReady && !acknowledgedEdits?.invalid && authorized && !state.connection.reconnectRequired && !state.connection.recoveryOnly
  const snapshot = () => {
    const direct = state.connection.authorizationMethod === 'direct'
    const statuses = direct ? state.statuses.map(status => {
      if (status.errorCode !== 'FILES_TRANSPORT' || status.permissionDenied || status.revokedCollectionIds?.length) return status
      const saved = Number.isFinite(Date.parse(status.lastSyncedAt))
      return {...status,state:saved?'connected':'unavailable',cached:true,errorCode:undefined,errorStage:undefined,message:'Waiting for a check through the direct connection.'}
    }) : state.statuses
    let storage = state.storage
    if (direct && storage.syncStatus === 'error' && storage.errorCode === 'FILES_TRANSPORT') storage = {...storage,syncStatus:'pending',errorCode:undefined,errorStage:undefined,message:'Planner changes will sync through the direct connection.'}
    if (acknowledgedEdits?.invalid) storage = {...storage,syncStatus:'error',errorCode:'CACHE_UNREADABLE',errorStage:'local-cache',message:'Saved native edits could not be recovered. Files are preserved and native editing is disabled.'}
    const durableView=durable.project(state,Boolean(account&&acknowledgedReady&&!acknowledgedEdits?.invalid&&!state.connection.recoveryOnly))
    return projectSnapshot({...state,...durableView,statuses,storage,nativeWriteSources:writableSession()?[...nativeWriteSources]:[],nativeOperations:writableSession()&&capabilities.nativeEdits==='notes-dates-scheduling'?[...NATIVE_OPERATIONS]:[],pendingSchedules:(scheduler?.pending()||[]).map(pending=>({...pending,recordId:resolveId(pending.recordId)}))})
  }
  const widgetPublisher=widgets?createWidgetPublisher({host:widgets,now,timeZone,locale,timers,current:()=>{
    if(disposed||!account||syncState().restoring||acknowledgedEdits?.invalid||state.storage.errorCode==='CACHE_UNREADABLE')return null
    const active=account,epoch=generation,records=state.records,collections=state.collections,statuses=state.statuses,workspace=state.workspace,revision=state.revision,sequence=acknowledgedSequence,fingerprint=sourceArchiveFingerprint
    return {state,accountKey:cacheKey(active),sourceRevision:fingerprint,acknowledgedEditWatermark:sequence,isCurrent:()=>!disposed&&account===active&&generation===epoch&&state.records===records&&state.collections===collections&&state.statuses===statuses&&state.workspace===workspace&&state.revision===revision&&acknowledgedSequence===sequence&&sourceArchiveFingerprint===fingerprint}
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
    context:()=>({active:account,epoch:generation,visible:appActive&&!disposed}),
    current:({active,epoch})=>!disposed&&account===active&&generation===epoch,
    adopt:adoptDurableReceipt,changed:emit,timers,now,makeId:()=>globalThis.crypto.randomUUID(),
  })
  const emitSync = () => { if (!disposed) for (const listener of syncListeners) { try { listener(clone(syncState())) } catch { /* A progress listener cannot fail a source read. */ } } }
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
    return new NextcloudClient({serverUrl: active.serverUrl, username: active.username, accountUser: active.username}, {accountKey: cacheKey(active), authentication: 'delegated', davReadMode: nextCapabilities.davReadMode, davConcurrentReads:isNative ? 2 : 1, fileLookupMode: nextCapabilities.davReadMode==='report'?'search':'notes-propfind', onDiagnostic: event => diagnostics.record(event), fetch: createSsoFetch(transport, active, nextCapabilities), ...(makeResourceCache ? {resourceCache: makeResourceCache(active, () => account === active && !disposed)} : {})})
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
  const updateTransport = value => {
    const next = transportCapabilities(value)
    if (client && capabilities.davReadMode === next.davReadMode && capabilities.nativeEdits === next.nativeEdits) return
    restoredDavCheckpoint = client?.davCheckpoint?.() || restoredDavCheckpoint
    capabilities = next
    client = createClient(account, capabilities)
    client.primeFileMetadata?.(state.records)
    if (restoredDavCheckpoint) client.primeDavState?.({accountKey: cacheKey(account), records: state.records, collections: state.collections, checkpoint: restoredDavCheckpoint})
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
    completedCalendarHistory = undefined
    acknowledgedSequence = 0; sourceArchiveFingerprint = undefined
    acknowledgedReady = false; retrySavedSources = undefined; deferredSourceTransfer = undefined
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
    sourceEdits = new Map()
    noteTagEdits = new Map()
    collectionLabelEdits = new Map()
    state = empty()
    nativeWriteSources.clear()
    authorized = false; lastAttempts = {}; requestedSources.clear(); lastForegroundEntry = -Infinity; lastCleanPlannerSync = -Infinity
    deferredEntry = false; pendingOnline = false; pendingEntry = false
    syncState().restoring = Boolean(account)
    if (!account) return
    state.mode = 'live'
    state.connection = withAuthorizationMethod({connected: false, serverUrl: active.serverUrl, username: active.username}, authorizationMethod)
    state.theme = launchHints?.read?.(cacheKey(active))
    if (launch) try {
      const checkpointStarted = performanceNow()
      const saved = await cache.load(launchKey(active), value => checkedLaunchCheckpoint(value, cacheKey(active)))
      if (epoch !== generation) return
      if (saved) {
        const verified = cache.validatedLoads ? saved : checkedLaunchCheckpoint(saved, cacheKey(active))
        state = applyReadDenials({...state, ...verified.state, metadata: {ready: false}},readDenials,active.serverUrl)
        diagnostics.record({kind:'restore',stage:'first-checkpoint',durationMs:performanceNow()-checkpointStarted,count:state.records.length,success:true})
      }
    } catch { /* Disposable first-paint cache; the durable stores remain authoritative. */ }
    if (epoch !== generation) return
    if (Array.isArray(readDenials) && readDenials.some(denial => denial?.code === 'AUTH')) acceptAppearance(undefined, active, epoch)
    else void restoreAppearance(active, epoch)
    durable.schedule(0)
    updateTransport(capabilities)
    const requireActive = () => { if (account !== active) throw problem('The selected Nextcloud account changed.', 'CANCELLED') }
    scheduler = createSchedulingJournal({cache, key: schedulingKey(active), context: {
      snapshot, resolve: resolveId, measure: measureEvent,
      state: () => { requireActive(); return state },
      record: id => { requireActive(); return state.records.find(record => record.id === resolveId(id)) },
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
    const store = makeMetadataStore({cache, key: metadataKey(active), client: metadataClient, isActive: () => account === active})
    metadata = store
    const journal = scheduler
    const edits = acknowledgedEdits
    const restorationStart = deferRestoration()
    // Read the tiny network policy independently. Foreground authorization can
    // overlap the much larger source archive without bypassing Wi-Fi-only rules.
    settingsPending = Promise.resolve(restorationStart).then(() => epoch === generation && account === active ? cache.load(syncSettingsKey(active)) : undefined).then(value => calendarPreferences(value), () => calendarPreferences())
    const current = () => !disposed && epoch === generation && account === active && metadata === store
    const settled = work => work.then(value => ({status:'fulfilled',value}), reason => ({status:'rejected',reason}))
    const local = (work, message) => settled(boundedLocal(work, message))
    const restoreOutcome = result => result?.status === 'rejected'
      ? {success:false,code:DIAGNOSTIC_ENUMS.code.includes(result.reason?.code) ? result.reason.code : 'CACHE_UNREADABLE'}
      : {success:true}
    const recordRestore = (stage, started, result, count) => diagnostics.record({
      kind:'restore',stage,durationMs:performanceNow()-started,...restoreOutcome(result),...(count === undefined ? {} : {count}),
    })
    const archiveKey = cacheKey(active)
    let recoveringSources, pendingArchive, pendingEdits
    const readEdits = () => {
      if (!pendingEdits) {
        const transfer = Promise.resolve().then(() => edits.load())
        pendingEdits = transfer
        void transfer.finally(() => {if (pendingEdits === transfer) pendingEdits = undefined}).catch(() => {})
      }
      return pendingEdits
    }
    const checkedEdits = () => local(readEdits(), 'Reading saved native edits timed out.')
    const readArchive = () => {
      if (!pendingArchive) {
        let fingerprint
        const validator = sourceCacheValidator(archiveKey, active.serverUrl, value => {fingerprint = sourceCacheFingerprint(value)})
        const transfer = Promise.resolve().then(async () => {
          const raw = await cache.load(archiveKey, validator)
          const archived = raw && (cache.validatedLoads ? raw : checkedSourceCache(raw, archiveKey, active.serverUrl))
          return {archived, fingerprint: archived && (fingerprint || sourceCacheFingerprint(archived))}
        })
        pendingArchive = transfer
        void transfer.finally(() => { if (pendingArchive === transfer) pendingArchive = undefined }).catch(() => {})
      }
      return pendingArchive
    }
    const restoreSources = (editsReady, initial) => recoveringSources ||= (async () => {
      const revision = sourceRestoreRevision
      const originalRecords = state.records, originalCollections = state.collections
      const originalStatuses = state.statuses
      const applicable = () => current() && sourceRestoreRevision === revision && state.records === originalRecords && state.collections === originalCollections
      const rawArchive = readArchive()
      const started = performanceNow()
      const result = await local(rawArchive, 'Reading saved sources took longer than expected.')
      if (current()) recordRestore('cache-read',started,result)
      const editsResult = await editsReady
      if (!applicable()) {
        const outcome = {status:'rejected',reason:{code:'CANCELLED'}}
        if (current()) recordRestore('source-restore',started,outcome,state.records.length)
        return outcome
      }
      const adopt = sourceResult => {
        const archived = sourceResult.status === 'fulfilled' ? sourceResult.value.archived : undefined
        let saved = archived || {version:1,accountKey:archiveKey,records:[],collections:[],statuses:[]}
        if (archived) sourceArchiveFingerprint = sourceResult.value.fingerprint
        acknowledgedSequence = Math.max(acknowledgedSequence, saved.acknowledgedSequence || 0)
        if (editsResult.status === 'fulfilled') {saved = edits.apply(saved); acknowledgedReady = true; acknowledgedSequence = Math.max(acknowledgedSequence, saved.acknowledgedSequence || 0)}
        if (!archived) {
          const recovered = new Map(saved.records.map(record => [record.id,record]))
          const collections = new Map(saved.collections.map(collection => [collection.id,collection]))
          saved.records = [...state.records.filter(record => !recovered.has(record.id) && !edits.excludes(record)), ...recovered.values()]
          saved.collections = [...state.collections.filter(collection => !collections.has(collection.id)), ...collections.values()]
        }
        saved = applyReadDenials(saved,readDenials,active.serverUrl)
        state.records = saved.records; state.collections = saved.collections
        restoredDavCheckpoint = saved.davCheckpoint
        completedCalendarHistory = calendarHistoryEvidence(saved.calendarHistoryDays)
        if (restoredDavCheckpoint) client.primeDavState?.({accountKey:archiveKey,records:state.records,collections:state.collections,checkpoint:restoredDavCheckpoint})
        if (!accountAppearance && saved.theme) state.theme = saved.theme
        state.statuses = restoreSourceStatuses(sources.map(source => {
          const archivedStatus=saved.statuses.find(status=>status?.source===source),launchStatus=originalStatuses.find(status=>status?.source===source)
          const timestamps = [archivedStatus?.lastSyncedAt,launchStatus?.lastSyncedAt].filter(value=>typeof value==='string'&&Number.isFinite(Date.parse(value))).sort((a,b)=>Date.parse(b)-Date.parse(a))
          return {...(archivedStatus||launchStatus||{source,state:'unavailable'}),lastSyncedAt:timestamps[0]}
        }),state.records)
        if (sourceResult.status === 'rejected') {
          const code = sourceResult.reason?.code === 'TIMEOUT' ? 'TIMEOUT' : 'CACHE_UNREADABLE'
          const message = code === 'TIMEOUT' ? 'Saved source data is still loading. The saved view remains available.' : 'Saved source data could not be read. Refresh to retry.'
          state.statuses = state.statuses.map(status => status.permissionDenied ? status : {...status,state:status.state === 'connected' ? 'connected' : 'error',errorCode:code,errorStage:'local-cache',message})
        }
      }
      adopt(result)
      const outcome = result.status === 'rejected' ? result : editsResult
      recordRestore('source-restore',started,outcome,state.records.length)
      if (result.status === 'rejected' || !acknowledgedReady) retrySavedSources = () => {
        if (pendingArchive || pendingEdits) return
        return restoreSources(acknowledgedReady ? editsReady : checkedEdits(), false)
      }
      else retrySavedSources = undefined
      if (result.status === 'rejected' && result.reason?.code === 'TIMEOUT') {
        const cachedRecords = state.records, cachedCollections = state.collections, watermark = acknowledgedSequence
        deferredSourceTransfer = rawArchive
        void rawArchive.then(value => {
          if (!current() || sourceRestoreRevision !== revision || state.records !== cachedRecords || state.collections !== cachedCollections || acknowledgedSequence !== watermark) return
          adopt({status:'fulfilled',value})
          recordRestore('source-restore',started,editsResult,state.records.length)
          if (acknowledgedReady) {retrySavedSources = undefined; queueLaunch(active,epoch)}
          emit()
        }).catch(() => {}).finally(() => {if (deferredSourceTransfer === rawArchive) deferredSourceTransfer = undefined})
      }
      if (!initial) emit()
      return outcome
    })().finally(() => { recoveringSources = undefined })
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
      const editsReady = checkedEdits()
      const sourcesReady = restoreSources(editsReady, true)
      const plannerReady = metadataRestorePending
      const settingsReady = local(settingsPending,'Reading settings timed out.').then(result => {
        if (!current()) return
        const settings = result.status === 'fulfilled' ? result.value : undefined
        syncState().settings = normalizeSyncSettings(settings)
        state.calendarHistoryDays = calendarPreferences(settings).calendarHistoryDays
        return result
      })
      const firstFailure = outcomes => outcomes.find(result => result?.status === 'rejected')
      const outcomes = await measure({kind:'restore',stage:'local-cache'},
        () => Promise.all([sourcesReady, plannerReady, settingsReady, local(journal.load(),'Reading saved calendar requests timed out.')]),
        results => restoreOutcome(firstFailure(results)))
      if (!current()) return
      const editsResult = await editsReady
      if (!current()) return
      if (editsResult.status === 'rejected') state.storage = {...state.storage,syncStatus:'error',errorCode:editsResult.reason?.code==='TIMEOUT'?'TIMEOUT':'CACHE_UNREADABLE',errorStage:'local-cache',message:'Saved native edits could not be recovered. Files are preserved and native editing is disabled.'}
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
  async function reconcileMetadata(store, active, epoch, isCurrent = () => true, stopped) {
    if (!store || epoch !== generation || account !== active || !isCurrent()) return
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
    const {records, remap, ...metadataState} = resolved
    // Reconciliation only changes canonical identity/dependency references. Do
    // not compare or serialize the large raw source documents to detect that.
    const references = record => [record.id, record.identity, record.nativeDependencies, record.nativeDependents, record.nativeRelatedIds]
    const changed = records.length !== recordsAtStart.length || records.some((record, index) => JSON.stringify(references(record)) !== JSON.stringify(references(recordsAtStart[index])))
    state = {...state, ...metadataState, records, recordIdAliases: Object.fromEntries(remap), statuses: state.statuses.map(status => ({...status, count: records.filter(record => record.source === status.source).length}))}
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
          await store.sync({isCurrent: current, stopped, onStage: next => {stage = next; diagnostics.record({kind:'planner',stage:next})}})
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
          lastCleanPlannerSync = now()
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
      if (epoch === generation && state.storage.syncStatus === 'pending') scheduleCloudSync()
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
    const value = launchCheckpoint(state, cacheKey(active))
    try {await disk(async () => { if (epoch === generation && account === active && isCurrent()) await cache.save(launchKey(active), value, {isCurrent}) });if(epoch===generation&&account===active&&isCurrent())widgetPublisher?.schedule()}
    catch {
      if (epoch === generation && account === active && isCurrent()) state.storage = {...state.storage, syncStatus: 'error', errorCode: 'CACHE_UNREADABLE', errorStage: 'local-cache', message: 'Changes are saved, but the quick-launch cache could not be updated. Check device storage; the durable planner is preserved.'}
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
  const archiveValue = (active, sequence = acknowledgedSequence) => compactSourceCache({accountKey:cacheKey(active), acknowledgedSequence:sequence, records:state.records,collections:state.collections,statuses:state.statuses,...(completedCalendarHistory!==undefined?{calendarHistoryDays:completedCalendarHistory}:{}),...(client?.davCheckpoint ? {davCheckpoint:client.davCheckpoint()} : {}),...(state.theme ? {theme:normalizeTheme(state.theme)} : {})})
  const archiveFingerprint = sourceCacheFingerprint
  const saveCache = async (active, epoch, strict = false, isCurrent = () => true) => {
    if (!acknowledgedReady || acknowledgedEdits?.invalid) return false
    try {
      await measure({kind:'cache',stage:'cache-write'}, async () => {
        await disk(async () => {
          if (epoch !== generation || !isCurrent()) return
          const value = archiveValue(active, Math.max(acknowledgedSequence, acknowledgedEdits.sequence)), fingerprint = archiveFingerprint(value)
          if (fingerprint !== sourceArchiveFingerprint) {await cache.save(cacheKey(active), value, {isCurrent}); sourceArchiveFingerprint = fingerprint}
        })
        await saveLaunch(active, epoch, isCurrent)
      })
      return epoch === generation && account === active && isCurrent()
    }
    catch (error) {
      if (epoch === generation && account === active && isCurrent() && error?.code !== 'CANCELLED') {
        const warning = {...state.storage, syncStatus: 'error', errorCode: undefined, errorStage: undefined, ...syncDiagnostic(error, 'local-cache'), message: 'Sources loaded, but the offline cache could not be saved on this device. Check available device storage and retry.'}
        state.storage = warning
        // Public first-paint data has no write bases. Preserve a usable readonly
        // launch even if the larger private archive cannot be persisted.
        await saveLaunch(active, epoch, isCurrent)
        if (epoch === generation && account === active && isCurrent()) {state.storage = warning; emit()}
      }
      if (strict) throw error
      return false
    }
  }
  const purgeCache = active => acknowledge(() => disk(async () => {
    lastReconciliation = undefined
    sourceArchiveFingerprint = undefined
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
    if (account === active) {acknowledgedEdits = createSourceEdits({cache,key:sourceEditsKey(active),accountKey:cacheKey(active),serverUrl:active.serverUrl}); await acknowledgedEdits.load()}
  }))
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
    state.collections = [...state.collections.filter(collection => !subset.includes(collection.source)), ...discovered]
    state.statuses = state.statuses.map(status => subset.includes(status.source) && (status.permissionDenied || status.revokedCollectionIds?.length || ['AUTH','PERMISSION'].includes(status.errorCode)) ? {...status, state:'unavailable', permissionDenied:undefined, revokedCollectionIds:undefined, errorCode:undefined, errorStage:undefined, message:'Source permissions verified · checking for updates.'} : status)
    for (const source of subset) {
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
      const adopt=()=>adoptCollections(value,selected,current,started,completedAt)
      if(restoreReady)void restoreReady.then(adopt).catch(()=>{})
      else adopt()
    }
    try {
      if (!current()) return
      const result=await Promise.race([readingClient.readSourceAccess({sources:selected,isActive:current,onCollections:publishCollections}),stopped,new Promise((_,reject)=>{timer=timers.setTimeout(()=>reject(problem('Checking source access timed out. Cached items remain available.','TIMEOUT')),30_000);timer?.unref?.()})])
      timers.clearTimeout(timer);timer=undefined
      if (!current()) return
      const errors=result?.errors||[],authorizationFailure=errors.find(error=>['AUTH','IDENTITY'].includes(error.code))
      if(authorizationFailure?.code==='AUTH'){await deniedAuthentication({active,epoch},problem('Nextcloud denied authorization.','AUTH'));return}
      if(authorizationFailure?.code==='IDENTITY'){requireReconnection({active,epoch},'Nextcloud returned a different account. Reconnect to verify the selected account; saved data is preserved.');return}
      if(restoreReady)await Promise.race([restoreReady,stopped])
      if (!current()) return
      for(const error of errors) {
        if(!selected.includes(error.source))continue
        if(error.permissionDenied||error.code==='PERMISSION') {
          nativeWriteSources.delete(error.source)
          state=applyReadDenials(state,[{source:error.source,code:'PERMISSION',collection:null}],active.serverUrl)
          await purgeCache(active)
          if(!current())return
          await saveCache(active,epoch,false,current)
        }
        state.statuses=state.statuses.map(status=>status.source===error.source?{...status,state:'error',errorCode:error.code,errorStage:'discovery',message:error.message}:status)
      }
      emit()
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
          if (missing.length) await refresh(missing, {isCurrent:current,davRetry:retry.progress})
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
  async function refresh(selected = sources, {verified = false, isCurrent = () => true, davRetry = {remaining: 8, verified: 0}} = {}) {
    await initialize()
    await hydrationPending
    if (!Array.isArray(selected) || !selected.length || selected.some(source => !sources.includes(source)) || new Set(selected).size !== selected.length) throw problem('Choose valid sources to refresh.', 'VALIDATION')
    if (disposed || !hostAvailable || !account || !isCurrent()) return snapshot()
    if (refreshPending) {
      for (const source of selected) if (!activePass?.sources.includes(source)) requestedSources.add(source)
      return refreshPending
    }
    const active = account, epoch = generation, readGeneration = sourceReadGeneration, calendarHistoryDays=state.calendarHistoryDays
    const firstDavSources = isNative ? selected.filter(source => ['tasks','calendar'].includes(source) && !state.statuses.find(status => status.source===source)?.lastSyncedAt) : []
    if (davContinuation?.sources.some(source => selected.includes(source))) clearDavContinuation()
    ++sourceRestoreRevision
    let valid = true, deadline, cancel, lastProgress = -Infinity, persistAfterTimeout = false, partialRevocation = false
    let davProgress, publishedDav = false, timedOutDav = [], pausedDav = false
    let revocationCleanup = Promise.resolve()
    const finishedSources = new Set()
    const currentRead = () => valid && !disposed && epoch === generation && account === active && readGeneration === sourceReadGeneration && calendarHistoryDays===state.calendarHistoryDays
    const startTime = now()
    diagnostics.record({kind:'source',stage:'start',count:selected.length})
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
    activePass = {sources: selected, cancel}
    const operation = (async () => {
      try {
        if (!verified && !await Promise.race([verifyAuthorization(currentRead), stopped])) return snapshot()
        if (!currentRead()) return snapshot()
        const editsAtStart = new Map(sourceEdits)
        const tagsAtStart = new Map(noteTagEdits)
        const labelsAtStart = new Map(collectionLabelEdits)
        const readingClient = client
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
        const onCollections = discovery => adoptCollections(discovery,selected,isActive,startTime)
        const onSource = (partial, complete = true) => {
          if (!isActive() || !partial?.statuses?.length) return
          const subset=partial.statuses.map(status=>status.source).filter(source=>selected.includes(source))
          if (!subset.length || subset.length!==partial.statuses.length) return
          const hasNewRevocation = partial.statuses.some(status => status.permissionDenied || status.revokedCollectionIds?.some(id =>
            complete || !state.statuses.find(previous => previous.source === status.source)?.revokedCollectionIds?.includes(id)))
          partial.statuses=partial.statuses.map(({cached,...status})=>status.state==='connected'?status:{...status,lastSyncedAt:state.statuses.find(old=>old.source===status.source)?.lastSyncedAt})
          const merged=mergeEditedRefresh(state,partial,editsAtStart,sourceEdits,tagsAtStart,noteTagEdits,subset,labelsAtStart,collectionLabelEdits)
          if (complete) for (const source of subset) finishedSources.add(source)
          certifySources(partial.statuses)
          state={...state,...merged,connection:{...state.connection,connected:nativeWriteSources.size>0||merged.statuses.some(status=>status.state==='connected')}}
          lastReconciliation=undefined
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
            revocationCleanup = Promise.all([revocationCleanup, purgeCache(active)]).then(() => {})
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
        const result = await Promise.race([readingClient.readAll({sources: selected, calendarHistoryDays, isActive, onProgress, onSource, onCollections, onDavProgress, onTheme}), stopped])
        if (!isActive()) return snapshot()
        timedOutDav = result.statuses.filter(status => status.errorCode === 'TIMEOUT' && !status.revokedCollectionIds?.length).map(status => status.source)
        if(result.statuses.some(status=>status.source==='calendar'&&status.state==='connected'))completedCalendarHistory=calendarHistoryDays
        result.statuses = result.statuses.map(({cached,...status}) => status.state === 'connected' ? status : {...status, lastSyncedAt: state.statuses.find(old => old.source === status.source)?.lastSyncedAt})
        const {records, collections, statuses} = mergeEditedRefresh(state, result, editsAtStart, sourceEdits, tagsAtStart, noteTagEdits, selected, labelsAtStart, collectionLabelEdits)
        certifySources(result.statuses)
        const connected = nativeWriteSources.size>0||statuses.some(status => status.state === 'connected')
        lastReconciliation = undefined
        state = {...state, records, collections, statuses, connection: withAuthorizationMethod({connected, serverUrl: active.serverUrl, username: active.username, ...(!connected ? {restoreError: statuses.some(status => status.errorCode === 'AUTH') ? 'Nextcloud authorization expired. Reconnect to refresh your sources.' : 'Sources could not be refreshed. Open Details to review the cause and retry.'} : {})}, state.connection.authorizationMethod)}
        if (!appearanceDenied && (result.statuses.some(status => status.errorCode === 'AUTH') || statuses.every(status => status.permissionDenied))) acceptAppearance(undefined, active, epoch)
        else if (!appearancePublished) onTheme(result)
        onProgress({stage: 'local-cache'})
        if (metadata && state.metadata.ready) await Promise.race([reconcileMetadata(metadata, active, epoch, currentRead, stopped), stopped])
        if (!currentRead()) return snapshot()
        if (result.cacheWarning) state.storage = {...state.storage, syncStatus: 'error', ...result.cacheWarning}
        if (statuses.some(status => status.permissionDenied || status.revokedCollectionIds?.length)) {
          try { await Promise.race([purgeCache(active), stopped]) }
          catch (error) { if (['TIMEOUT', 'CANCELLED'].includes(error?.code)) throw error; if (epoch === generation) state.storage.message = 'Revoked source content could not be cleared from the offline cache.' }
        }
        emit()
        onProgress({stage: 'local-cache'})
        const durable = await Promise.race([saveCache(active, epoch, false, currentRead), stopped])
        if (durable && currentRead() && typeof native.confirmSourceReads === 'function') await native.confirmSourceReads({accountName:active.name,sources:result.statuses.filter(status=>status.state==='connected'&&!status.permissionDenied&&!status.revokedCollectionIds?.length).map(status=>status.source)})
        for (const status of result.statuses) finishedSources.add(status.source)
        terminal(undefined, result.statuses.every(status=>status.state==='connected'))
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
        if ((persistAfterTimeout || partialRevocation || pausedDav && publishedDav) && epoch === generation && account === active) void revocationCleanup.then(() => saveCache(active,epoch,false,()=>!disposed&&epoch===generation&&account===active)).catch(()=>{})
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
      if (canContinue && remainingDav.length && davRetry.remaining > 0 && (davProgress?.downloaded > 0 || davProgress?.verified > davRetry.verified)) {
        clearDavContinuation()
        davContinuation = {account:active,epoch,history:calendarHistoryDays,sources:remainingDav,
          progress:{remaining:davRetry.remaining-1,verified:Math.max(davRetry.verified,davProgress.verified)}}
      }
      scheduleDavContinuation()
      if (epoch === generation && account === active) {emitSync(); emit()}
      if (requestedSources.size && appActive && epoch === generation && account === active) {
        const queued = [...requestedSources]; requestedSources.clear()
        const isCurrent = () => appActive && epoch === generation && account === active && readGeneration === sourceReadGeneration
        void gate.run(() => refresh(queued, {isCurrent})).catch(() => {})
      }
    }
    return snapshot()
  }
  function requireLive() {
    if (acknowledgedEdits?.invalid) throw problem('Saved native edits need recovery before another edit can be made. Existing files are preserved.', 'CACHE_UNREADABLE')
    if (syncState().restoring || !acknowledgedReady || !authorized || !hostAvailable || !account || !client || !state.connection.connected || state.connection.reconnectRequired || state.connection.recoveryOnly) throw problem('Connect and refresh Nextcloud first. Saved items remain read-only until verified.', 'UNAVAILABLE')
  }
  function requireSource(source) {
    requireLive()
    if (!nativeWriteSources.has(source)) throw problem('Verify this Nextcloud source before editing. Saved items remain read-only until its permissions are checked.', 'UNAVAILABLE')
  }
  function currentRecord(id, source, writable = true) {
    boundedString(id, 'Record id', 2048)
    if (writable) requireSource(source); else requireLive()
    const record = state.records.find(item => item.id === resolveId(id) && (!source || item.source === source))
    if (!record) throw problem('That record is no longer available. Refresh and try again.', 'UNAVAILABLE')
    if (writable && record.readonly) throw problem('This record is read-only in NextGlance.', 'PERMISSION')
    if (writable && durable.hasPendingRecord(record)) throw problem('This item has a pending edit. Wait for it to sync or review it before making this change.','CONFLICT')
    if (writable) currentCollection(record.collectionId, record.source)
    return record
  }
  function currentCollection(id, source) {
    requireSource(source); boundedString(id, 'Source collection', 2048)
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
  function nativeOperation(operation, work) {
    const creationSource = operation === 'createTask' ? 'tasks' : operation === 'createEvent' || operation === 'createLinkedEvent' ? 'calendar' : undefined
    const queuedAt = creationSource && diagnostics.summary().recording ? performanceNow() : undefined
    return gate.run(() => {
      const pending = mutationQueue.then(async () => {
        if (queuedAt !== undefined) diagnostics.record({kind:'source',source:creationSource,stage:'mutation-queue',durationMs:performanceNow()-queuedAt,success:true})
        await initialize()
        if (operation && (!hostAvailable || capabilities.nativeEdits !== 'notes-dates-scheduling')) return unavailable()
        requireLive()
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
  async function adoptRecord(record, context, previous, verifiedCollection, {tagOnly = false} = {}) {
    assertContext(context)
    if (state.statuses.some(status => status.source === record.source && (status.permissionDenied || status.revokedCollectionIds?.includes(record.collectionId)))) throw problem('Nextcloud access to this source changed. Refresh before editing again.', 'PERMISSION')
    const key = nativeKey(record), old = previous ? state.records.find(item => item.id === resolveId(previous.id)) : state.records.find(item => nativeKey(item) === key)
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
    let records = state.records.filter(item => nativeKey(item) !== key && item.id !== updated.id)
    const changedKeys = new Set([key])
    if (previous?.eventSeries) records = records.map(item => {
      const sibling = adoptCalendarSeriesEdit(item, previous, updated)
      if (sibling !== item) changedKeys.add(nativeKey(sibling))
      return sibling
    })
    state = {...state, collections, records: [...records, updated]}
    for (const changed of changedKeys) sourceEdits.set(changed, (sourceEdits.get(changed) || 0) + 1)
    if (keepProjection) lastReconciliation = {...priorProjection,records:state.records}
    else if (metadata) await reconcileMetadata(metadata, context.active, context.epoch)
    assertContext(context)
    state.statuses = state.statuses.map(status => ({...status, count: state.records.filter(item => item.source === status.source).length}))
    const stored = state.records.find(item => nativeKey(item) === key) || updated
    const collection = state.collections.find(item => item.id === stored.collectionId && item.source === stored.source)
    const acknowledgement = changedKeys.size > 1 ? state.records.filter(item => changedKeys.has(nativeKey(item))) : [stored]
    await persistAcknowledged(acknowledgement, collection, context)
    assertContext(context); emit()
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
        const value=archiveValue(context.active,sequence)
        await cache.save(cacheKey(context.active),value,{isCurrent:current});sourceArchiveFingerprint=archiveFingerprint(value)
      }})
    })
    queueLaunch(context.active,context.epoch)
  }
  async function adoptDeletedDav(result, record, collection, context) {
    assertContext(context)
    if (result?.deleted !== true) throw problem(`Nextcloud did not confirm ${record.kind} deletion. Refresh before retrying.`, 'NEXTCLOUD')
    cancelSourceReads()
    state.records = state.records.filter(item => nativeKey(item) !== nativeKey(record))
    lastReconciliation = undefined
    state.statuses = state.statuses.map(status => ({...status, count: state.records.filter(item => item.source === status.source).length}))
    try { await persistAcknowledged([record], collection, context, true) }
    catch {
      assertContext(context)
      const message = `The ${record.kind} was deleted in Nextcloud, but recovery data could not be saved. Refresh before retrying.`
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
  async function adoptCreated(source, saved, collection, context) {
    try {
      const stage = (name, work) => ['calendar','tasks'].includes(source) ? measure({kind:'source',source,stage:name},work) : work()
      const confirm = () => context.client.createdRecord(source, saved, collection)
      const {creationWarning, ...record} = await stage('confirmation', confirm)
      const adopt = () => adoptRecord(record, context, undefined, saved?.verifiedCollection)
      const created = await stage('local-adopt', adopt)
      return {...snapshot(), createdRecordId: created.id, ...(creationWarning || saved?.warning ? {creationWarning: creationWarning || saved.warning} : {})}
    } catch (error) {
      throw problem('The item was created in Nextcloud, but its local details could not be saved. Refresh this source before creating another item.', error.code === 'CANCELLED' ? 'CANCELLED' : 'CREATED_NOT_ADOPTED')
    }
  }
  async function adoptDurableReceipt(row, context) {
    assertContext(context)
    if (!acknowledgedReady||syncState().restoring||acknowledgedEdits?.invalid) return false
    const result=verifiedDurableOutcome(row,state)
    if (!result) return false
    const {record,alreadyCurrent,previous,collection,tempId}=result
    const denied=state.statuses.some(status=>status.source===record.source&&(status.permissionDenied||status.revokedCollectionIds?.includes(record.collectionId)))
    if (denied) return true
    const canApplyCollection=collection&&state.collections.some(item=>item.id===collection.id&&item.source===collection.source)
    let confirmed
    if (alreadyCurrent) {
      confirmed=state.records.find(item=>nativeKey(item)===nativeKey(record))
      if(!confirmed)return false
      const confirmedCollection=state.collections.find(item=>item.id===confirmed.collectionId&&item.source===confirmed.source)
      // The same version may be visible after an earlier failed local write.
      // Confirm its durable overlay before consuming the only upload receipt.
      await persistAcknowledged([confirmed],confirmedCollection,context)
    } else confirmed=await adoptRecord(record,context,previous,canApplyCollection?collection:undefined)
    if (tempId&&confirmed) state={...state,recordIdAliases:{...state.recordIdAliases,[tempId]:confirmed.id}}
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
    const current = state.records.find(item => item.id === resolveId(record.id))
    if (!current) throw problem('This note is no longer available.', 'UNAVAILABLE')
    if (JSON.stringify(current.fileTags) === JSON.stringify(result.tags)) return result
    const updated = {...current, fileTags: result.tags, tagDetails: result.tags, tags: [...new Set([...(current.tags?.includes('Favorite') ? ['Favorite'] : []), ...result.tags.map(tag => tag.title)])]}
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
      if (epoch === generation && account === active) syncState().background = result.background
    } catch {
      if (epoch === generation && account === active) syncState().background = {supported: true, scheduled: false, error: 'Android could not schedule background checks. Retry in Settings.'}
    }
    emitSync()
  }
  function dueSources(scheduling) {
    const settings=syncState().settings,selected=dueSyncSources(settings,state.statuses,lastAttempts,now(),scheduling)
    const last=lastAttempts.caldav
    if(settings.caldavMinutes>0&&completedCalendarHistory!==state.calendarHistoryDays&&(!Number.isFinite(last)||last>now()||now()-last>=settings.caldavMinutes*60_000)&&!selected.includes('calendar'))selected.push('calendar')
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
        if (state.storage.syncStatus === 'synced') {
          lastCleanPlannerSync = now()
          if (state.storage.lastSyncedAt) syncState().plannerVerifiedAt = state.storage.lastSyncedAt
        }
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
  async function adoptBackgroundRead(isCurrent) {
    if (!backgroundReadPending || typeof cache.loadChanged !== 'function' || typeof native.getSavedAccount !== 'function') return
    backgroundReadPending = false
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
    const changed=await cache.loadChanged(cacheKey(active))
    if (!current()) return
    if (!changed.changed || !changed.value || (changed.value.acknowledgedSequence||0)!==watermark) return
    let saved=cache.validatedLoads?changed.value:checkedSourceCache(changed.value,cacheKey(active),active.serverUrl)
    const savedHistory=calendarHistoryEvidence(saved.calendarHistoryDays)
    if(savedHistory!==history&&savedHistory!==completedCalendarHistory)return
    saved=applyReadDenials(acknowledgedEdits.apply(saved),descriptor.readDenials,active.serverUrl)
    // Reconcile against the current authoritative workspace; never replace it,
    // pending requests or local navigation from a background launch checkpoint.
    const resolved=await metadata.reconcileRecords(saved.records,{isCurrent:current})
    if (!current()) return
    const {records,remap,...metadataState}=resolved
    state={...state,...metadataState,records,collections:saved.collections,statuses:restoreSourceStatuses(saved.statuses,records),recordIdAliases:Object.fromEntries(remap)}
    if(!accountAppearance&&saved.theme)state.theme=saved.theme
    restoredDavCheckpoint=saved.davCheckpoint
    completedCalendarHistory=calendarHistoryEvidence(saved.calendarHistoryDays)
    if(restoredDavCheckpoint)client?.primeDavState?.({accountKey:cacheKey(active),records:state.records,collections:state.collections,checkpoint:restoredDavCheckpoint})
    sourceArchiveFingerprint=sourceCacheFingerprint(changed.value)
    lastReconciliation=undefined
    changed.confirm?.()
    diagnostics.record({kind:'restore',stage:'publication',count:records.length,success:true})
    emit()
  }
  async function resumeSync(reason) {
    if (!['open', 'resume', 'timer', 'online'].includes(reason)) throw problem('Invalid refresh trigger.', 'VALIDATION')
    await initialize()
    if (disposed || !appActive || loginPaused() || !hostAvailable || !account || state.connection.reconnectRequired || state.connection.recoveryOnly) return snapshot()
    const entering = reason === 'open' || reason === 'resume'
    if (entering||reason==='online') {durable.wake();scheduleDavContinuation()}
    if (resumePending) {
      if (entering && resumePass?.generation !== sourceReadGeneration) pendingEntry = true
      if (reason === 'online' && deferredEntry) pendingOnline = true
      return snapshot()
    }
    const entryWork = entering && !recentlyChecked(lastForegroundEntry) || reason === 'online' && deferredEntry
    if (entering && entryWork) deferredEntry = true
    const active = account, epoch = generation, foregroundGeneration = sourceReadGeneration
    const currentEntry = () => !disposed && appActive && !loginPaused() && epoch === generation && account === active && sourceReadGeneration === foregroundGeneration
    let cancel
    const stopped = new Promise((_, reject) => {cancel = () => reject(problem('Foreground checking was cancelled.', 'CANCELLED'))})
    const pass = resumePass = {cancel, generation: foregroundGeneration}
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
      // A late private transfer may still replace source data. Keep source
      // publication behind its fence while planner checks run independently.
      if (deferredSourceTransfer) await wait(deferredSourceTransfer.catch(() => {}))
    })()
    void restoreReady.catch(() => {})
    let checkStage = 'network'
    const operation = (async () => {
      try {
        const settings = await wait(settingsPending)
        if (disposed || !currentEntry()) return
        // Restoring the saved job policy is local work. It must not depend on
        // connectivity, a responsive SSO provider or the larger source archive.
        if (entering && (entryWork || !syncState().background.scheduled)) void configureBackground(active, epoch, settings)
        if (entering) void wait(metadataRestorePending).then(() => checkBackgroundPlanner(currentEntry, stopped)).catch(() => {})
        if (!currentEntry()) return
        const scheduling={independentAccessSources:typeof client?.readSourceAccess==='function'?independentAccessSources:[]}
        const restoring = syncState().restoring
        const due = restoring ? dueSyncSources(settings,state.statuses,lastAttempts,now(),scheduling) : dueSources(scheduling)
        const pendingPlanner = state.storage.syncStatus === 'pending' && (entering || reason === 'online')
        if (entering) diagnostics.record({kind:'restore',stage:'lifecycle-resume',count:due.length,completed:Number(entryWork || pendingPlanner || due.length > 0)})
        if (!entryWork && !due.length && !pendingPlanner) return
        const network = await wait(boundedLocal(networkStatus(), 'Network availability could not be checked.'))
        const policy = syncState().restoring ? settings : syncState().settings
        if (!currentEntry() || !network.connected || policy.wifiOnly && network.connectionType !== 'wifi') return
        checkStage = 'authorization'
        syncState().activity = {sources: [], stage: 'authorization', startedAt: stamp(), lastProgressAt: stamp(), completed: 0, message: 'Checking Nextcloud authorization.'}
        emitSync()
        const verified = await wait(verifyAuthorization(currentEntry))
        if (!verified || !currentEntry()) return
        delete syncState().activity; delete syncState().foregroundError; emitSync()
        if (entryWork || pendingPlanner) void gate.run(() => currentEntry() ? syncMetadata({automatic: true}) : undefined).catch(() => {})
        const earlyDue = syncState().restoring && entryWork ? dueSyncSources(settings,state.statuses,lastAttempts,now(),scheduling) : undefined
        const earlySources = earlyDue ? scheduling.independentAccessSources.filter(source => !earlyDue.includes(source) && !activePass?.sources.includes(source)) : []
        const accessChecks = []
        const checkAccess = (sources, ready) => {
          if (sources.length) accessChecks.push(gate.run(() => verifySourceAccess(sources,currentEntry,stopped,ready)).catch(error => {
            if(currentEntry()&&error?.code!=='CANCELLED')diagnostics.record({kind:'source',stage:'discovery',code:error?.code||'UNKNOWN',success:false})
          }))
        }
        checkAccess(earlySources,restoreReady)
        await restoreReady
        if (!currentEntry()) return
        const selected = dueSources(scheduling)
        if (entryWork) {deferredEntry = false; pendingOnline = false}
        const accessSources = entryWork ? scheduling.independentAccessSources.filter(source => !earlySources.includes(source) && !selected.includes(source) && !activePass?.sources.includes(source)) : []
        checkAccess(accessSources)
        const reading = selected.length ? gate.run(() => refresh(selected, {verified: true, isCurrent: currentEntry})) : undefined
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
        if (epoch === generation && account === active && !activePass) {delete syncState().activity; emitSync()}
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
    await initialize(); durable.wake();await hydrationPending
    await retrySavedSources?.()
    return refresh()
  })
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
    getState: async () => { await initialize(); return snapshot() },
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
    takeWidgetAction: async()=>{
      if(!widgets)return null
      await initialize();await hydrationPending
      if(!account||syncState().restoring||acknowledgedEdits?.invalid)return null
      const active=account,epoch=generation,value=await widgets.consumeAction({accountKey:cacheKey(active)})
      if(account!==active||generation!==epoch)throw problem('The selected account changed. Open the widget again.','CANCELLED')
      if(value?.readDenials?.length){
        const denied=applyReadDenials({...state},value.readDenials,active.serverUrl)
        ++sourceAccessGeneration
        for(const entry of value.readDenials)nativeWriteSources.delete(entry.source)
        state={...state,records:denied.records,collections:denied.collections,statuses:denied.statuses}
        if (value.readDenials.some(denial => denial.code === 'AUTH')) acceptAppearance(undefined, active, epoch)
        emit()
      }
      const resolved=resolveWidgetAction(value,state,{accountKey:cacheKey(active),now:now(),timeZone,locale})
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
        deferredEntry = false; pendingOnline = false; pendingEntry = false; backgroundReadPending = true
        if (state.connection.authorizationMethod === 'direct') backgroundPlannerPending = true
        clearCloudTimer(); cancelSourceReads('CANCELLED',true); cancelPlanner(); requestedSources.clear(); emitSync()
        durable.schedule(0)
        if (isNative) diagnostics.record({kind:'restore',stage:'lifecycle-background',success:true})
        else {lastForegroundEntry = -Infinity; diagnostics.stop('background')}
      }
      else {durable.schedule(0);queueAuthorizationRefresh();scheduleDavContinuation()}
    },
    setSyncSettings: settings => gate.run(()=>changeSettings(async () => {
      const checked = validateSyncSettings(settings)
      await initialize(); await hydrationPending
      if (!account) throw problem('Connect an account before changing sync settings.', 'UNAVAILABLE')
      const active = account, epoch = generation
      await cache.save(syncSettingsKey(active), {...checked,calendarHistoryDays:state.calendarHistoryDays})
      if (epoch !== generation || account !== active) throw problem('The account changed.', 'CANCELLED')
      syncState().settings = checked
      await configureBackground(active, epoch); emit()
      return snapshot()
    })),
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
        await cache.save(syncSettingsKey(active),{...syncState().settings,calendarHistoryDays:checked})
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
          try { await purgeCache(active) }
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
      const category = collection ? collection.remote?.category ?? '' : input.category === undefined ? '' : boundedString(input.category, 'Note category', 200, true)
      const saved = await context.client.createNote({title, content, category})
      try {
        const {creationWarning, ...record} = await context.client.createdRecord('notes', saved, collection)
        const created = await adoptRecord(record, context)
        return {...snapshot(), createdRecordId: created.id, ...(creationWarning || saved?.warning ? {creationWarning: creationWarning || saved.warning} : {})}
      } catch (error) {
        throw problem('The note was created in Nextcloud, but its local details could not be saved. Refresh Notes before creating another note.', error.code === 'CANCELLED' ? 'CANCELLED' : 'CREATED_NOT_ADOPTED')
      }
    }),
    updateNote: input => nativeOperation('updateNote', async context => {
      inputObject(input)
      const record = currentRecord(input.id, 'notes'), change = noteUpdate(input)
      return commitRecord(record, await context.client.updateNote({...change, etag: change.etag ?? record.etag}, record), context)
    }),
    readNote: input => gate.run(async () => {
      await initialize(); inputObject(input)
      const record = currentRecord(input.id, 'notes', false), context = {active: account, epoch: generation, client}
      try {
        const note = await context.client.readNote(record); assertContext(context)
        return {id: record.id, title: note.title, content: note.content, category: note.category, etag: note.etag, readonly: Boolean(note.readonly)}
      } catch (error) { await deniedAuthentication(context, error); throw error }
    }),
    readNoteTags: input => nativeOperation(null, async context => {
      inputObject(input)
      const record = currentRecord(input.id, 'notes', false)
      return rememberTags(record, await context.client.readNoteTags(record), context)
    }),
    setNoteTags: input => nativeOperation('setNoteTags', async context => {
      inputObject(input)
      const record = currentRecord(input.id, 'notes')
      return rememberTags(record, await context.client.setNoteTags(input, record), context)
    }),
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
        state = {...state,collections,records:state.records.map(item=>item===current?{...updated,id:current.id}:item)}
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
      for(const field of ['start','due'])if(input[field]!==undefined)change[field]=boundedString(input[field],'Card date',80,true)
      return adoptCreated('deck',await context.client.createCard(change,collection),collection,context)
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
      const collection=currentCollection(input.collectionId,'calendar')
      if(!metadata||!state.metadata.ready)throw problem('Load your saved planner before creating an event.','METADATA_NOT_READY')
      const change=Object.fromEntries(['title','start','end','allDay','description','location','reminders','attendees','busy','repeat','tags'].filter(key=>input[key]!==undefined).map(key=>[key,input[key]]))
      const saved=await measureEvent('native-write',()=>context.client.createEvent(change,collection))
      return adoptCreated('calendar',saved,collection,context)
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
    }),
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
    deleteEvent: input=>nativeOperation('deleteEvent',async context=>{
      inputObject(input);const {record,collection}=eventRecord(input.id,'deleteEvent')
      return adoptDeletedDav(await context.client.deleteEvent({id:record.id},record,collection), record, collection, context)
    }),
    deleteTask: input => nativeOperation('deleteTask', async context => {
      inputObject(input)
      checkExpectedAccount(inputObject(input.expectedAccount))
      const record = currentRecord(input.id, 'tasks'), collection = currentCollection(record.collectionId, 'tasks')
      if (record.id !== input.id || record.etag !== input.etag) throw problem('This task changed. Refresh and review it before deleting.', 'CONFLICT')
      if (taskDeleteOperation(record, [collection]) !== 'deleteTask') throw problem('This task cannot be deleted in NextGlance.', 'PERMISSION')
      return adoptDeletedDav(await context.client.deleteTask({id: input.id, etag: input.etag}, record, collection), record, collection, context)
    }),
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
    syncWorkspace: () => gate.run(async () => {await initialize();durable.wake();return syncMetadata()}),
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
      const enqueue=()=>gate.run(()=>acknowledgedReady&&!acknowledgedEdits?.invalid&&!state.connection.recoveryOnly ? durable.enqueue(operation,input,{active:account,epoch:generation},()=>state,resolveId) : undefined)
      const saved=await (operation==='createTask'&&input?.requireRemote===false ? measure({kind:'source',source:'tasks',stage:'cache-write'},enqueue,result=>({success:Boolean(result)})) : enqueue())
      if (!saved && input?.requireRemote === false) throw problem('This edit cannot be saved on this device right now. Keep your draft and try again when its destination is available.','UNAVAILABLE')
      if (!saved) return interactive(input)
      return {...snapshot(),queuedNativeEditId:saved.id,...(!saved.record?{createdRecordId:saved.optimistic.id}:{})}
    }
  }
  return {...api,retryNativeEdit:async input=>{await initialize();await durable.action('retry',input?.id);return snapshot()},
    discardNativeEdit:async input=>{await initialize();await durable.action('discard',input?.id);return snapshot()}}
}
