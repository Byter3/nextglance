<script setup lang="ts">
defineProps<{start:boolean;end:boolean;vertical?:boolean}>()
const emit = defineEmits<{begin:[event:PointerEvent,edge:'start'|'end']}>()
</script>
<template>
  <i v-if="start" class="calendar-grip start" :class="{vertical}" title="Drag to change the start" aria-hidden="true" @pointerdown.stop="emit('begin',$event,'start')" @click.stop/>
  <i v-if="end" class="calendar-grip end" :class="{vertical}" title="Drag to change the end" aria-hidden="true" @pointerdown.stop="emit('begin',$event,'end')" @click.stop/>
</template>
<style scoped>
.calendar-grip{position:absolute;z-index:3;inset-block:0;width:8px;cursor:ew-resize;touch-action:none}
.calendar-grip.start{left:0}.calendar-grip.end{right:0}
.calendar-grip.vertical{inset-inline:0;width:auto;height:6px;cursor:ns-resize}
.calendar-grip.vertical.start{top:0;bottom:auto}.calendar-grip.vertical.end{top:auto;bottom:0}
button:is(:hover,:focus-visible)>.calendar-grip::after{content:'';position:absolute;top:25%;bottom:25%;left:3px;width:2px;border-radius:2px;background:currentColor;opacity:.7}
button:is(:hover,:focus-visible)>.calendar-grip.vertical::after{left:35%;right:35%;top:2px;bottom:auto;width:auto;height:2px}
</style>
