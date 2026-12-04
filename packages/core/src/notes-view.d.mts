import type {WorkspaceRecord} from '@nextspace/contracts'
export function noteFolder(record:WorkspaceRecord):string
export function noteExcerpt(record:WorkspaceRecord):string
export function selectNotes(records:WorkspaceRecord[], options?:{folder?:string;favorite?:boolean;tagId?:string;members?:ReadonlySet<string>}):WorkspaceRecord[]
