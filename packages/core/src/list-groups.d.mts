import type {PlannerModel, Relation, WorkspaceRecord} from '@nextspace/contracts'

export interface ListGroup<T> {id:string; title:string; records:T[]}
export function listPageRecords(model:PlannerModel|null|undefined, source:string, attention:string, relations:Relation[], recordsById?:Map<string,WorkspaceRecord>):WorkspaceRecord[]
export function listDateValue(record:WorkspaceRecord):string|undefined
export function listDueGroups<T extends WorkspaceRecord>(records:T[], date:{today:string; day:(value?:string)=>string; display:(day:string)=>string}):ListGroup<T>[]
export function visibleListGroups<T>(groups:ListGroup<T>[], collapsed:Set<string>, limit:number):{groups:(ListGroup<T>&{count:number; folded:boolean})[]; hiddenByLimit:number}
