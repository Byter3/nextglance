import type { Relation, Workspace, WorkspaceRecord } from '@nextspace/contracts'
type Edge = Pick<Relation, 'fromId' | 'toId'>
export function deckDependencyPair(records: WorkspaceRecord[], edge: Edge): {from: WorkspaceRecord; to: WorkspaceRecord} | null
export function deckDependencyProblem(records: WorkspaceRecord[], edge: Edge, available?: boolean): string
export function deckDependencyPatch(record: WorkspaceRecord, target: string, remove: boolean): Partial<WorkspaceRecord>
export function resolveDeckDependencyIds(record: WorkspaceRecord, records: WorkspaceRecord[], workspace?: Workspace): WorkspaceRecord
export function deckDependencyConfirmed(records: WorkspaceRecord[], edge: Edge, remove: boolean, canonical: (id: string) => string): boolean
export function confirmedDeckEdit<T extends {records:WorkspaceRecord[];recordIdAliases?:Record<string,string>}>(edge:Edge,remove:boolean,ports:{
  write:(input:Edge & {remove:boolean})=>Promise<T>
  read?:(input:{id:string})=>Promise<T>
  resolve:(id:string,aliases?:Record<string,string>)=>string
  active:()=>boolean
}):Promise<T>
export function pendingDeckDependencies(workspace: Workspace, records: WorkspaceRecord[]): Relation[]
