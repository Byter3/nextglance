<script setup lang="ts">
import type {PriorityIndicator} from '@nextspace/core/priorities.mjs'
import PriorityFlag from './PriorityFlag.vue'
defineProps<{marker?:PriorityIndicator|null}>()
</script>
<template>
  <span v-if="marker" class="priority-marker" :title="marker.label" :aria-label="marker.label" role="img">
    <PriorityFlag v-if="marker.cell===undefined"/>
    <svg v-else viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <rect v-for="i in 4" :key="i" :x="1+(i-1)%2*7" :y="i>2?8:1" width="7" height="7" rx=".55"
        :fill="marker.cell===i-1?marker.color:'none'"/>
      <path d="M2 1H14Q15 1 15 2V14Q15 15 14 15H2Q1 15 1 14V2Q1 1 2 1Z M8 1V15 M1 8H15"
        fill="none" stroke="currentColor" stroke-width=".75"/>
    </svg>
  </span>
</template>
<style scoped>
.priority-marker{display:inline-flex;align-items:center;justify-content:center;vertical-align:-.1em;flex:none;margin-inline:.25em;line-height:1}
.priority-marker svg{width:1em;height:1em}
.priority-flag{color:var(--red,#ac3342);color:var(--priority-flag-ink,light-dark(#ac3342,#ff949b))}
@media(forced-colors:active){.priority-flag{color:inherit}}
</style>
<style>
:where(.calendar-event,.all-day-event,.timeline-bar,.timeline-deadline,.cal-mark){--priority-flag-ink:currentColor}
</style>
