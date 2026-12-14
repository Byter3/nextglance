import type { Relation, RelationType, WorkspaceRecord, Workspace } from '@nextspace/contracts'
export function dependencyCandidates(workspace:Workspace,records:WorkspaceRecord[],scopeId?:string):WorkspaceRecord[]
export type RelationPickerMode = 'dependency' | 'note' | 'related' | 'event-work'
export type DependencyDirection = 'incoming' | 'outgoing'
export function dependencyPickerItems(records:WorkspaceRecord[],currentId:string,allowedIds?:string[],kind?:'all'|'task'|'card'):WorkspaceRecord[]
export type CreationDependency = {targetId:string;direction:DependencyDirection}
export interface RelationPickerIntent { fromId: string; toId: string; type: RelationType; role?: 'preparation' | 'during' | 'follow_up' }
export function creationPeerDependency(currentItemId:string,side:'incoming'|'outgoing'):CreationDependency
export function relationPickerIntent(recordId: string, targetId: string, mode: RelationPickerMode, direction?: DependencyDirection, role?: 'preparation' | 'during' | 'follow_up'): RelationPickerIntent
export function relationPickerEligibility(record: WorkspaceRecord, target: WorkspaceRecord, mode: RelationPickerMode, direction: DependencyDirection, relations: Relation[], records: WorkspaceRecord[]): { ok: boolean; message?: string }
export function createRelationPickerIndex(records:WorkspaceRecord[],relations:Relation[]):{byId:Map<string,WorkspaceRecord>;eligibility(record:WorkspaceRecord,target:WorkspaceRecord,mode:RelationPickerMode,direction:DependencyDirection,options?:{deckAvailable?:boolean}):{ok:boolean;message?:string}}
export function planCreationDependencies(input:{record:WorkspaceRecord;records:WorkspaceRecord[];candidateIds:string[];links:CreationDependency[];relations:Relation[];deckAvailable?:boolean}):{accepted:(RelationPickerIntent & {type:'depends_on'})[];rejected:(CreationDependency & {message:string})[]}
