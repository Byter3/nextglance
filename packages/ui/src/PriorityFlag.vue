<script setup lang="ts">
withDefaults(defineProps<{ filled?: boolean }>(), { filled: true })
</script>

<template>
  <svg class="priority-flag" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
    <path d="M3.5 2.5v11.25" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
    <path d="M3.5 2.5 13 5.25 3.5 8.5Z" :fill="filled ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
  </svg>
</template>
