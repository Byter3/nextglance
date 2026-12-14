import type {EventRepeat,WorkspaceRecord} from '@nextspace/contracts'
export interface EventDetails {title?:string;location?:string;description?:string;reminders?:number[];busy?:boolean;repeat?:EventRepeat}
export const EVENT_REPEATS:readonly EventRepeat[]
export function adoptCalendarSeriesEdit<T extends WorkspaceRecord>(candidate:T,previous:T,saved:T):T
export function nextRepeatStarts(start:string|undefined,repeat:EventRepeat):string[]
export function normalizeEventReminders(value:unknown):number[];
export function normalizeEventDetails(input:unknown, options?:{requireTitle?:boolean}):EventDetails;
export function linkedEventDescription(record: {title?:string;collectionTitle?:string;source?:string;url?:string} | null | undefined):string;
export function newEventDetails(record?:{title?:string;collectionTitle?:string;source?:string;url?:string} | null):Required<EventDetails>;
