import type {MarkdownTask} from './markdown.mjs'
export function checklistTaskLabel(text:string):string
export function normalizeTaskLabel(value:unknown):string
export function cardChecklistRows(card:{body?:string}):(MarkdownTask & {label:string;normalized:string})[]
export function boardChecklist(body:string):{tasks:(MarkdownTask & {label:string})[];completed:number;total:number}
