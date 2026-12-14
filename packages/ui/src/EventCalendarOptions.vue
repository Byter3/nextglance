<script setup lang="ts">
import type {EventRepeat} from '@nextspace/contracts'
import {computed} from 'vue'
import {dateValue} from './planner-ui'
import {creationDatePayload,type CreationDateDraft} from '@nextspace/core/creation-dates.mjs'
import {EVENT_REPEATS,nextRepeatStarts} from '@nextspace/core/event-details.mjs'

const props=defineProps<{range?:CreationDateDraft; confirmedStart?:string; busy:boolean; repeat?:EventRepeat; disableRepeat?:boolean; allDay?:boolean}>()
const emit=defineEmits<{'update:busy':[value:boolean];'update:repeat':[value:EventRepeat]}>()
const repeatLabels:Record<EventRepeat,string>={none:'Never',daily:'Daily',weekly:'Weekly',monthly:'Monthly',yearly:'Yearly'}
const nextDates=computed(()=>{
  if(!props.range||!props.repeat||props.repeat==='none')return []
  let start=props.confirmedStart
  if(!start){
    try{start=creationDatePayload('event',props.range).start}catch{return []}
  }
  const format=new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:props.allDay?undefined:'short'})
  return nextRepeatStarts(start,props.repeat).map(value=>({value,label:format.format(dateValue(value))}))
})
</script>

<template>
  <div :class="repeat === undefined ? undefined : 'form-two'">
    <label>Show as
      <select :value="busy ? 'busy' : 'free'" @change="emit('update:busy', ($event.target as HTMLSelectElement).value === 'busy')">
        <option value="busy">Busy</option><option value="free">Free</option>
      </select>
    </label>
    <label v-if="repeat !== undefined">Repeat
      <select :value="repeat" :disabled="disableRepeat" @change="emit('update:repeat', ($event.target as HTMLSelectElement).value as EventRepeat)">
        <option v-for="value in EVENT_REPEATS" :key="value" :value="value">{{ repeatLabels[value] }}</option>
      </select>
    </label>
  </div>
  <div v-if="nextDates.length" class="repeat-preview" role="status">
    <strong>Next repeats</strong>
    <time v-for="date in nextDates" :key="date.value" :datetime="date.value">{{date.label}}</time>
  </div>
  <p v-if="repeat && repeat !== 'none' && !allDay" class="field-hint">Timed repeats use UTC. Local times can shift with daylight saving.</p>
</template>
<style scoped>
.repeat-preview{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:.88em;color:var(--muted)}
.repeat-preview time{padding:4px 8px;border-radius:6px;background:var(--primary-soft);color:var(--primary-soft-text,var(--primary))}
</style>
