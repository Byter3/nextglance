// Capability, account, permission and the reviewed revision are independent
// host checks. This predicate can also run on the sanitized display row.
export function davDeleteCandidate(record) {
  if (!record || record.id?.startsWith('pending:') || typeof record.etag !== 'string' ||
      !/^"[\x21\x23-\x7e\x80-\xff]{1,998}"$/.test(record.etag)) return false
  if (record.eventSeries || record.remote?.recurrenceId || record.remote?.eventStructure ||
      record.remote?.invalidScheduling || record.eventScheduling?.attendees?.length ||
      (record.eventScheduling && record.eventScheduling.role !== 'none')) return false
  return record.kind === 'task' && record.source === 'tasks' ||
    record.kind === 'event' && record.source === 'calendar' && record.eventAccess?.delete !== false
}

const instant = value => {
  if (!value) return null
  if (typeof value !== 'string' || value.length === 10) return value
  const time = Date.parse(value)
  return Number.isFinite(time) ? time : value
}
const items = arr => (arr || []).slice().sort()

// Compare user content after a *verified predecessor* only. A matching title
// or matching dates alone cannot authorize adoption of a different version.
function reviewedContent(r) {
  const values = [r.source,r.kind,r.collectionId,r.title,r.body??'',instant(r.start),
    r.color||'',items(r.tags),r.location??'',items(r.reminders),r.unsupportedReminderCount??0]
  return r.kind === 'task'
    ? [...values,instant(r.due),!!r.completed,r.status||'NEEDS-ACTION',r.percentComplete??0,r.priority??0]
    : [...values,instant(r.end),!!r.allDay,r.busy!==false]
}

export function matchesReviewedDavDelete(reviewed, candidate) {
  const remote = reviewed?.remote
  return Boolean(davDeleteCandidate(reviewed) && davDeleteCandidate(candidate) &&
    remote?.href && remote.uid && remote.href===candidate.remote?.href && remote.uid===candidate.remote.uid &&
    JSON.stringify(reviewedContent(reviewed))===JSON.stringify(reviewedContent(candidate)))
}

export function davDeleteRoute({record,pending=[],local,live}) {
  const updates = pending.filter(edit => edit.recordId === record.id)
  if (updates.some(edit => edit.status === 'review' || /^(delete|create)/.test(edit.operation))) return null
  if (local && davDeleteCandidate(record)) return 'local'
  return live && !updates.length ? 'live' : null
}
