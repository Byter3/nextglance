import {creationDateInputs,creationDatePayload} from './creation-dates.mjs'
import {normalizeEventDetails} from './event-details.mjs'
import {normalizeEventAttendees,eventMailbox} from './event-scheduling.mjs'

export function eventEditorDraft(record,scope=record.eventSeries?.occurrenceId?'occurrence':'series'){
  const organizer=eventMailbox(record.eventScheduling?.organizer?.uri)
  const attendees=(record.eventScheduling?.attendees||[]).flatMap(item=>{const email=eventMailbox(item.uri);return email&&email!==organizer?[{email,...(item.name?{name:item.name}:{})}]:[]})
  const series=scope==='series'?record.eventSeries:undefined
  const dates=series||record, source=series?.masterDetails||record
  return {...creationDateInputs({start:dates.start,end:dates.end,allDay:dates.allDay===true},'event'),title:source.title,location:source.location||'',description:source.body||'',reminders:[...(source.reminders||[])],busy:source.busy!==false,repeat:record.eventSeries?.repeat||'none',attendees}
}
export function eventEditorFingerprint(record){
  return JSON.stringify([record.id,record.collectionId,record.etag,record.title,record.body,record.location,record.reminders,record.unsupportedReminderCount,record.start,record.end,record.allDay,record.readonly,record.busy,record.eventSeries,record.eventAccess,record.eventScheduling])
}
/** Omitted properties preserve native values, including all untouched alarms. */
export function eventEditorChanges(record,draft,scope){
  const baseline=eventEditorDraft(record,scope),details=normalizeEventDetails(draft,{requireTitle:true}),result={id:record.id,...(record.etag===undefined?{}:{etag:record.etag})}
  for(const key of ['title','location','description','busy'])if(draft[key]!==undefined&&draft[key]!==baseline[key])result[key]=details[key]
  if(JSON.stringify(draft.reminders)!==JSON.stringify(baseline.reminders))result.reminders=details.reminders
  if(JSON.stringify(draft.attendees||[])!==JSON.stringify(baseline.attendees))result.attendees=normalizeEventAttendees(draft.attendees)
  if(['start','end','allDay'].some(key=>draft[key]!==baseline[key]))Object.assign(result,creationDatePayload('event',draft))
  if(record.eventSeries&&('attendees' in result || 'start' in result && scope!=='occurrence'))throw new TypeError('Change the recurrence pattern or invitations in Nextcloud.')
  if(record.eventAccess){
    if(!record.eventAccess.editDetails&&['title','location','description','busy','start','end','allDay'].some(key=>key in result))throw new TypeError('Only the organizer can change these event details.')
    if(!record.eventAccess.editReminders&&'reminders' in result)throw new TypeError('Reminders cannot be changed for this event.')
    if(!record.eventAccess.editAttendees&&'attendees' in result)throw new TypeError('Attendees cannot be changed for this event.')
  }
  if(Object.keys(result).every(key=>['id','etag'].includes(key)))throw new TypeError('Change an event detail before saving.')
  if(record.eventSeries?.occurrenceId){
    if(scope!=='occurrence' && scope!=='series')throw new TypeError('Choose this occurrence or the entire series.')
    result.recurrenceScope=scope
  }
  return result
}
export function eventAccessExplanation(reason){
  return {
    recurring:'This recurring event must be managed in Nextcloud.',
    'mixed-resource':'This event shares a calendar resource with other items. Manage it in Nextcloud.',
    'read-only-calendar':'This calendar is read only.',
    'missing-validator':'Refresh Calendar to verify this event before making changes.',
    'unknown-identity':'Calendar could not verify your scheduling identity. Open the event in Nextcloud.',
    'not-organizer':'Only the organizer can change the event or delete it. You can respond to your invitation and adjust your reminders.',
    'unsupported-scheduling':'This event uses scheduling features that must be managed in Nextcloud.',
    'not-calendar-owner':'This shared or delegated calendar must be managed in Nextcloud.',
  }[reason]||'This event is read only here. Open it in Nextcloud to make changes.'
}
/** Human-readable fallback beside a disabled action; eligibility stays in native operations. */
export function eventActionExplanation(record,{allowed=false,implemented=true,connected=true,sourceReady=true,runtimeReady=true}={}){
  if(allowed)return ''
  if(!connected)return 'Connect to Nextcloud to change this event.'
  if(!implemented)return 'This action is not available in this client. Open the event in Nextcloud.'
  if(!sourceReady)return 'Refresh Calendar to verify this event before making changes.'
  if(!runtimeReady)return 'Calendar editing is temporarily unavailable. Check Settings & connection for authorization or local-cache recovery.'
  return eventAccessExplanation(record?.eventAccess?.reason)
}
