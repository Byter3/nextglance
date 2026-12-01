import type {FloatingWindowDraft,PlannerView} from '@nextspace/contracts'
import type {WidgetConfig} from './widgets.mjs'
export const floatingWindowPages: readonly PlannerView[]
export function normalizeFloatingWindowDraft(input:unknown):FloatingWindowDraft|null
export function floatingWindowConfig(draft:FloatingWindowDraft,accountKey:string,generation?:number):WidgetConfig & {boardMode:'auto'|'native'|'unified'}
