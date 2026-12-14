import type {Collection,StatusMapping} from '@nextspace/contracts'
export function noteFolderPath(parent:string,name:string):string|null
export function doneStack(board?:Collection,mapping?:StatusMapping):string|null
export function creationTags(tags:string[]|undefined,marked:boolean):string[]
