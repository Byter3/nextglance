import type {Relation,WorkspaceRecord} from '@nextspace/contracts'
export interface PriorityIndicator {label:string;cell?:number;color?:string}
export interface PriorityQuadrant extends PriorityIndicator {id:string;cell:number;color:string}
export interface PriorityRelationship {record:WorkspaceRecord;direction:'incoming'|'outgoing';label:'Waiting for'|'Unblocks'|'Needed by'}
export const priorityQuadrants:PriorityQuadrant[]
export function priorityGroups(records:WorkspaceRecord[],now:number|Date,hours:number,timeZone?:string):(PriorityQuadrant&{records:WorkspaceRecord[]})[]
export function normalizePriorityUrgencyHours(raw:unknown):number
export function isImportant(record:WorkspaceRecord):boolean
export function priorityEditReason(record:WorkspaceRecord|undefined,collection:{id:string;readonly?:boolean}|undefined,sourceWritable:boolean):string
export function nextPriorityChangeAt(record:WorkspaceRecord,now:number|Date,hours:number,timeZone?:string):number|null
export function priorityQuadrant(record:WorkspaceRecord,now:number|Date,hours:number,timeZone?:string):PriorityQuadrant|null
export function priorityMarker(record:WorkspaceRecord,now:number|Date,hours:number,showPriorityQuadrant:boolean,timeZone?:string):PriorityIndicator|null
export function priorityRelationships(records:WorkspaceRecord[],relations:Relation[]):Map<string,PriorityRelationship[]>
export interface DependencySummaryEdge { id:string;direction:'incoming'|'outgoing';title:string;description:string }
export function dependencySummaries(records:WorkspaceRecord[],relations:Relation[]):Map<string,{incoming:number;outgoing:number;edges:DependencySummaryEdge[];description:string}>
export function priorityBookings(records:WorkspaceRecord[],relations:Relation[],now:number|Date):Map<string,WorkspaceRecord>
export function unresolvedPriorityBookings(records:WorkspaceRecord[],relations:Relation[]):Set<string>
