/** Native event detail rules. Omitted fields are deliberately not defaulted. */
export const EVENT_REPEATS = Object.freeze(['none', 'daily', 'weekly', 'monthly', 'yearly']);
/** Preview only the simple FREQ rules offered at creation. Rebase each
 * candidate on DTSTART so an invalid month or leap day never shifts the rule. */
export function nextRepeatStarts(start,repeat) {
  if (!start || !EVENT_REPEATS.includes(repeat) || repeat === 'none') return [];
  const allDay = /^\d{4}-\d{2}-\d{2}$/.test(start);
  const first = new Date(allDay ? start+'T00:00:00Z' : start);
  if (!Number.isFinite(+first) || (!allDay && !start.endsWith('Z'))) return [];
  const next = [];
  for (let step=1; next.length<3 && step<=24; step++) {
    const date = new Date(+first);
    if (repeat === 'yearly') date.setUTCFullYear(first.getUTCFullYear()+step);
    else if (repeat === 'monthly') date.setUTCMonth(first.getUTCMonth()+step);
    else date.setUTCDate(first.getUTCDate()+step*(repeat==='weekly'?7:1));
    if ((repeat==='monthly'||repeat==='yearly') && date.getUTCDate()!==first.getUTCDate()) continue;
    if (!Number.isFinite(+date)) break;
    next.push(allDay ? date.toISOString().slice(0,10) : date.toISOString());
  }
  return next;
}

export function normalizeEventReminders(value) {
  if (!Array.isArray(value) || value.length > 5 || Array.from(value).some(minutes => !Number.isInteger(minutes) || minutes < 0 || minutes > 40320) || new Set(value).size !== value.length) throw new TypeError('Choose up to five different reminders, from 0 to 40320 whole minutes before the event.');
  return [...value].sort((left, right) => left - right);
}

export function normalizeEventDetails(input, {requireTitle = false} = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('Choose valid event details.');
  const result = {};
  for (const [key, limit] of [['title', 500], ['location', 2000], ['description', 500000]]) {
    if (input[key] === undefined && !(key === 'title' && requireTitle)) continue;
    const value = input[key];
    const normalized = typeof value === 'string' && key === 'title' ? value.trim() : value;
    if (typeof normalized !== 'string' || normalized.includes('\0') || normalized.length > limit || key === 'title' && !normalized) throw new TypeError(`Event ${key} is missing or too long.`);
    result[key] = normalized;
  }
  if (input.reminders !== undefined) result.reminders = normalizeEventReminders(input.reminders);
  if (input.busy !== undefined) {
    if (typeof input.busy !== 'boolean') throw new TypeError('Choose Busy or Free.');
    result.busy = input.busy;
  }
  if (input.repeat !== undefined) {
    if (!EVENT_REPEATS.includes(input.repeat)) throw new TypeError('Choose a supported repeat interval.');
    result.repeat = input.repeat;
  }
  return result;
}

export function linkedEventDescription(record) {
  const title = typeof record?.title === 'string' ? record.title : '';
  const source = typeof record?.collectionTitle === 'string' && record.collectionTitle ? record.collectionTitle : record?.source === 'deck' ? 'Deck' : 'Tasks';
  const lines = [`Scheduled work: ${title}`, `Source: ${source}`];
  if (typeof record?.url === 'string') {
    try {
      const url = new URL(record.url);
      if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) lines.push(url.href);
    } catch { /* A missing safe native URL does not invent a reference. */ }
  }
  return lines.join('\n');
}

export function newEventDetails(record) {
  return {title: record?.title || '', location: '', description: record ? linkedEventDescription(record) : '', reminders: [15], busy: true, repeat: 'none'};
}

/** Update the verified series representation while retaining occurrence identity and dates. */
export function adoptCalendarSeriesEdit(candidate, previous, saved) {
  if (!candidate?.eventSeries || !previous?.remote?.href || !previous.remote.uid || !saved?.eventSeries ||
      saved.remote?.href !== previous.remote.href || saved.remote?.uid !== previous.remote.uid || candidate.source !== 'calendar' ||
      candidate.collectionId !== previous.collectionId || candidate.etag !== previous.etag ||
      candidate.remote?.href !== previous.remote?.href || candidate.remote?.uid !== previous.remote?.uid) return candidate;
  const master=saved.eventSeries.masterDetails || {title:saved.title,body:saved.body,location:saved.location,
    reminders:saved.reminders,unsupportedReminderCount:saved.unsupportedReminderCount,busy:saved.busy};
  const isException=Boolean(candidate.eventSeries.masterDetails);
  return {...candidate, ...(isException ? {} : master),
    eventSeries:{...saved.eventSeries,occurrenceId:candidate.remote.recurrenceId,masterDetails:isException?master:undefined},
    etag: saved.etag, eventAccess: saved.eventAccess, remote: {...candidate.remote, raw: saved.remote.raw}};
}
