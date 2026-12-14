<script setup lang="ts">
import PriorityMarker from '@nextspace/ui/components/PriorityMarker.vue'
import DependencyIcon from '@nextspace/ui/components/DependencyIcon.vue'
import {tagAccent} from '@nextspace/core/record-presentation.mjs'
import {computed,defineAsyncComponent,onBeforeUnmount,onMounted,ref,shallowRef,watch} from 'vue'
import {BookOpen,CalendarDays,Check,CheckCheck,ChevronRight,Circle,Clock,ExternalLink,FileText,Folder,FolderKanban,Layers,ChevronDown,MapPin,Pencil,Pin,PinOff,Plus,X} from 'lucide-vue-next'
import type {ItemData,StickyNote} from './item-window-types'
import BoardTaskLayers from '@nextspace/ui/components/BoardTaskLayers.vue'
import PendingCardTasks from '@nextspace/ui/components/PendingCardTasks.vue'
import type {RecordTag} from '@nextspace/contracts'

const MarkdownEditor=defineAsyncComponent(()=>import('@nextspace/ui/components/MarkdownEditor.vue'))
const MarkdownContent=defineAsyncComponent(()=>import('@nextspace/ui/components/MarkdownContent.vue'))
const description=ref(''),descriptionBase=shallowRef<{id:string;body:string;etag?:string}>()
const descriptionDirty=computed(()=>Boolean(descriptionBase.value && description.value!==descriptionBase.value.body))
const port=window.itemWindow!
const data=shallowRef<ItemData>(), error=ref(''), item=computed(()=>data.value?.record)
const stackExpanded=ref(true), noHighlight=new Set<string>()
const childrenById=computed(()=>new Map(item.value?.subtasks.map(task=>[task.id,task])))
const subtaskPriority=(row:{id:string})=>childrenById.value.get(row.id)?.priorityMarker??null
const base=shallowRef<StickyNote>(), title=ref(''), content=ref(''),category=ref(''),working=ref(false)
const dirty=computed(()=>Boolean(base.value && (title.value!==base.value.title || content.value!==base.value.content || category.value!==base.value.category)))
const assignedTags=shallowRef<RecordTag[]>()
let request=0
let autoSave:ReturnType<typeof setTimeout>|undefined
async function loadNote(id:string) {
  const seq=++request
  void port.readNoteTags(id).then(tags=>{
    if(seq!==request || item.value?.id!==id)return
    assignedTags.value=tags.map(tag=>({...tag,color:tagAccent(tag.title,tag.color)}))
  }).catch(()=>{})
  try {
    const note=await port.readNote(id)
    if(seq!==request || item.value?.id!==id || dirty.value) return
    title.value=note.title;content.value=note.content;category.value=note.category;base.value=note;error.value=''
  } catch {
    if(seq===request) error.value='The latest note could not be opened for editing.'
  }
}
watch(()=>[item.value?.id,item.value?.etag],([id],[oldId])=>{
  if(id!==oldId){request++;base.value=undefined;assignedTags.value=undefined;title.value=content.value=category.value='';error.value=''}
  if(id && item.value?.kind==='note' && !id.startsWith('pending:') && !dirty.value)void loadNote(id)
})
function scheduleSave() {
  clearTimeout(autoSave)
  if(dirty.value && item.value?.editable && !working.value && !error.value && title.value.trim()) autoSave=setTimeout(()=>void save(),900)
}
watch([title,content,category],scheduleSave)
async function save() {
  if (!base.value || !item.value || working.value || !dirty.value) return
  working.value=true
  try {
    const draft={id:item.value.id,title:title.value,content:content.value,category:category.value,etag:base.value.etag,base:base.value}
    const saved=await port.saveNote(draft)
    if(item.value?.id!==draft.id)return
    if (title.value===draft.title) title.value=saved.title
    if (content.value===draft.content) content.value=saved.content
    if (category.value===draft.category) category.value=saved.category
    base.value=saved;error.value=''
  } catch(reason){error.value=reason instanceof Error?reason.message:'The note could not be saved.'}
  finally{working.value=false;scheduleSave()}
}
function editDescription(){
  if(!item.value?.descriptionEditable)return
  description.value=item.value.body||''
  descriptionBase.value={id:item.value.id,body:description.value,etag:item.value.etag}
}
async function saveDescription(){
  const original=descriptionBase.value
  if(!original||working.value||original.id!==item.value?.id)return
  working.value=true
  try {
    await port.saveDescription({id:original.id,baseDescription:original.body,etag:original.etag,description:description.value})
    descriptionBase.value=undefined;error.value=''
  } catch(reason){error.value=reason instanceof Error?reason.message:'The description could not be saved.'}
  finally{working.value=false}
}
function endDescription(){
  if(descriptionDirty.value && !window.confirm('Discard this description draft?'))return false
  descriptionBase.value=undefined;return true
}
function beforeClose(event:BeforeUnloadEvent){if(dirty.value||descriptionDirty.value){event.preventDefault();event.returnValue=''}}
async function close(){
  if(working.value || !endDescription())return
  if(dirty.value)await save()
  if(!dirty.value || window.confirm('Close this note and discard your unsaved changes?')){base.value=undefined;void act(()=>port.close())}
}
const kinds={task:['Task',CheckCheck],card:['Deck card',FolderKanban],note:['Note',FileText],page:['Collective page',BookOpen],event:['Calendar event',CalendarDays]} as const
const system=matchMedia('(prefers-color-scheme: dark)'),systemDark=ref(system.matches)
const night=computed(()=>data.value?.appearance.mode==='dark'||(data.value?.appearance.mode!=='light'&&systemDark.value))
const theme=computed(()=>{
  const appearance=data.value?.appearance,palette=night.value?appearance?.darkPalette:appearance?.light
  return {'--accent':palette?.primaryColor||appearance?.color,'--surface':palette?.surfaceColor,'--text':palette?.textColor,
    '--muted':palette?.mutedColor,'--border':palette?.borderColor,'--coverage':'68%','--item':item.value?.color}
})
function formatDate(value:string) {
  const dateOnly=/^\d{4}-\d{2}-\d{2}$/.test(value)
  const date=new Date(dateOnly ? value+'T12:00:00' : value)
  if(!Number.isFinite(date.getTime()))return value
  return date.toLocaleString(undefined,{dateStyle:'medium',timeStyle:dateOnly||item.value?.allDay?undefined:'short'})
}
async function act(job:()=>Promise<void>){try{await job();error.value=''}catch(reason){error.value=reason instanceof Error?reason.message:'Could not open this item.'}}
function open(id:string){void act(()=>port.openInPlanner(id))}
function themeChanged(){systemDark.value=system.matches}
function receive(value:ItemData){
  if(item.value?.id!==value.record?.id){descriptionBase.value=undefined;description.value='';stackExpanded.value=true}
  data.value=value;document.title=(value.record?.title||'Item unavailable')+' — NextGlance'}
let unsubscribe:(()=>void)|undefined, stopClose:(()=>void)|undefined
const captureNotice=ref('')
let stopNotice:(()=>void)|undefined
onMounted(async()=>{
  stopNotice=port.onCaptureNotice?.(message=>captureNotice.value=message)
  system.addEventListener('change',themeChanged)
  window.addEventListener('beforeunload',beforeClose)
  stopClose=port.onCloseRequested(()=>void close())
  let published=false
  unsubscribe=port.subscribe(value=>{published=true;receive(value)})
  try {const value=await port.read(); if(!published)receive(value)} catch {error.value='The saved item could not be opened.'}
})
onBeforeUnmount(()=>{stopNotice?.();request++;clearTimeout(autoSave);unsubscribe?.();stopClose?.();window.removeEventListener('beforeunload',beforeClose);system.removeEventListener('change',themeChanged)})
</script>
<template>
  <main class="float" :class="[{night,glass:data?.glass},item?.kind]" :style="theme">
    <header>
      <template v-if="item"><component :is="kinds[item.kind][1]" :style="{color:item.kind==='note'?'var(--note-accent)':item.color}"/><span class="identity">{{kinds[item.kind][0]}}</span></template>
      <span v-else class="identity">NextGlance</span>
      <nav aria-label="Item window">
        <button v-if="item" aria-label="New item" title="New item" @click="act(()=>port.openCapture(item!.kind==='page'?'note':item!.kind,0))"><Plus/></button>
        <button :title="data?.pinned?'Unpin window':'Pin window on top'" :aria-label="data?.pinned?'Unpin window':'Pin window on top'" :aria-pressed="data?.pinned" @click="act(()=>port.setPinned(!data?.pinned))"><component :is="data?.pinned?Pin:PinOff"/></button>
        <button v-if="item" title="Open in NextGlance" aria-label="Open in NextGlance" @click="open(item.id)"><ExternalLink/></button>
        <button title="Close item window" aria-label="Close item window" @click="close"><X/></button>
      </nav>
    </header>
    <article v-if="item?.kind==='note'" class="sticky">
      <template v-if="base && !base.readonly && item.editable">
        <input v-model="title" class="note-title" aria-label="Note title" maxlength="500">
        <MarkdownEditor v-model="content" class="note-text" label="Note text" :max-length="500000" allow-highlight pin-toolbar @link="url=>act(()=>port.external(url,0))" @keydown.capture.ctrl.enter.stop.prevent="save"/>
      </template>
      <template v-else><h1>{{item.title}}</h1><MarkdownContent class="body" :body="base?.content??item.body??''" @link="url=>act(()=>port.external(url,0))"/></template>
      <div v-if="(assignedTags??item.tags).length" class="chips">
        <span v-for="tag in assignedTags??item.tags" :key="tag.id">
          <i v-if="tag.color" :style="{backgroundColor:tag.color}"/>{{tag.title}}
        </span>
      </div>
      <footer v-if="base && !base.readonly && item.editable">
        <label title="Note folder"><Folder aria-hidden="true"/><input v-model="category" aria-label="Note folder" maxlength="200" placeholder="Notes root"></label>
        <button :disabled="working||!dirty||!title.trim()" @click="save"><Check v-if="!working&&!dirty" aria-hidden="true"/>{{working?'Saving…':dirty?'Save':'Saved'}}</button>
      </footer>
    </article>
    <div v-else-if="item" class="window-stack" :class="{layered:item.kind==='card'}">
    <article :class="'detail-'+item.kind">
      <p v-if="item.sourceTitle" class="source"><i/>{{item.sourceTitle}}</p>
      <div class="headline"><button v-if="item.kind==='task'" class="completion" :aria-pressed="item.completed" :aria-label="item.completed?'Mark incomplete':'Mark complete'" :disabled="!item.editable||!item.etag"
        @click="act(()=>port.completeTask({id:item!.id,etag:item!.etag,completed:!item!.completed}))"><component :is="item.completed?Check:Circle"/></button><h1>{{item.title}}</h1><PriorityMarker v-if="item.priorityMarker" :marker="item.priorityMarker"/></div>
      <div v-if="item.status||item.tags.length" class="chips">
        <span v-if="item.status" class="status">{{item.status}}</span>
        <span v-for="tag in item.tags" :key="tag.id"><i :style="{backgroundColor:tag.color||item.color}"/>{{tag.title}}</span>
      </div>
      <dl v-if="item.start||item.end||item.due||item.location">
        <template v-if="item.start"><dt><Clock v-if="item.kind==='event'"/>{{item.allDay?'All day':'Start'}}</dt><dd>{{formatDate(item.start)}}</dd></template>
        <template v-if="item.end"><dt>{{item.allDay?'Ends before':'End'}}</dt><dd>{{formatDate(item.end)}}</dd></template>
        <template v-if="item.due"><dt>Due</dt><dd>{{formatDate(item.due)}}</dd></template>
        <template v-if="item.location"><dt><MapPin/>Location</dt><dd>{{item.location}}</dd></template>
      </dl>
      <section v-if="item.body || item.descriptionEditable" aria-label="Description" class="item-description">
        <div class="description-heading"><h2>Description</h2><button v-if="item.descriptionEditable && !descriptionBase" @click="editDescription"><Pencil/> Edit</button></div>
        <template v-if="descriptionBase">
          <MarkdownEditor v-model="description" label="Description" :disabled="working" pin-toolbar @link="url=>act(()=>port.external(url,0))"/>
          <div class="description-actions"><button :disabled="working" @click="endDescription">Cancel</button><button :disabled="working||!descriptionDirty||!item.descriptionEditable" @click="saveDescription">Save</button></div>
        </template>
        <MarkdownContent v-else-if="item.body" class="body" :body="item.body" @link="url=>act(()=>port.external(url,0))"/>
      </section>
      <details v-if="item.checklist?.length"><summary>Checklist · {{item.checklist.filter(row=>row.checked).length}} / {{item.checklist.length}}</summary>
        <label v-for="row in item.checklist" :key="row.offset" class="task"><input type="checkbox" :checked="row.checked" :disabled="!item.editable"
          @click.prevent="act(()=>port.saveChecklist({id:item!.id,body:item!.body||'',offset:row.offset}))"><span>{{row.label}}</span></label>
      </details>
      <details v-if="item.dependencies?.length"><summary>Dependencies · {{item.dependencies.length}}</summary>
        <button v-for="row in item.dependencies" :key="row.id+row.incoming" class="task"
          :title="row.label+' '+row.title" :aria-label="(row.incoming?'Incoming':'Outgoing')+' · '+row.label+' '+row.title" @click="open(row.id)">
          <DependencyIcon :direction="row.incoming?'incoming':'outgoing'"/><span>{{row.title}}</span>
          <PriorityMarker v-if="row.priorityMarker" :marker="row.priorityMarker"/><ChevronRight/>
        </button>
      </details>
      <button v-if="item.subtasks.length" class="stack-toggle" :aria-expanded="stackExpanded" :aria-label="(stackExpanded?'Collapse':'Expand')+' subtasks for '+item.title" @click="stackExpanded=!stackExpanded">
        <Layers/>{{item.subtasks.length}} {{item.subtasks.length===1?'subtask':'subtasks'}}<ChevronDown :class="{folded:!stackExpanded}"/>
      </button>
    </article>
    <PendingCardTasks v-if="item.pending?.length" :items="item.pending"/>
    <section v-if="item.subtasks.length" class="subtask-list" aria-label="Subtasks">
      <BoardTaskLayers :records="item.subtasks" placement="subtasks" :expanded="stackExpanded" :primary-ids="noHighlight" :highlighted="noHighlight"
        :color-for="row=>row.color||'var(--muted)'" :source-color-for="row=>childrenById.get(row.id)?.sourceColor||'var(--muted)'"
        :status-for="row=>childrenById.get(row.id)?.displayStatus||''" :priority-for="subtaskPriority" @open="open($event.id)"/>
    </section>
    <label v-if="item.kind==='card'||item.kind==='task'" class="priority-option"><input type="checkbox" :checked="data?.showPriorityQuadrant" @change="act(()=>port.setShowPriorityQuadrant(!data?.showPriorityQuadrant))">Show priority quadrant</label>
    </div>
    <p v-else class="notice" role="status">{{data?'This item is unavailable.':'Opening item…'}}</p>
    <div v-if="captureNotice" class="capture-notice" role="status">{{captureNotice}}<button title="Dismiss" aria-label="Dismiss" @click="captureNotice=''"><X/></button></div>
    <p v-if="error" class="notice problem" role="alert">{{error}}</p>
  </main>
</template>
<style scoped>
.priority-option{display:flex;align-items:center;gap:6px;margin:6px 12px;color:var(--muted);font-size:12px}
article{overflow:auto;flex:1;padding:18px 20px;scrollbar-width:thin}
.source,.chips,.chips span,.task{display:flex;align-items:center;gap:6px}
.source{font-size:12px;color:var(--muted);margin:0 0 7px}
i{display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--item);flex-shrink:0}
h1{font-size:clamp(20px,5vw,29px);line-height:1.2;font-weight:650;overflow-wrap:anywhere;letter-spacing:-.025em}
.chips{flex-wrap:wrap;margin:11px 0}
.chips span{padding:3px 7px;border:1px solid var(--line);border-radius:8px;font-size:12px}
.status{background:color-mix(in srgb,var(--item) 17%,transparent)}
dl{display:grid;grid-template-columns:max-content 1fr;gap:5px 15px;margin:15px 0}
dt,small{color:var(--muted)}dd{margin:0}
.body{overflow-wrap:anywhere;line-height:1.55;margin-top:12px;font-size:14px}
section{margin-top:16px;border-top:1px solid var(--line);padding-top:12px}
h2{font-size:14px;margin-bottom:6px}.task{width:100%;padding:7px 4px;border:0;border-bottom:1px solid var(--line);background:transparent;text-align:left}
.task:hover{background:var(--panel)}.task span{flex:1;overflow-wrap:anywhere}.task svg{color:var(--muted)}.done{text-decoration:line-through;color:var(--muted)}
</style>
<style scoped>
.headline,dt,footer{display:flex;align-items:center;gap:8px}.headline h1{white-space:normal}.completion{background:transparent;color:var(--item);border:0}.completion svg{width:24px;height:24px}
.detail-card,.detail-event{margin:12px;padding:14px;border:1px solid var(--line);border-radius:8px;border-inline-start:4px solid var(--item);background:color-mix(in srgb,var(--item) 10%,var(--surface))}
.detail-event dl{padding-block:14px;border-block:1px solid var(--line)}dt svg,.task svg{width:16px;height:16px;flex-shrink:0}details{margin-top:12px}summary{cursor:pointer;font-weight:600}.task span{min-width:0;overflow-wrap:anywhere}
.float.note {
  --note-accent:var(--item,var(--muted));
  --writing-surface:color-mix(in srgb,var(--surface) 88%,var(--item,var(--surface)));
  background:var(--writing-surface);
  box-shadow:none;
}
.float.note.night {
  --note-accent:var(--item,var(--muted));
  --writing-surface:color-mix(in srgb,var(--surface) 92%,var(--item,var(--surface)));
}
.float.note.glass {background:color-mix(in srgb,var(--writing-surface) var(--coverage),transparent)}
@media(forced-colors:active),(prefers-reduced-transparency:reduce){.float.note.glass{background:var(--writing-surface)}}
.note>header {gap:7px;min-height:35px;padding:3px 4px 3px 14px;border:0;border-top:2px solid var(--note-accent);background:color-mix(in srgb,var(--note-accent) 7%,transparent);color:var(--muted)}
.note>header .identity {font-size:12px;font-weight:550}
.note>header nav button {width:30px;height:28px}
.note>header nav [aria-pressed=true] {color:var(--note-accent);background:transparent}
.sticky {background:transparent;display:flex;flex-direction:column;gap:12px;min-height:0;padding:10px 19px 12px;color:var(--text)}
.sticky :is(input,textarea) {font:inherit;color:inherit;background:transparent;border:0;padding:0;box-sizing:border-box}
.sticky :is(.note-title,h1) {width:100%;margin:0;font-size:20px;font-weight:650;line-height:1.35;letter-spacing:-.02em}
.sticky :is(.note-text,.body) {flex:1;min-height:45px;margin:0;font-size:14px;line-height:1.6}
.sticky .note-text {min-height:110px;background:transparent;border:0;border-radius:0;padding:0;--markdown-body-limit:none}
.sticky .note-text :deep(.markdown-editor-header){position:absolute;width:1px;height:1px;padding:0;border:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.sticky .note-text :deep(.markdown-editor-visual .markdown-rich-text){padding-inline:0}
.sticky .note-text :deep(.markdown-editor-toolbar),.sticky .note-text :deep(.markdown-editor-source textarea) {background:transparent}
.sticky .note-text :deep(.markdown-editor-toolbar button){border:0;background:transparent;color:var(--text)}
.sticky .note-text :deep(.markdown-editor-toolbar button:hover),.sticky .note-text :deep(.markdown-editor-toolbar button[aria-pressed=true]){background:var(--line)}
.sticky .note-text :deep(.markdown-editor-body){flex:1}
.sticky .note-text :deep(.markdown-rich-text){min-height:95px}
.sticky .note-text :deep(.markdown-editor-visual),.sticky .note-text :deep(.markdown-rich-text){background:transparent}
.window-stack{overflow:auto;flex:1;min-height:0;scrollbar-width:thin}
.window-stack>article{overflow:visible}
.window-stack.layered{padding:10px 12px}
.window-stack.layered>.detail-card{position:relative;z-index:2;margin:0}
.subtask-list{position:relative;z-index:1;margin:0;padding:0;border:0}
.stack-toggle{display:inline-flex;align-items:center;gap:5px;margin-top:12px;padding:4px 2px;color:var(--primary);background:transparent;border:0;font:inherit;font-weight:600}
.stack-toggle svg{width:13px;height:13px}.stack-toggle .folded{transform:rotate(-90deg)}
.description-heading,.description-actions{display:flex;align-items:center;justify-content:space-between;gap:8px}
.description-heading button,.description-actions button{background:var(--surface);color:var(--accent);border:1px solid var(--line);border-radius:5px;padding:4px 8px}
.description-actions{justify-content:flex-end;margin-top:8px}
.description-heading svg{width:13px;height:13px}
.sticky .chips {gap:7px;flex-wrap:wrap;margin:0}
.sticky .chips span {padding:2px 6px;border:0;border-radius:4px;color:var(--muted);background:color-mix(in srgb,var(--text) 6%,transparent);font-size:11px}
.sticky footer {flex-wrap:wrap;gap:6px;justify-content:space-between;margin-top:auto;padding-top:8px;border-top:1px solid var(--line);color:var(--muted);font-size:12px}
.sticky footer label {flex:1;display:flex;align-items:center;gap:6px;min-width:80px}
.sticky footer input {width:100%;min-width:0;padding:4px 2px}
.sticky footer button {display:inline-flex;align-items:center;gap:4px;min-height:26px;padding:2px 5px;color:var(--accent);background:transparent;border:0;border-radius:4px}
.sticky footer button:disabled {color:var(--muted);cursor:default}
.sticky footer svg {width:14px;height:14px}
.note :is(input,textarea,button):focus-visible {outline:2px solid var(--accent);outline-offset:1px;border-radius:3px}
.note>header button:focus-visible {outline-offset:-2px}
</style>
