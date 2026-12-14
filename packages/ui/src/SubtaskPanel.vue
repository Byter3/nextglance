<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { ChevronRight, GitBranch, Link2, List, Plus, X } from 'lucide-vue-next'
import type { WorkspaceRecord } from '@nextspace/contracts'
import type { subtasksFor } from '@nextspace/core/subtasks.mjs'
import { unifiedStatus } from '@nextspace/core/status-mapping.mjs'
import type { StatusMapping } from '@nextspace/contracts'

const props = defineProps<{
  record: WorkspaceRecord
  links: ReturnType<typeof subtasksFor>
  candidates: () => WorkspaceRecord[]
  mapping: StatusMapping
  locked: boolean
  canChecklist: boolean
  canCreate: boolean
  assign: (taskId: string, cardId: string | null) => Promise<boolean>
}>()
const emit = defineEmits<{ open: [record: WorkspaceRecord]; checklist: []; create: [] }>()
const choosing = ref(false)
const query = ref('')
const search = ref<HTMLInputElement>()
const pending = ref(false)
const task = computed(() => props.record.kind === 'task')
const rows = computed(() => task.value ? (props.links.parent ? [props.links.parent] : []) : props.links.children)
const matches = computed(() => {
  if (!choosing.value) return []
  const words = query.value.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  return props.candidates().filter(record => {
    const label = (record.title + ' ' + (record.collectionTitle || '')).toLocaleLowerCase()
    return words.every(word => label.includes(word))
  })
})
async function togglePicker() {
  choosing.value = !choosing.value
  query.value = ''
  if (choosing.value) { await nextTick(); search.value?.focus() }
}
async function setParent(taskId: string, cardId: string | null) {
  if (pending.value || props.locked) return
  pending.value = true
  try { if (await props.assign(taskId, cardId)) choosing.value = false }
  finally { pending.value = false }
}
</script>

<template>
  <section class="inspector-section subtask-section" :aria-label="task ? 'Subtask of' : 'Subtasks'">
    <header><h3>{{ task ? 'Subtask of' : 'Subtasks' }} <span v-if="!task && rows.length">{{ rows.length }}</span></h3>
      <button v-if="task" class="text-button" type="button" :disabled="locked || pending" :aria-expanded="choosing" @click="togglePicker"><Link2 :size="14"/>{{ links.parent ? 'Change parent' : 'Set parent' }}</button>
    </header>
    <div v-for="row in rows" :key="row.id" class="inspector-linked-row">
      <button type="button" :disabled="!row.record" @click="row.record && emit('open', row.record)"><GitBranch :size="15"/><span><strong>{{ row.record?.title || 'Unavailable item' }}</strong><small>{{ row.record?.collectionTitle }}</small><small v-if="row.record" class="subtask-status"><i :style="{backgroundColor:unifiedStatus(row.record,mapping)?.color||'#8b939f'}"/>{{ unifiedStatus(row.record,mapping)?.title || 'Unmapped' }}</small></span><ChevronRight :size="15"/></button>
      <button type="button" class="icon-button" :disabled="locked || pending || (!task && !row.record)" :aria-label="task ? 'Remove parent' : 'Remove subtask '+row.record?.title" title="Remove parent link" @click="setParent(task ? record.id : row.id, null)"><X :size="14"/></button>
    </div>
    <p v-if="!rows.length && !choosing" class="field-hint">{{ task ? 'No parent card.' : 'No subtasks.' }}</p>
    <div v-if="!task" class="subtask-actions">
      <button class="text-button" type="button" :disabled="locked || pending || !canCreate" @click="emit('create')"><Plus :size="15"/>Create subtask</button>
      <button class="text-button" type="button" :disabled="locked || pending" :aria-expanded="choosing" @click="togglePicker"><Link2 :size="15"/>Link existing task</button>
      <button class="text-button" type="button" :disabled="!canChecklist" @click="emit('checklist')"><List :size="15"/>From checklist</button>
    </div>
    <div v-if="choosing" class="subtask-picker">
      <input ref="search" v-model="query" type="search" :aria-label="task ? 'Find a parent card' : 'Find a task'" :placeholder="task ? 'Find a parent card…' : 'Find a task…'" @keydown.esc.stop.prevent="togglePicker">
      <div class="subtask-results">
        <button v-for="candidate in matches.slice(0,40)" :key="candidate.id" type="button" :disabled="locked || pending" @click="setParent(task ? record.id : candidate.id, task ? candidate.id : record.id)"><strong>{{candidate.title}}</strong><small>{{candidate.collectionTitle}}</small></button>
        <p v-if="!matches.length" class="field-hint">No matching {{ task ? 'cards' : 'tasks without a parent' }} in this Space.</p>
        <p v-else-if="matches.length>40" class="field-hint">Showing 40 of {{matches.length}}. Refine your search to see more.</p>
      </div>
    </div>
  </section>
</template>

<style scoped>
.subtask-actions{display:flex;gap:4px 18px;flex-wrap:wrap;margin-top:8px}
.subtask-picker input{width:100%}.subtask-results{max-height:15rem;overflow:auto}
.subtask-results button{display:grid;width:100%;gap:.2rem;padding:.55rem;text-align:left;border-bottom:1px solid var(--border)}
.subtask-results button:hover,.subtask-results button:focus-visible{background:var(--hover)}
.subtask-results small{color:var(--muted)}.subtask-section .subtask-status{display:flex;align-items:center;gap:.35rem}
.subtask-status i{width:.5rem;height:.5rem;border-radius:50%;flex-shrink:0}
</style>
