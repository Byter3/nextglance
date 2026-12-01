import type {Workspace, WorkspaceRecord, Relation} from '@nextspace/contracts'
import type {TimelineGroup} from './timeline.mjs'
export function subtaskRelations(workspace: Workspace, records?: WorkspaceRecord[]): Relation[]
export function setSubtaskParent(workspace: Workspace,records: WorkspaceRecord[],taskId: string,cardId: string|null): Workspace
export function subtasksFor(recordId: string, records: WorkspaceRecord[], relations: Relation[]): {parent:{id:string;record:WorkspaceRecord|null}|null;children:{id:string;record:WorkspaceRecord|null}[]}
export function subtaskCandidates(record: WorkspaceRecord, scopedRecords: WorkspaceRecord[],relations: Relation[]): WorkspaceRecord[]
export function timelineSubtasks(groups: TimelineGroup[], relations: Relation[], manualIds?: string[]): {parentByTask:Map<string,string>;childrenByCard:Map<string,WorkspaceRecord[]>}
