import type {Collection, FileTag, Relation, WorkspaceRecord} from '@nextspace/contracts'
import type {CreateItemKind, CreateItemRequest} from '@nextspace/ui/components/create-item.ts'

export interface CaptureOptions {
  availableTypes:CreateItemKind[]
  remoteTypes:CreateItemKind[]
  widget:boolean
  project?:{id:string;collectionIds:string[]}
  freeFolder:boolean
  destinations:Partial<Record<CreateItemKind,string>>
  contextLabel?:string
  initialStackId?:string
  generation:number
  collections:Collection[]
  records:WorkspaceRecord[]
  relations:Relation[]
  deckDependencies:boolean
}
export interface CapturePort {
  captureOptions(generation:number):Promise<CaptureOptions>
  captureSave(generation:number,draft:CreateItemRequest):Promise<{queued:boolean;warning?:string;createdRecordId?:string;retryTags?:boolean}>
  captureRetryTags(generation:number,id:string):Promise<void>
  captureTags(generation:number):Promise<FileTag[]>
  external(url:string,generation:number):Promise<void>
}
