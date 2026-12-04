import type {CalendarItem,CalendarClock} from './calendar-items.mjs'
import type {CalendarAllDayItem} from './calendar-items.mjs'
import type {PlanSession,WorkspaceRecord} from '@nextspace/contracts'
import type {TimelineDateEdit} from './timeline-edit.mjs'
export interface CalendarTimedBlock extends CalendarItem {from:number;to:number;lane:number;lanes:number}
export function calendarTimedLayout(items:CalendarItem[],days:Date[],options?:{minimumMinutes?:number;minimumDuration?:number;clock?:CalendarClock}):Map<number,CalendarTimedBlock[]>
interface CalendarDragProjection {allDay:{items:CalendarAllDayItem[];lanes:number};timed:Map<number,CalendarTimedBlock[]>}
export function calendarDragLayout(records:WorkspaceRecord[],plans:PlanSession[],days:Date[],minimumMinutes:number):{
  base:CalendarDragProjection
  preview(id:string,dateEdit?:TimelineDateEdit|null,planEdit?:Pick<PlanSession,'id'|'start'|'end'>|null):CalendarDragProjection
}
export function calendarLayoutSource(records:WorkspaceRecord[],plans:PlanSession[]):(days:Date[],minimumMinutes:number)=>ReturnType<typeof calendarDragLayout>
export function calendarDateWindow(input:{first:number;last:number;days:number},overscan?:number):{first:number;last:number}
export function calendarLaneWindow(input:{scrollTop:number;viewportHeight:number;lanes:number},overscan?:number):{first:number;last:number}
