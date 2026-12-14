import {inject, type InjectionKey} from 'vue'
import type {WorkspaceRecord} from '@nextspace/contracts'
import {priorityMarker, type PriorityIndicator} from '@nextspace/core/priorities.mjs'

export type PriorityFor = (record:WorkspaceRecord) => PriorityIndicator | null
export const priorityMarkerKey:InjectionKey<PriorityFor> = Symbol('priorityMarker')
export function usePriorityMarker():PriorityFor {
  return inject(priorityMarkerKey,record=>priorityMarker(record,Date.now(),48,false))
}
