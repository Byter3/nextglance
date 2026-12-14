<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {CalendarDays,CheckSquare,Columns3,Folder,FolderOpen,Layers,Plus,Star} from 'lucide-vue-next'
import type {FileTag,Relation,Workspace,WorkspaceApi,WorkspaceRecord} from '@nextspace/contracts'
import {noteAttachments,noteColor,noteFolder,noteFolderPaths,selectNotes} from '@nextspace/core/notes-view.mjs'
import {noteFolderPath} from '@nextspace/core/item-actions.mjs'
import MarkdownContent from './MarkdownContent.vue'

const props=defineProps<{records:WorkspaceRecord[];scopeRecords:WorkspaceRecord[];relations:Relation[];workspace:Workspace;selected?:string|null;canCreate:boolean;newFolder?:(path:string)=>Promise<boolean>;canBrowse?:boolean;api:WorkspaceApi;online:boolean;tagRevision:string}>()
const emit=defineEmits<{open:[record:WorkspaceRecord];create:[folder:string|undefined]}>()
const folder=ref<string>(),favorite=ref(false),tagId=ref(''),limit=ref(80)
const directories=ref<Record<string,string[]>>({})
const editingFolder=ref(false),savingFolder=ref(false),folderName=ref(''),folderError=ref(''),folderReload=ref(0)
const folderPath=computed(()=>noteFolderPath(folder.value||'',folderName.value))
const folders=computed(()=>noteFolderPaths([...props.scopeRecords.filter(r=>r.kind==='note').map(noteFolder),...Object.values(directories.value).flat()]))
watch([folder,()=>props.canBrowse,folderReload],async([current,canRead],_,invalidate)=>{
  let valid=true
  invalidate(()=>{valid=false})
  folderError.value=''
  if(!canRead||!props.api.listNoteFolders){directories.value={};return}
  const parent=current||''
  try{
    const rows=await props.api.listNoteFolders({category:parent})
    if(valid)directories.value={...directories.value,[parent]:rows.map(row=>String(row.remote?.category||row.title)).filter(Boolean)}
  }catch{if(valid)folderError.value='Could not check for empty folders. Saved notes are still available.'}
},{immediate:true})
async function submitFolder(){
  const path=folderPath.value,parent=folder.value||''
  if(!props.newFolder||!path||savingFolder.value)return
  savingFolder.value=true
  try{
    if(!await props.newFolder(path)){folderError.value='Could not confirm the new folder. Check the name and your connection.';return}
    directories.value={...directories.value,[parent]:[...(directories.value[parent]||[]),path]}
    editingFolder.value=false
    folderName.value=''
    chooseFolder(path)
  }finally{savingFolder.value=false}
}
const attachments=computed(()=>noteAttachments(props.scopeRecords,props.relations))
const folderPaneOpen=ref(false)
function chooseFolder(path?:string){editingFolder.value=false;folder.value=path;folderPaneOpen.value=false}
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
    <aside class="note-folder-pane" aria-label="Note folders">
      <button class="folder-toggle button" :aria-expanded="folderPaneOpen" @click="folderPaneOpen=!folderPaneOpen"><Folder :size="16"/>{{folder===undefined?'All notes':folder||'Notes root'}}</button>
      <nav :class="{expanded:folderPaneOpen}" aria-label="Folders">
        <button :aria-current="folder===undefined?'page':undefined" @click="chooseFolder()"><Layers :size="16"/>All notes</button>
        <button :aria-current="folder===''?'page':undefined" @click="chooseFolder('')"><Folder :size="16"/>Notes root</button>
        <button v-for="path in folders" :key="path" :aria-label="path" :title="path" :aria-current="folder===path?'page':undefined" :style="{'--folder-depth':Math.min(path.split('/').length,8)}" @click="chooseFolder(path)"><component :is="folder===path?FolderOpen:Folder" :size="16"/><span>{{path.split('/').at(-1)}}</span></button>
      </nav>
    </aside>
    <div class="note-list">
    <header>
      <label>Tag<select v-model="tagId" aria-label="Tag" @focus="tagPickerUsed=true" @pointerdown="tagPickerUsed=true"><option value="">All tags</option><option v-for="tag in tags" :key="tag.id" :value="tag.id">{{tag.title}}</option></select></label>
      <button class="button" :aria-pressed="favorite" @click="favorite=!favorite"><Star :size="16" :fill="favorite?'currentColor':'none'"/>Favorites</button>
      <button v-if="newFolder" class="button" type="button" :disabled="savingFolder" :aria-expanded="editingFolder" @click="editingFolder=!editingFolder"><Folder :size="16"/>New folder</button>
      <button class="button primary quick-note" :disabled="!canCreate" @click="emit('create',folder)"><Plus :size="16"/>Quick note</button>
    </header>
    <form v-if="editingFolder" class="folder-form" @submit.prevent="submitFolder">
      <label>New folder in {{folder||'Notes root'}}<input v-model="folderName" :disabled="savingFolder" required placeholder="Folder name" aria-label="Folder name"/></label>
      <button type="button" class="button" :disabled="savingFolder" @click="editingFolder=false">Cancel</button>
      <button class="button primary" :disabled="savingFolder||!folderPath||!newFolder">{{savingFolder?'Creating…':'Create folder'}}</button>
      <small v-if="folderName&&!folderPath" class="inline-error">Use a single folder name without slashes. The full path can contain up to 200 characters.</small>
    </form>
    <p v-if="folderError" class="inline-error" role="alert">{{folderError}} <button class="text-button" @click="folderReload++">Retry</button></p>
    <p v-if="error" class="inline-error" role="alert">{{error}}</p>
    <p v-if="!notes.length" class="note-empty" role="status">{{loading?'Checking tags…':'No notes match this view.'}}</p>
    <div v-else class="note-grid">
      <button v-for="record in notes.slice(0,limit)" :key="record.id" class="note-tile" :style="{'--note-color':noteColor(record,workspace)}" :aria-pressed="record.id===selected" @click="emit('open',record)">
        <strong>{{record.title}} <Star v-if="record.favorite" :size="13" aria-label="Favorite"/></strong>
        <MarkdownContent v-if="record.body??record.noteExcerpt" class="excerpt" excerpt :body="record.body??record.noteExcerpt??''"/>
        <small><Folder :size="12"/>{{noteFolder(record)||'Notes root'}}</small>
        <span v-if="attachments.has(record.id)" class="note-attachments"><span v-for="item in attachments.get(record.id)" :key="item.id" :title="item.title"><component :is="item.kind==='card'?Columns3:item.kind==='event'?CalendarDays:CheckSquare" :size="13"/><span class="sr-only">Attached {{item.kind}} · </span>{{item.title}}</span></span>
      </button>
    </div>
    <button v-if="notes.length>limit" class="button more" @click="limit+=80">Show more notes</button>
    </div>
  </section>
</template>
<style scoped>
.notes-page{min-height:0;overflow:auto;flex:1;padding:12px}.notes-page header{display:flex;align-items:end;gap:12px;flex-wrap:wrap;margin-bottom:16px}.notes-page label{display:grid;gap:4px;color:var(--muted);font-size:12px}.notes-page select{max-width:min(19rem,74vw)}.quick-note{margin-inline-start:auto}.note-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,215px),1fr));gap:10px}.note-tile{background:var(--panel);color:var(--text);border:1px solid var(--border);border-top:3px solid var(--border-strong,var(--border));border-radius:8px;display:flex;flex-direction:column;align-items:start;gap:8px;text-align:start;padding:14px;min-height:100px;overflow-wrap:anywhere}.note-tile[aria-pressed=true]{outline:2px solid var(--primary);outline-offset:-2px}.note-tile strong{font-size:15px}.excerpt{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}.note-tile small,.note-empty{color:var(--muted)}.note-tile small{display:flex;align-items:center;gap:5px;margin-top:auto}.more{margin-top:12px}
.folder-form{display:flex;align-items:end;flex-wrap:wrap;gap:8px;padding:12px;background:var(--surface);border:1px solid var(--border);border-radius:10px}
.folder-form label{flex:1 1 180px;display:grid;gap:4px;overflow-wrap:anywhere}
.folder-form input{width:100%;min-width:0}
</style>
<style scoped>
.notes-page{display:flex;padding:0;gap:0;overflow:hidden}
.note-folder-pane{flex:0 1 13rem;min-width:9rem;overflow:auto;padding:10px 6px;border-inline-end:1px solid var(--border)}
.note-folder-pane nav{display:grid;gap:2px}
.note-folder-pane nav button{display:flex;align-items:center;gap:7px;min-height:36px;padding:5px 8px;padding-inline-start:calc(8px + var(--folder-depth,0) * 10px);text-align:start;border-radius:6px;color:var(--text);overflow-wrap:anywhere}
.note-folder-pane nav svg,.note-attachments svg{flex:none}
.note-folder-pane nav button:hover,.note-folder-pane nav button[aria-current]{background:var(--primary-soft);color:var(--primary-soft-text,var(--primary))}
.folder-toggle{display:none}.note-list{flex:1;min-width:0;padding:12px;overflow:auto}
.note-tile{background:color-mix(in srgb,var(--note-color,var(--surface)) 9%,var(--surface));border-top-color:var(--note-color,var(--border-strong,var(--border)))}
.note-attachments{display:flex;flex-wrap:wrap;gap:4px}.note-attachments>span{display:flex;align-items:center;gap:4px;padding:2px 6px;border:1px solid var(--border);border-radius:4px;font-size:12px}
.note-attachments .sr-only{position:absolute;inline-size:1px;block-size:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
@media(max-width:680px){.notes-page{flex-direction:column}.note-folder-pane{min-width:0;flex:none;max-height:40%;border-inline-end:0;border-bottom:1px solid var(--border)}.folder-toggle{display:flex}.note-folder-pane nav:not(.expanded){display:none}}
</style>
