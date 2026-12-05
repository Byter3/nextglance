import type {PlanSession,WorkspaceRecord} from '@nextspace/contracts'
import type {TimelineDateEdit} from './timeline-edit.mjs'
export type CalendarDragEdge = 'move'|'start'|'end'
export function matchesDragRecord(pressed:WorkspaceRecord,current?:WorkspaceRecord):current is WorkspaceRecord
export function matchesDragPlan(pressed?:PlanSession,current?:PlanSession):boolean
export function calendarCanResize(record:WorkspaceRecord):boolean
export function calendarMoveEdit(record:WorkspaceRecord,days:number,minutes?:number,edge?:CalendarDragEdge):TimelineDateEdit|null
export function calendarPlanMove(plan:PlanSession,days:number,minutes?:number,edge?:CalendarDragEdge):{id:string;start:string;end:string}|null
