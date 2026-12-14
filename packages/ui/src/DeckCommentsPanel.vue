<script setup lang="ts">
import {onBeforeUnmount, reactive, shallowRef, watch} from 'vue'
import {RefreshCw} from 'lucide-vue-next'
import {createCardCommentsReader, createCardCommentComposer, createCardCommentAvatars, validDeckCommentMessage, type CommentComposerState, type CardCommentsState} from '@nextspace/core/card-comments.mjs'
import type {WorkspaceApi} from '@nextspace/contracts'

const props = defineProps<{api: WorkspaceApi; cardId: string; active: boolean; online: boolean; canRead: boolean}>()
const state = shallowRef<CardCommentsState>()
const reader = createCardCommentsReader(offset => props.api.readDeckComments!({id: props.cardId, offset}), next => { state.value = next })
const form = shallowRef<CommentComposerState>({draft:'',sending:false,checkDelivery:false,error:''})
const composer = createCardCommentComposer(message=>props.api.createDeckComment!({id:props.cardId,message}), next=>{form.value=next})
const pictures = reactive(new Map<string,string>())
const avatars = createCardCommentAvatars(actorId=>props.api.readDeckCommentAvatar!({id:props.cardId,actorId}),(id,url)=>pictures.set(id,url))
watch(()=>[state.value?.comments,props.active,props.online,props.canRead],()=>{
  if (!props.canRead || !props.online || state.value?.phase==='error') { avatars.clear();pictures.clear() }
  else if (props.api.readDeckCommentAvatar) avatars.show(state.value?.comments||[],props.active)
})
async function post(){
  if(!props.canRead||!props.online||!props.api.createDeckComment)return
  const accepted=await composer.submit()
  if(accepted && props.canRead && props.online)reader.confirmed(accepted)
}
async function refresh(){
  await reader.refresh()
  if(state.value?.phase==='ready')composer.checked()
}
function initials(author:string){
  return author.trim().split(/\s+/u).slice(0,2).map(word=>Array.from(word)[0]).join('').toLocaleUpperCase()
}
function unavailablePicture(id?:string){ if(id) pictures.delete(id) }
watch(() => [props.active, props.online, props.canRead], () => {
  if (!props.online || !props.canRead) { reader.clear(); if (!props.canRead) composer.clear() }
  else if (props.active) void reader.open()
}, {immediate: true})
onBeforeUnmount(()=>{reader.clear();composer.clear();avatars.clear()})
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
        <button type="button" class="text-button" @click="refresh">Retry</button>
      </div>
      <template v-else-if="state?.phase==='ready'">
        <header><h3>Comments</h3><button type="button" class="text-button" aria-label="Refresh comments" :disabled="form.sending" @click="refresh"><RefreshCw :size="15"/>Refresh</button></header>
        <form v-if="api.createDeckComment" class="comment-composer" @submit.prevent="post">
          <label>Add a comment<textarea :value="form.draft" :disabled="form.sending" rows="2" @input="composer.edit(($event.target as HTMLTextAreaElement).value)" @keydown.ctrl.enter.prevent="post"/></label>
          <p v-if="form.error" class="inline-error" role="alert">{{form.error}}</p>
          <span v-if="Array.from(form.draft).length>1000" class="field-hint">Comments can contain up to 1,000 characters.</span>
          <button type="submit" class="button primary post-comment" :disabled="form.sending||form.checkDelivery||!validDeckCommentMessage(form.draft)">{{form.sending?'Posting…':'Post comment'}}</button>
        </form>
        <p v-if="!state.comments.length" class="field-hint" role="status">No comments yet.</p>
        <ol v-else aria-label="Comments">
          <li v-for="comment in state.comments" :key="comment.id">
            <div class="comment-byline"><span class="comment-author"><span class="avatar" aria-hidden="true"><img v-if="comment.actorId && pictures.get(comment.actorId)" :src="pictures.get(comment.actorId)" alt="" @error="unavailablePicture(comment.actorId)"/><template v-else>{{initials(comment.author)}}</template></span><strong>{{comment.author}}</strong></span><time :datetime="comment.createdAt">{{dates.format(new Date(comment.createdAt))}}</time></div>
            <blockquote v-if="comment.replyTo"><span class="comment-author"><span class="avatar" aria-hidden="true"><img v-if="comment.replyTo.actorId && pictures.get(comment.replyTo.actorId)" :src="pictures.get(comment.replyTo.actorId)" alt="" @error="unavailablePicture(comment.replyTo.actorId)"/><template v-else>{{initials(comment.replyTo.author)}}</template></span><strong>Reply to {{comment.replyTo.author}}</strong></span><p dir="auto">{{comment.replyTo.message}}</p></blockquote>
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
.comment-composer{display:grid;gap:6px;margin-block:12px}
.comment-composer label{display:grid;gap:4px}.comment-composer button{justify-self:end}
.comment-author{display:inline-flex;align-items:center;gap:8px}.avatar{display:inline-grid;place-items:center;flex:none;width:28px;height:28px;border-radius:50%;overflow:hidden;background:var(--primary-soft);color:var(--text);font-size:.75rem;font-weight:600}.avatar img{width:100%;height:100%;object-fit:cover}
.deck-comments header,.comment-byline {display:flex; align-items:baseline; justify-content:space-between; flex-wrap:wrap; gap:4px 12px}
.deck-comments h3,.deck-comments ol {margin:0; padding:0}
.deck-comments ol {list-style:none}
.deck-comments li {padding:14px 0; border-bottom:1px solid var(--border)}
.deck-comments li p {margin:6px 0 0; white-space:pre-wrap}
.deck-comments time,.deck-comments blockquote {color:var(--muted); font-size:.88em}
.deck-comments blockquote {margin:10px 0; padding-inline-start:12px; border-inline-start:2px solid var(--border)}
.deck-comments ol + button {margin-top:12px}
.comment-composer .button.post-comment{display:inline-flex;justify-self:end;align-self:flex-end;align-items:center;justify-content:center;min-height:40px;padding:8px 18px;border-radius:20px;border:1px solid var(--primary);background:var(--primary);color:var(--primary-text,#fff);font-weight:600}
.comment-composer .post-comment:disabled{opacity:.6;cursor:default}
</style>
