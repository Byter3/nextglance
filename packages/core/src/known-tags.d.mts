import type {WorkspaceRecord,Collection,Workspace,RecordTag} from '@nextspace/contracts'
export function knownWorkspaceTags(records:WorkspaceRecord[], collections:Collection[], workspace:Workspace|undefined, assigned?:RecordTag[]):RecordTag[]
export function taskCategoryOptions(records:WorkspaceRecord[], collections:Collection[], assigned?:string[]):RecordTag[]
export function inheritedCalDavTags(record?:Pick<WorkspaceRecord,'tags'|'tagDetails'>):string[]
