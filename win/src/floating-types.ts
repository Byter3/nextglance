import type {WidgetSnapshot,WidgetCatalog,WidgetConfig} from '@nextspace/core/widgets.mjs'
export interface FloatingPayload {
  windowId:string
  view:WidgetSnapshot
  appearance:NonNullable<WidgetCatalog['appearance']>
  pinned:boolean
  config:WidgetConfig & {collapsedListGroups?:string[]}
  glass:boolean
}
export interface FloatingPort {
  read():Promise<FloatingPayload>
  subscribe(listener:(value:FloatingPayload)=>void):()=>void
  openInPlanner(id?:string):Promise<void>
  openDate(date:string):Promise<void>
  create(kind?:'event'|'task'|'card'):Promise<void>
  configure():Promise<void>
  setListGroupCollapsed(heading:string,collapsed:boolean,generation:number):Promise<void>
  setPinned(value:boolean):Promise<void>
  close():Promise<void>
}
