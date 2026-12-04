// Opt-in, bounded operational evidence. Pick fields; never serialize caller objects.
export const DIAGNOSTIC_ENUMS = Object.freeze({
  kind: ['authorization', 'source', 'request', 'cache', 'projection', 'planner', 'restore', 'ui'],
  trigger: ['manual', 'open', 'resume', 'timer', 'online', 'continuation', 'background'],
  checkpointReason: ['missing', 'rejected', 'access-changed', 'restored', 'membership-checked', 'revision-changed', 'expired-token', 'unsupported-report', 'change-report', 'coverage-changed', 'inventory-list'],
  source: ['tasks', 'calendar', 'deck', 'notes', 'collectives', 'caldav', 'planner'],
  stage: ['start', 'finish', 'error', 'discovery', 'cache-read', 'cache-write', 'download', 'projection', 'local-cache', 'authorization', 'planner-read', 'planner-write', 'page', 'panel', 'frame', 'scroll', 'worker-ready', 'first-checkpoint', 'full-restore', 'publication', 'lifecycle-resume', 'lifecycle-background', 'mutation-queue', 'native-write', 'confirmation', 'local-adopt', 'attachment-picker', 'attachment-share', 'attachment-upload', 'attachment-verify', 'attachment-adopt', 'process-restart', 'activity-start', 'bridge-ready', 'worker-crash', 'request-queue', 'recording-checkpoint', 'planner-restore', 'source-restore', 'resume-decision', 'job-start', 'job-finish', 'visible-date-read', 'prefetch-date-read'],
  page: ['overview', 'calendar', 'timeline', 'board', 'list', 'settings'],
  method: ['GET', 'HEAD', 'PROPFIND', 'REPORT', 'PUT', 'POST', 'DELETE', 'MKCOL'],
  code: ['AUTH', 'PERMISSION', 'CANCELLED', 'TIMEOUT', 'NETWORK', 'FILES_TRANSPORT', 'OFFLINE', 'LIMIT', 'FORMAT', 'VALIDATION', 'SECURITY', 'CONFLICT', 'PLANNER_OVERLAP', 'PLANNER_READ_CHANGED', 'PLANNER_WRITE_CHANGED', 'UNAVAILABLE', 'NEXTCLOUD', 'REDIRECT', 'CACHE_FORMAT', 'CACHE_READ_FAILED', 'CACHE_WRITE_FAILED', 'CACHE_WRITE', 'CACHE_UNREADABLE', 'METADATA_NOT_READY', 'PREVIEW_HOST', 'PREVIEW_SESSION_EXPIRED', 'RECONNECT_REQUIRED', 'UNKNOWN'],
})
export const DIAGNOSTIC_NUMBERS = Object.freeze(['durationMs', 'count', 'bytes', 'completed', 'total', 'cacheHits', 'cacheMisses', 'downloads', 'frames', 'maxDelayMs', 'status'])
export function sanitizeDiagnosticInput(value) {
  if (!value || typeof value !== 'object' || !DIAGNOSTIC_ENUMS.kind.includes(value.kind)) return null
  const result = {kind: value.kind}
  for (const [field, options] of Object.entries(DIAGNOSTIC_ENUMS)) if (options.includes(value[field])) result[field] = value[field]
  for (const field of DIAGNOSTIC_NUMBERS) if (typeof value[field] === 'number' && Number.isFinite(value[field]) && value[field] >= 0 && value[field] <= 1e12) result[field] = Math.round(value[field] * 100) / 100
  if (typeof value.success === 'boolean') result.success = value.success
  return result
}
export const diagnosticDurationMs = platform => platform === 'android' ? 86_400_000 : 600_000

export function createPerformanceDiagnostics({now = () => performance.now(), wallNow, platform = 'unknown', appVersion = 'Development', canSaveFile = false} = {}) {
  const limit = diagnosticDurationMs(platform)
  const normalizedVersion=typeof appVersion === 'string' && /^(?:\d+\.\d+\.\d+|Development)$/.test(appVersion) ? appVersion : 'Development'
  const stopReasons=['manual', 'duration', 'background', 'account-change']
  let recording = false, start = 0, wallStart = 0, elapsed = 0, lastAt = 0, dropped = 0, stopReason, events = []
  const setStart = (offset=0) => {start=now()-offset;wallStart=(wallNow?.()??0)-offset}
  const timestamp = () => lastAt = Math.max(lastAt, Math.min(limit, Math.max(0, now() - start, wallNow ? wallNow()-wallStart : 0)))
  const stop = (reason = 'manual') => { if (recording) {elapsed = timestamp(); recording = false; stopReason = elapsed >= limit ? 'duration' : stopReasons.includes(reason) ? reason : 'manual'}; return summary() }
  const summary = () => {
    if (recording && timestamp() >= limit) {elapsed = limit; recording = false; stopReason = 'duration'}
    return {recording, elapsedMs: recording ? timestamp() : elapsed, eventCount: events.length, dropped, canSaveFile: Boolean(canSaveFile), ...(stopReason ? {stopReason} : {})}
  }
  const clear = () => {recording = false; start = 0; elapsed = 0; lastAt = 0; dropped = 0; stopReason = undefined; events = []; return summary()}
  const append = (safe, atMs) => {
    if (events.length >= 5000) {events.shift(); dropped++}
    events.push({atMs, ...safe})
  }
  const report = () => ({format: 'nextglance-diagnostics', version: 1, appVersion:normalizedVersion,
    platform: ['android', 'windows', 'preview', 'unknown'].includes(platform) ? platform : 'unknown',
    summary: summary(), events: [...events].sort((a, b) => a.atMs - b.atMs)})
  function restore(checkpoint,gapMs=0) {
    if (platform!=='android' || typeof checkpoint!=='string' || checkpoint.length>2_000_000 || !Number.isFinite(gapMs) || gapMs<0) return summary()
    let value
    try {value=JSON.parse(checkpoint)} catch {return summary()}
    const saved=value?.summary
    if(value?.format!=='nextglance-diagnostics'||value.version!==1||value.platform!==platform||value.appVersion!==normalizedVersion||
      typeof saved?.recording!=='boolean'||!Number.isFinite(saved.elapsedMs)||saved.elapsedMs<0||saved.elapsedMs>limit||
      !Number.isSafeInteger(saved.dropped)||saved.dropped<0||!Array.isArray(value.events)||value.events.length>5000||saved.eventCount!==value.events.length)return summary()
    const safe=[]
    for(const item of value.events){
      const event=sanitizeDiagnosticInput(item)
      if(!event||!Number.isFinite(item.atMs)||item.atMs<0||item.atMs>saved.elapsedMs)return summary()
      safe.push({atMs:item.atMs,...event})
    }
    elapsed=Math.min(limit,saved.elapsedMs+(saved.recording?gapMs:0));lastAt=elapsed
    recording=saved.recording&&elapsed<limit
    stopReason=recording?undefined:elapsed>=limit?'duration':stopReasons.includes(saved.stopReason)?saved.stopReason:'manual'
    dropped=saved.dropped;events=safe;setStart(elapsed)
    return summary()
  }
  return {
    start: () => {clear(); setStart(); recording = true; return summary()}, stop, clear, summary, restore,
    checkpoint: () => JSON.stringify(report()),
    recentFailures: (limit=8) => events.filter(event=>event.success===false||event.code).slice(-Math.max(1,Math.min(20,limit))).reverse().map(event=>({...event})),
    record: value => {
      if (!summary().recording) return
      const safe = sanitizeDiagnosticInput(value)
      if (!safe) return
      append(safe, timestamp())
    },
    // Trusted transport adapter only. Public event input cannot set timestamps.
    recordAt: (value, relativeMs) => {
      if (!summary().recording || !Number.isFinite(relativeMs)) return
      const safe = sanitizeDiagnosticInput(value)
      if (!safe) return
      append(safe, Math.max(0, Math.min(timestamp(), relativeMs)))
    },
    // Trusted bounded transport accounting, never a public event field.
    recordDropped: count => {
      if (!summary().recording || !Number.isSafeInteger(count) || count < 0 || count > 5000) return
      dropped = Math.min(Number.MAX_SAFE_INTEGER, dropped + count)
    },
    read: () => JSON.stringify(report(), null, 2),
  }
}
