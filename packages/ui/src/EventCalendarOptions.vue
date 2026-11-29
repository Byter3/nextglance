<script setup lang="ts">
import type {EventRepeat} from '@nextspace/contracts'
import {EVENT_REPEATS} from '@nextspace/core/event-details.mjs'

defineProps<{busy:boolean; repeat?:EventRepeat; disableRepeat?:boolean; allDay?:boolean}>()
const emit=defineEmits<{'update:busy':[value:boolean];'update:repeat':[value:EventRepeat]}>()
const repeatLabels:Record<EventRepeat,string>={none:'Never',daily:'Daily',weekly:'Weekly',monthly:'Monthly',yearly:'Yearly'}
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
  <p v-if="repeat && repeat !== 'none' && !allDay" class="field-hint">Timed repeats use UTC. Local times can shift with daylight saving.</p>
</template>
