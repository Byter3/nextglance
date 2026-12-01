import type {State,TimelineReadScope,WorkspaceRecord} from '@nextspace/contracts'
type SourceProjection = Pick<State,'records'|'collections'|'statuses'>
export const TIMELINE_SOURCES: readonly ['tasks','calendar','deck']
export function normalizeTimelineScope(value:unknown):TimelineReadScope|null
export function timelineRevisionChanged(baseline:string|null,observed:string|null):boolean
export function timelineManualRefreshAvailable(options:{sessionHost?:boolean;canCheck:boolean;canRefresh:boolean}):boolean
export function preserveTimelineScroll(before:string[],after:string[],rowHeight:number,scroll:number):number
export function inTimelineWindow(event:Pick<WorkspaceRecord,'start'|'end'>,scope:Pick<TimelineReadScope,'from'|'to'>):boolean
export function mergeTimelineRefresh(current:SourceProjection,result:SourceProjection,scope:TimelineReadScope):SourceProjection
