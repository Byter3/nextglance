import type {EventParticipantInput,EventRepeat} from '@nextspace/contracts'
import type { CreationDateRange } from '@nextspace/core/creation-dates.mjs'
import type {CreationDependency} from '@nextspace/core/relation-picker.mjs'

export type CreateItemKind = 'task'|'card'|'event'|'note'
export type CreateItemRange = CreationDateRange
export interface CreateItemRequest {
  type: CreateItemKind
  title: string
  collectionId: string
  content: string
  stackId?: string
  assignToMe?: boolean
  highPriority?: boolean
  start?: string
  due?: string
  end?: string
  allDay?: boolean
  location?:string
  reminders?:number[]
  busy?:boolean
  repeat?:EventRepeat
  attendees?:EventParticipantInput[]
  dependencies?:CreationDependency[]
  category?:string
  tagIds?:string[]
  newTags?:string[]
  tags?:string[]
}
