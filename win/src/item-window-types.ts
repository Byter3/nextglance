import type {CaptureLauncher} from './floating-capture'
import type {RecordTag,WorkspaceRecord} from '@nextspace/contracts'
import type {FloatingPayload} from './floating-types'
import type {PriorityIndicator} from '@nextspace/core/priorities.mjs'

export interface ItemData {
  record: (Pick<WorkspaceRecord,'kind'|'title'|'id'|'start'|'end'|'due'|'allDay'|'body'|'completed'|'location'> & {
    sourceTitle?:string; color?:string; descriptionEditable:boolean; status?:string; tags:RecordTag[]
    editable:boolean; category?:string; etag?:string
    priorityMarker?:PriorityIndicator
    subtasks:(WorkspaceRecord & {color:string;sourceColor:string;displayStatus:string;priorityMarker?:PriorityIndicator})[]
    dependencies?:{id:string;title:string;completed:boolean;incoming:boolean;label:string;priorityMarker?:PriorityIndicator}[]
    pending?:{key:string;title:string;review?:boolean}[]
    checklist?:{label:string;checked:boolean;offset:number}[]
  }) | null
  appearance:FloatingPayload['appearance']
  pinned:boolean
  showPriorityQuadrant?:boolean
  glass:boolean
}
export interface ItemPort extends CaptureLauncher {
  saveDescription(input:{id:string;description:string;baseDescription:string;etag?:string}):Promise<void>
  readNote(id:string):Promise<StickyNote>
  readNoteTags(id:string):Promise<RecordTag[]>
  saveNote(input:{id:string;title:string;content:string;category:string;etag:string;base:StickyNote}):Promise<StickyNote>
  completeTask(input:{id:string;etag?:string;completed:boolean}):Promise<void>
  saveChecklist(input:{id:string;body:string;offset:number}):Promise<void>
  read():Promise<ItemData>
  subscribe(listener:(data:ItemData)=>void):()=>void
  setPinned(value:boolean):Promise<void>
  setShowPriorityQuadrant(value:boolean):Promise<void>
  openInPlanner(id:string):Promise<void>
  close():Promise<void>
  onCloseRequested(listener:()=>void):()=>void
}
export interface StickyNote {id:string;title:string;content:string;category:string;etag:string;readonly:boolean}
