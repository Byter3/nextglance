import type {RecordTag,WorkspaceRecord} from '@nextspace/contracts'
import type {FloatingPayload} from './floating-types'

export interface ItemData {
  record: (Pick<WorkspaceRecord,'kind'|'title'|'id'|'start'|'end'|'due'|'allDay'|'body'|'completed'|'location'> & {
    sourceTitle?:string; color:string; status?:string; tags:RecordTag[]
    subtasks:{id:string;title:string;completed:boolean}[]
  }) | null
  appearance:FloatingPayload['appearance']
  pinned:boolean
  glass:boolean
}
export interface ItemPort {
  read():Promise<ItemData>
  subscribe(listener:(data:ItemData)=>void):()=>void
  setPinned(value:boolean):Promise<void>
  openInPlanner(id:string):Promise<void>
  close():Promise<void>
}
