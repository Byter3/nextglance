import type {WorkspaceRecord} from '@nextspace/contracts'
import type {TimelineGroup, recordGrouping} from './timeline.mjs'
export function visibleSpanLabel(input:{start:number;end:number;viewportStart:number;viewportEnd:number;padding?:number}):{offset:number;width:number}|null
export function timelinePointLabel(input:{point:number;viewportStart:number;viewportEnd:number;maxWidth?:number}):{offset:number;width:number}|null
export function timelineBandRuns(groups:Pick<TimelineGroup,'categoryId'|'spaceId'>[]):(location:ReturnType<typeof recordGrouping>)=>{start:number;end:number}[]
export type CollapsedTimelineSpan={record:WorkspaceRecord;start:number;end:number;point:boolean;lane:number}
export function groupTimelineSubtaskRows(groups:TimelineGroup[], hierarchy:{parentByTask:Map<string,string>;childrenByCard:Map<string,WorkspaceRecord[]>}):TimelineGroup[]
export function collapsedTimelineSpans(group:Pick<TimelineGroup,'records'|'children'>,anchor:Date,daysCount:number):{spans:CollapsedTimelineSpan[];lanes:number}
