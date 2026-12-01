<script setup lang="ts">
import { Clock3 } from 'lucide-vue-next'
import type {PendingCardTaskPreview} from '@nextspace/core/card-tasks.mjs'
defineProps<{items?:PendingCardTaskPreview[]}>()
</script>

<template>
  <ul v-if="items?.length" class="pending-card-tasks" aria-label="Pending linked tasks">
    <li v-for="item in items" :key="item.key"><Clock3 :size="14" aria-hidden="true"/><span>{{item.title}}</span><small>{{item.review?'Needs review':'Pending sync'}}</small></li>
  </ul>
</template>

<style scoped>
.pending-card-tasks{margin:5px 0 8px 12px;padding:0 0 0 8px;border-inline-start:2px solid var(--border-strong);list-style:none}
.pending-card-tasks li{display:flex;align-items:center;gap:7px;min-height:30px;padding:3px 6px;color:var(--text);font-size:12px}
.pending-card-tasks li>svg,.pending-card-tasks small{flex:none;color:var(--muted)}
.pending-card-tasks li>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pending-card-tasks small{margin-inline-start:auto;font-size:10px}
</style>
