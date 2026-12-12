import type {CaptureLauncher} from './floating-capture'
import type {WidgetSnapshot,WidgetCatalog,WidgetConfig} from '@nextspace/core/widgets.mjs'
export interface FloatingPayload {
  windowId:string
  view:WidgetSnapshot
  appearance:NonNullable<WidgetCatalog['appearance']>
  pinned:boolean
  config:WidgetConfig & {collapsedListGroups?:string[]}
  glass:boolean
}
export interface FloatingPort extends CaptureLauncher {
  read():Promise<FloatingPayload>
  subscribe(listener:(value:FloatingPayload)=>void):()=>void
  openInPlanner(id?:string):Promise<void>
  openSticky(id:string):Promise<void>
  previewNotes(ids:string[],generation:number):Promise<void>
  subscribeFreshness(listener:(status:{windowId:string;sourceVerifiedAt?:string;metadataVerifiedAt?:string})=>void):()=>void
  openDate(date:string):Promise<void>
  configure():Promise<void>
  setNoteFolder(folder:string|undefined,generation:number):Promise<void>
  setListGroupCollapsed(heading:string,collapsed:boolean,generation:number):Promise<void>
  setPinned(value:boolean):Promise<void>
  onCloseRequested(listener:()=>void):()=>void
  close():Promise<void>
}
