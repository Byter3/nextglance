<script setup lang="ts">
import {onBeforeUnmount, shallowRef, watch} from 'vue'
import {RefreshCw} from 'lucide-vue-next'
import {createCardCommentsReader, type CardCommentsState} from '@nextspace/core/card-comments.mjs'
import type {WorkspaceApi} from '@nextspace/contracts'

const props = defineProps<{api: WorkspaceApi; cardId: string; active: boolean; online: boolean; canRead: boolean}>()
const state = shallowRef<CardCommentsState>()
const reader = createCardCommentsReader(offset => props.api.readDeckComments!({id: props.cardId, offset}), next => { state.value = next })
watch(() => [props.active, props.online, props.canRead], () => {
  if (!props.online || !props.canRead) reader.clear()
  else if (props.active) void reader.open()
}, {immediate: true})
onBeforeUnmount(reader.clear)
const dates = new Intl.DateTimeFormat(undefined, {dateStyle: 'medium', timeStyle: 'short'})
</script>

<template>
  <section class="deck-comments" aria-label="Deck card comments">
    <p v-if="!online" class="field-hint" role="status">Connect to the internet to read comments.</p>
    <p v-else-if="!canRead" class="field-hint" role="status">Comments are unavailable for this card or account.</p>
    <template v-else>
      <p v-if="state?.phase==='loading'" class="field-hint" role="status">Loading comments…</p>
      <div v-else-if="state?.phase==='error'">
        <p class="inline-error" role="alert">{{state.error}}</p>
        <button type="button" class="text-button" @click="reader.refresh()">Retry</button>
      </div>
      <template v-else-if="state?.phase==='ready'">
        <header><h3>Comments</h3><button type="button" class="text-button" aria-label="Refresh comments" @click="reader.refresh()"><RefreshCw :size="15"/>Refresh</button></header>
        <p v-if="!state.comments.length" class="field-hint" role="status">No comments yet.</p>
        <ol v-else aria-label="Comments">
          <li v-for="comment in state.comments" :key="comment.id">
            <div class="comment-byline"><strong>{{comment.author}}</strong><time :datetime="comment.createdAt">{{dates.format(new Date(comment.createdAt))}}</time></div>
            <blockquote v-if="comment.replyTo"><strong>Reply to {{comment.replyTo.author}}</strong><p dir="auto">{{comment.replyTo.message}}</p></blockquote>
            <p dir="auto">{{comment.message}}</p>
          </li>
        </ol>
        <button v-if="state.nextOffset!==null" type="button" class="text-button" :disabled="state.loadingOlder" @click="reader.older()">{{state.loadingOlder?'Loading older comments…':'Load older comments'}}</button>
      </template>
    </template>
  </section>
</template>

<style scoped>
.deck-comments {min-width:0; overflow-wrap:anywhere}
.deck-comments header,.comment-byline {display:flex; align-items:baseline; justify-content:space-between; flex-wrap:wrap; gap:4px 12px}
.deck-comments h3,.deck-comments ol {margin:0; padding:0}
.deck-comments ol {list-style:none}
.deck-comments li {padding:14px 0; border-bottom:1px solid var(--border)}
.deck-comments li p {margin:6px 0 0; white-space:pre-wrap}
.deck-comments time,.deck-comments blockquote {color:var(--muted); font-size:.88em}
.deck-comments blockquote {margin:10px 0; padding-inline-start:12px; border-inline-start:2px solid var(--border)}
.deck-comments ol + button {margin-top:12px}
</style>
