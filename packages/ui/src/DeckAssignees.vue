<script setup lang="ts">
import {onBeforeUnmount, reactive, watch} from 'vue'
import type {WorkspaceApi, WorkspaceRecord} from '@nextspace/contracts'
import {createCardCommentAvatars} from '@nextspace/core/card-comments.mjs'

const props = defineProps<{
  card: WorkspaceRecord
  username?: string
  active: boolean
  canRead: boolean
  readAvatar?: WorkspaceApi['readDeckCommentAvatar']
}>()
const pictures = reactive(new Map<string,string>())
const avatars = createCardCommentAvatars(
  actorId => props.readAvatar!({id:props.card.id,actorId}),
  (id,url) => pictures.set(id,url),
)
watch(() => [props.active,props.canRead,props.readAvatar], () => {
  if (props.canRead && props.readAvatar && props.card.assignmentKnown) {
    avatars.showActors(props.card.assigneeIds || [], props.active)
  } else {
    avatars.clear()
    pictures.clear()
  }
}, {immediate:true})
onBeforeUnmount(avatars.clear)
function initials(id:string) {
  return id.trim().split(/\s+/u).slice(0,2).map(word=>Array.from(word)[0]).join('').toLocaleUpperCase()
}
</script>

<template>
  <div class="deck-assignees">
    <span>Assigned to</span>
    <strong v-if="!card.assignmentKnown">Unknown — refresh Deck</strong>
    <ul v-else-if="card.assigneeIds?.length" aria-label="Assigned users">
      <li v-for="id in card.assigneeIds" :key="id">
        <span class="assignee-avatar" aria-hidden="true">
          <img v-if="pictures.get(id)" :src="pictures.get(id)" alt="" @error="pictures.delete(id)"/>
          <template v-else>{{initials(id)}}</template>
        </span>
        <strong>{{id===username?'You':id}}</strong>
      </li>
    </ul>
    <strong v-else>{{card.assignmentCount?'Group / team':'Unassigned'}}</strong>
  </div>
</template>

<style scoped>
.deck-assignees ul {display:flex;flex-wrap:wrap;gap:6px 12px;list-style:none;padding:0;margin:0}
.deck-assignees li {display:flex;align-items:center;gap:6px;max-width:100%;min-width:0}
.assignee-avatar {display:inline-grid;place-items:center;flex:none;width:26px;height:26px;border-radius:50%;overflow:hidden;background:var(--primary-soft);color:var(--text);font-size:.75rem;font-weight:600}
.assignee-avatar img {width:100%;height:100%;object-fit:cover}
</style>
