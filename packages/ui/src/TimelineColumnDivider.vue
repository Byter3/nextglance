<script setup lang="ts">
const props = defineProps<{label:string; width:number; minimum:number; maximum:number}>()
const emit = defineEmits<{resize:[width:number]; commit:[]; reset:[]}>()
let drag:{pointer:number; x:number; width:number} | undefined

function resize(width:number) {
  emit('resize', Math.max(props.minimum, Math.min(props.maximum, Math.round(width))))
}
function start(event:PointerEvent) {
  if (event.button !== 0 || !event.isPrimary) return
  const handle = event.currentTarget as HTMLElement
  handle.focus({preventScroll:true})
  handle.setPointerCapture(event.pointerId)
  drag = {pointer:event.pointerId, x:event.clientX, width:props.width}
}
function move(event:PointerEvent) {
  if (drag?.pointer === event.pointerId) resize(drag.width + event.clientX - drag.x)
}
function finish(event:PointerEvent) {
  if (drag?.pointer !== event.pointerId) return
  drag = undefined
  emit('commit')
}
function keyboard(event:KeyboardEvent) {
  const values:Record<string,number> = {ArrowLeft:props.width - 8, ArrowRight:props.width + 8, Home:props.minimum, End:props.maximum}
  if (event.key === 'Enter') emit('reset')
  else if (values[event.key] !== undefined) {resize(values[event.key]!);emit('commit')}
  else return
  event.preventDefault()
  event.stopPropagation()
}
</script>
<template>
  <span class="timeline-column-divider" role="separator" aria-orientation="vertical" tabindex="0"
    :aria-label="`Resize ${label} column`" :aria-valuemin="minimum" :aria-valuenow="width" :aria-valuemax="maximum" :aria-valuetext="`${width} pixels`"
    :title="`Resize ${label} column · double-click or press Enter to reset`"
    @pointerdown.stop.prevent="start" @pointermove.stop="move" @pointerup.stop="finish" @lostpointercapture.stop="finish" @pointercancel.stop="finish"
    @click.stop @dblclick.stop="emit('reset')" @keydown="keyboard"/>
</template>
<style scoped>
.timeline-column-divider{position:absolute;inset-block:0;inset-inline-end:-6px;z-index:2;width:12px;cursor:col-resize;touch-action:none;user-select:none;outline-offset:-2px}
.timeline-column-divider::after{content:'';position:absolute;inset-block:15%;inset-inline-start:calc(50% - 1px);width:2px;border-radius:2px;background:transparent}
.timeline-column-divider:is(:hover,:focus-visible,:active)::after{background:var(--primary)}
.timeline-column-divider:focus-visible{outline:2px solid var(--primary)}
@media(pointer:coarse){.timeline-column-divider{width:20px;inset-inline-end:-10px}}
</style>
