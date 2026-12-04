<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {Folder,Plus,Star} from 'lucide-vue-next'
import type {FileTag,WorkspaceApi,WorkspaceRecord} from '@nextspace/contracts'
import {noteExcerpt,noteFolder,selectNotes} from '@nextspace/core/notes-view.mjs'

const props=defineProps<{records:WorkspaceRecord[];selected?:string|null;canCreate:boolean;api:WorkspaceApi;online:boolean;tagRevision:string}>()
const emit=defineEmits<{open:[record:WorkspaceRecord];create:[folder:string|undefined]}>()
const folder=ref<string>(),favorite=ref(false),tagId=ref(''),limit=ref(80)
const folders=computed(()=>[...new Set(props.records.filter(r=>r.kind==='note').map(noteFolder).filter(Boolean))].sort((a,b)=>a.localeCompare(b)))
const liveTags=ref<FileTag[]>([]),members=ref<Set<string>>(),error=ref(''),loading=ref(false)
const tags=computed(()=>[...new Map([...props.records.flatMap(record=>record.fileTags||[]),...liveTags.value].map(tag=>[tag.id,tag])).values()].sort((a,b)=>a.title.localeCompare(b.title)))
const notes=computed(()=>selectNotes(props.records,{folder:folder.value,favorite:favorite.value,tagId:tagId.value,members:members.value}))
watch([folder,favorite,tagId],()=>{limit.value=80})
const tagPickerUsed=ref(false)
watch([tagPickerUsed,()=>props.online],async([requested,online],_,cleanup)=>{
  let valid=true;cleanup(()=>{valid=false})
  if(!online)liveTags.value=[]
  if(requested&&online&&props.api.listNoteTags)try{const result=await props.api.listNoteTags();if(valid)liveTags.value=result}catch{/* Saved tags are usable offline. */}
},{immediate:true})
watch([tagId,()=>props.online,()=>props.tagRevision],async([id,online],_,cleanup)=>{
  let valid=true;cleanup(()=>{valid=false})
  members.value=undefined;error.value='';loading.value=false
  if(!id||!online||!props.api.readNoteTagMembers)return
  loading.value=true
  try{const ids=await props.api.readNoteTagMembers({tagId:id});if(valid)members.value=new Set(ids)}
  catch(reason){if(valid)error.value=reason instanceof Error?reason.message:'Could not check the current tag assignments.'}
  finally{if(valid)loading.value=false}
},{immediate:true})
</script>
<template>
  <section class="notes-page" aria-label="Notes">
    <header>
      <label>Folder<select v-model="folder" aria-label="Folder"><option :value="undefined">All folders</option><option value="">Notes root</option><option v-for="name in folders" :key="name" :value="name">{{name}}</option></select></label>
      <label>Tag<select v-model="tagId" aria-label="Tag" @focus="tagPickerUsed=true" @pointerdown="tagPickerUsed=true"><option value="">All tags</option><option v-for="tag in tags" :key="tag.id" :value="tag.id">{{tag.title}}</option></select></label>
      <button class="button" :aria-pressed="favorite" @click="favorite=!favorite"><Star :size="16" :fill="favorite?'currentColor':'none'"/>Favorites</button>
      <button class="button primary quick-note" :disabled="!canCreate" @click="emit('create',folder)"><Plus :size="16"/>Quick note</button>
    </header>
    <p v-if="error" class="inline-error" role="alert">{{error}}</p>
    <p v-if="!notes.length" class="note-empty" role="status">{{loading?'Checking tags…':'No notes match this view.'}}</p>
    <div v-else class="note-grid">
      <button v-for="record in notes.slice(0,limit)" :key="record.id" class="note-tile" :aria-pressed="record.id===selected" @click="emit('open',record)">
        <strong>{{record.title}} <Star v-if="record.favorite" :size="13" aria-label="Favorite"/></strong>
        <span v-if="noteExcerpt(record)" class="excerpt">{{noteExcerpt(record)}}</span>
        <small><Folder :size="12"/>{{noteFolder(record)||'Notes root'}}</small>
      </button>
    </div>
    <button v-if="notes.length>limit" class="button more" @click="limit+=80">Show more notes</button>
  </section>
</template>
<style scoped>
.notes-page{min-height:0;overflow:auto;flex:1;padding:12px}.notes-page header{display:flex;align-items:end;gap:12px;flex-wrap:wrap;margin-bottom:16px}.notes-page label{display:grid;gap:4px;color:var(--muted);font-size:12px}.notes-page select{max-width:min(19rem,74vw)}.quick-note{margin-inline-start:auto}.note-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,215px),1fr));gap:10px}.note-tile{background:var(--panel);color:var(--text);border:1px solid var(--border);border-top:3px solid var(--primary);border-radius:8px;display:flex;flex-direction:column;align-items:start;gap:8px;text-align:start;padding:14px;min-height:100px;overflow-wrap:anywhere}.note-tile[aria-pressed=true]{outline:2px solid var(--primary);outline-offset:-2px}.note-tile strong{font-size:15px}.excerpt{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}.note-tile small,.note-empty{color:var(--muted)}.note-tile small{display:flex;align-items:center;gap:5px;margin-top:auto}.more{margin-top:12px}
</style>
