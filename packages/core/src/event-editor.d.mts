import type {WorkspaceRecord,EventParticipantInput} from '@nextspace/contracts'
import type {CreationDateDraft} from './creation-dates.mjs'
import type {EventDetails} from './event-details.mjs'
export type EventEditorDraft=CreationDateDraft & Required<EventDetails> & {attendees:EventParticipantInput[]}
export type RecurrenceScope='occurrence'|'series'
export interface EventEditorChanges extends Omit<EventDetails,'repeat'> {id:string;etag?:string;start?:string;end?:string;allDay?:boolean;attendees?:EventParticipantInput[];recurrenceScope?:RecurrenceScope}
export function eventEditorDraft(record:WorkspaceRecord,scope?:RecurrenceScope):EventEditorDraft
export function eventEditorFingerprint(record:WorkspaceRecord):string
export function eventEditorChanges(record:WorkspaceRecord,draft:EventEditorDraft,scope?:RecurrenceScope):EventEditorChanges
export function eventAccessExplanation(reason?:string):string
export function eventActionExplanation(record:WorkspaceRecord|undefined,context?:{allowed?:boolean;implemented?:boolean;connected?:boolean;sourceReady?:boolean;runtimeReady?:boolean}):string
