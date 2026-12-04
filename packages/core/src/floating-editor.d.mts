import type {WidgetCatalog, WidgetConfig} from './widgets.mjs'

interface EditorChoice {id:string; title:string; detail?:string; color?:string}
interface DestinationChoice {title:string; target:{collectionId:string;stackId?:string}}

export function floatingEditorChoices(catalog:Pick<WidgetCatalog,'sources'|'statuses'|'tags'|'projects'>, config:WidgetConfig):{
  sources:EditorChoice[]; statuses:EditorChoice[]; tags:EditorChoice[]; savedGroups:string[]
  destinations:Record<'event'|'task'|'card'|'note',DestinationChoice[]>
}
