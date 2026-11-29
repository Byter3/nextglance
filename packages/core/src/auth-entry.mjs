import {canRefreshSources} from './source-refresh.mjs'

/** Authorization and source health are separate. Hosts explicitly flag lost credentials. */
export function isConnectionAuthorized(connection) {
  return canRefreshSources(connection)
}

export function browserPollCanRetry({nativeAndroid, code}) {
  return nativeAndroid === true && (code === 'NETWORK' || code === 'TIMEOUT')
}

/** Lifecycle and button events can check the same attempt without starting
 * simultaneous polls or reopening the browser. */
export function createBrowserAuthorizationChecks({poll, onPending, onSuccess, onFailure, canCheck, timers = globalThis}) {
  let attempt, timer
  const stop = () => { timers.clearTimeout(timer); attempt = undefined }
  const schedule = delay => { timer = timers.setTimeout(() => { void check() }, delay) }
  async function check() {
    const current = attempt
    if (!current || current.checking || !canCheck(current.nativeAndroid)) return
    timers.clearTimeout(timer)
    current.checking = true
    let result
    try { result = await poll(current.flowId) }
    catch (error) {
      if (attempt !== current) return
      const retry = browserPollCanRetry({nativeAndroid: current.nativeAndroid, code: error?.code})
      if (!retry) stop()
      onFailure(error, retry)
      return
    } finally { current.checking = false }
    if (attempt !== current) return
    if (result.pending) { onPending(); schedule(2000); return }
    stop()
    onSuccess(result.state)
  }
  return {
    start(flowId, nativeAndroid) { stop(); attempt = {flowId, nativeAndroid, checking: false}; schedule(1800) },
    check,
    stop,
  }
}

/** A startup prompt never initiates external authorization or runs on background updates. */
export function connectionEntry({connection, mobileHost=false, nativeFilesAvailable=false, initialStartup=false}={}) {
  const nativeFiles=mobileHost===true&&nativeFilesAvailable===true
  const method=nativeFiles?connection?.authorizationMethod:undefined
  return {
    promptReconnect:Boolean(mobileHost&&initialStartup&&connection?.serverUrl&&connection?.username&&!isConnectionAuthorized(connection)),
    primary:nativeFiles?'files':'browser',
    browserLabel:nativeFiles?'Sign in using browser':'Sign in with Nextcloud',
    ...(method==='files'?{methodLabel:'Nextcloud Files connection'}:method==='direct'?{methodLabel:'Direct connection to Nextcloud'}:{}),
    ...(method==='files'&&connection.serverUrl&&connection.username&&!connection.recoveryOnly?{canSwitchDirect:true}:{}),
  }
}
