<script setup lang="ts">
withDefaults(defineProps<{direction:'incoming'|'outgoing';size?:number}>(),{size:16})
</script>
<template>
  <svg class="dependency-icon" :data-direction="direction" :width="size" :height="size"
    viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    <path :d="direction==='incoming'?'M21 4v16 M2 12h14 m-5-5 5 5-5 5':'M3 4v16 M8 12h14 m-5-5 5 5-5 5'"/>
  </svg>
</template>
<style scoped>.dependency-icon{display:inline-block;flex:none;vertical-align:middle}</style>
