import ICAL from 'ical.js';
import {eventAlarmDetails} from './event-alarms.mjs';

const excluded = ['rdate','exrule','organizer','attendee'];
const ruleFields = new Set(['freq','interval','count','until','wkst','byday','bymonthday','bymonth','bysetpos']);
const frequencies = new Set(['DAILY','WEEKLY','MONTHLY','YEARLY']);
const dateValue = value => value.isDate ? value.toString() : value.toJSDate().toISOString();

/** Describe a personal series without changing its rule or expanding it. */
export function editableEventSeries(calendar) {
  if (calendar.name !== 'vcalendar' || calendar.hasProperty('method')) return;
  const parts = calendar.getAllSubcomponents(), events = parts.filter(part => part.name === 'vevent');
  if (parts.some(part => !['vtimezone','vevent'].includes(part.name))) return;
  const masters = events.filter(part => !part.hasProperty('recurrence-id'));
  if (masters.length !== 1 || masters[0].getAllProperties('rrule').length !== 1) return;
  const master = new ICAL.Event(masters[0]), rule = master.component.getFirstPropertyValue('rrule').toJSON();
  if (!frequencies.has(rule.freq) || Object.keys(rule).some(key => !ruleFields.has(key)) ||
      !master.uid || !master.startDate || !master.endDate || master.component.getFirstPropertyValue('status') === 'CANCELLED') return;
  const overrides = new Map(), zone = master.startDate.zone.tzid;
  for (const part of events) {
    if (part.getAllProperties('uid').length !== 1 || part.getFirstPropertyValue('uid') !== master.uid ||
        excluded.some(key => part.hasProperty(key)) || part.getAllProperties('dtstart').length !== 1 ||
        part.getAllProperties('dtend').length + part.getAllProperties('duration').length > 1) return;
    if (part === master.component) continue;
    const rid = part.getFirstProperty('recurrence-id'), original = rid.getFirstValue();
    if (part.getAllProperties('recurrence-id').length !== 1 || rid.getParameter('range') ||
        ['rrule','exdate'].some(key => part.hasProperty(key)) || original?.isDate !== master.startDate.isDate ||
        original.zone.tzid !== zone || overrides.has(original.toString())) return;
    overrides.set(original.toString(),part);
  }
  const descriptor = {repeat:rule.freq.toLowerCase(), start:dateValue(master.startDate), end:dateValue(master.endDate), allDay:Boolean(master.startDate.isDate)};
  return {master, overrides, descriptor};
}

export function seriesMasterDetails(master) {
  return {title:master.summary || 'Untitled event',body:master.description || '',location:String(master.component.getFirstPropertyValue('location') || ''),
    busy:String(master.component.getFirstPropertyValue('transp') || '').toUpperCase() !== 'TRANSPARENT',...eventAlarmDetails(master.component)};
}

/** Resolve the original generated slot, never the displayed start of a moved exception. */
export function occurrenceForEdit(series,key) {
  const iterator = series.master.iterator();
  for (let index=0; index<20_000; index++) {
    const slot = iterator.next();
    if (!slot || slot.toString() > key) return;
    if (slot.toString() === key) return slot;
  }
}

function setSlotTime(component, name, time) {
  component.removeAllProperties(name);
  const property = component.addPropertyWithValue(name,time);
  if (!time.isDate && time.zone !== ICAL.Timezone.utcTimezone && time.zone !== ICAL.Timezone.localTimezone) property.setParameter('tzid', time.zone.tzid);
}

export function exceptionForEdit(calendar,series,slot) {
  const existing = series.overrides.get(slot.toString());
  if (existing) return existing;
  const component = new ICAL.Component(JSON.parse(JSON.stringify(series.master.component.toJSON())));
  calendar.addSubcomponent(component);
  for (const key of ['rrule','exdate']) component.removeAllProperties(key);
  setSlotTime(component,'recurrence-id',slot);
  setSlotTime(component,'dtstart',slot);
  if (component.hasProperty('dtend')) {
    const end = slot.clone(); end.addDuration(series.master.duration);
    setSlotTime(component,'dtend',end.convertToZone(series.master.endDate.zone));
  }
  return component;
}

/** Match the writable VEVENT payloads, allowing server revision stamps and content-line reordering. */
export function sameSeriesContent(expected,actual) {
  function content(component) {
    const properties = component.getAllProperties().filter(p => !['last-modified','dtstamp','created','sequence'].includes(p.name));
    return JSON.stringify([component.name,properties.map(property=>property.toICALString()).sort(),component.getAllSubcomponents().map(content).sort()]);
  }
  const events = calendar => calendar.getAllSubcomponents('vevent').map(content).sort();
  return expected && JSON.stringify(events(expected)) === JSON.stringify(events(actual));
}
