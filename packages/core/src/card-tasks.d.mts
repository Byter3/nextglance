import type {Workspace,WorkspaceRecord,Relation,WorkspaceApi,State,CardTaskReceipt,CardTaskEntry} from '@nextspace/contracts'
export type {CardTaskReceipt,CardTaskEntry} from '@nextspace/contracts'
export interface ChecklistTaskCandidate {key:string;title:string;text:string;occurrence:number;completed:boolean;state:'new'|'existing'|'unavailable'|'ambiguous'|'invalid'|'pending';taskIdentityKey?:string;message?:string}
export function normalizeTaskLabel(value:unknown):string
export function taskCreationOptions(input:{requestId?:unknown;completed?:unknown;tags?:unknown}):{requestId?:string;completed?:boolean;tags?:string[]}
export function cardTaskRequestId(nativeKey:string,key:string):Promise<string>
export function validateCardTaskReceipts(value:unknown):Record<string,CardTaskReceipt>
export function validateCardTaskCategories(value:unknown,receipts:unknown):Record<string,string[]>
export function readCardTaskEntry(workspace:Workspace,id:string,key:string):CardTaskEntry|undefined
type CardTaskLookup = {tasks:Map<string,{record:WorkspaceRecord;key?:string;parentId?:string}>;byIdentity:Set<string>;neighbors:Map<string,Set<string>>}
export function createCardTaskLookup(workspace:Workspace,records:WorkspaceRecord[],relations?:Relation[]):CardTaskLookup
export function checklistTaskCandidates(input:{card:WorkspaceRecord;workspace:Workspace;records:WorkspaceRecord[];relations?:Relation[];pendingEdits?:State['pendingNativeEdits'];lookup?:CardTaskLookup}):Promise<ChecklistTaskCandidate[]>
export function prepareCardTask(input:{card:WorkspaceRecord;workspace:Workspace;collectionId:string;title?:string;description?:string;start?:string;due?:string;tags?:string[];completed?:boolean;candidate?:ChecklistTaskCandidate;requestId?:string;subtask?:boolean}):Promise<CardTaskEntry>
export function prepareCardTaskBatch(state:Pick<State,'connection'|'workspace'|'records'>,cardId:string,entries:CardTaskEntry[],expectedAccount?:{serverUrl:string;username:string}):Promise<{workspace:Workspace;cardId:string;cardKey:string;entries:CardTaskEntry[];added:number}>
export function completeCardTaskReceipt(workspace:Workspace,records:WorkspaceRecord[],cardId:string,entry:CardTaskEntry,task:WorkspaceRecord):{workspace:Workspace;linked:boolean}
export function sameCardTaskReservation(a:CardTaskEntry,b:CardTaskEntry):boolean
export function canQueueCardChecklist(state:(State&{metadata?:{ready:boolean}})|null|undefined,implemented:boolean):boolean
export function outstandingChecklistCreates(state:Pick<State,'workspace'|'records'>,cardId:string,entries:CardTaskEntry[]):CardTaskEntry[]|null
export function createCardTasks(input:{api:WorkspaceApi;cardId:string;entries:CardTaskEntry[];deferLinkSync?:boolean;onState?:(state:State)=>void;onLocalReservation?:(state:State)=>void;onProgress?:(progress:{completed:number;total:number;title:string;phase:'reserve'|'create'|'publish'})=>void}):Promise<{state:State;created:number;reused:number;linked:number;linksPending:boolean}>
export function pendingManualCardTaskEntries(workspace:Workspace,cardId:string):CardTaskEntry[]
export interface PendingCardTaskPreview {key:string;title:string;review?:boolean}
export function pendingCardTaskPreviews(workspace:Workspace,pendingEdits?:State['pendingNativeEdits']):Map<string,PendingCardTaskPreview[]>
