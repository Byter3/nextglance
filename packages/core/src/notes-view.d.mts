import type {WorkspaceRecord,Workspace,Relation} from '@nextspace/contracts'
export function noteFolderPaths(paths:string[]):string[]
export function noteColor(record:WorkspaceRecord,workspace?:Workspace):string|undefined
export function withNoteColor(properties:Workspace['properties'],record:WorkspaceRecord,value:string):Workspace['properties']
export function noteAttachments(records:WorkspaceRecord[],relations:Relation[]):Map<string,WorkspaceRecord[]>
export function noteFolder(record:WorkspaceRecord):string
export function noteExcerpt(record:WorkspaceRecord):string
export function selectNotes(records:WorkspaceRecord[], options?:{folder?:string;favorite?:boolean;tagId?:string;members?:ReadonlySet<string>}):WorkspaceRecord[]
