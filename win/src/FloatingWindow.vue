<script setup lang="ts">
import {computed,defineAsyncComponent,onBeforeUnmount,onMounted,ref,shallowRef,watch} from 'vue'
import {CalendarDays,Check,ChevronDown,ChevronRight,Circle,Columns3,CornerDownRight,ExternalLink,FileText,Folder,LayoutGrid,List,Maximize2,Minimize2,Pin,PinOff,Plus,Settings2,X} from 'lucide-vue-next'
import type {WidgetRow} from '@nextspace/core/widgets.mjs'
import type {FloatingPayload} from './floating-types'
import {floatingSections,zonedClock} from './floating-layout'
import FloatingTimeline from './FloatingTimeline.vue'
import FloatingCalendar from './FloatingCalendar.vue'
import PriorityMarker from '@nextspace/ui/components/PriorityMarker.vue'

const MarkdownContent=defineAsyncComponent(()=>import('@nextspace/ui/components/MarkdownContent.vue'))
const port=window.floatingView!
const data=shallowRef<FloatingPayload>(),error=ref(''),now=ref(new Date())
const system=matchMedia('(prefers-color-scheme: dark)'),darkSystem=ref(system.matches)
const icon=import.meta.env.BASE_URL+'nextspace.svg'
const view=computed(()=>data.value?.view)
const config=computed(()=>data.value?.config)
const night=computed(()=>{
  const mode=config.value?.theme??data.value?.appearance.mode
  return mode==='dark'||(mode!=='light'&&darkSystem.value)
})
const theme=computed(()=>{
  const appearance=data.value?.appearance,palette=night.value?appearance?.darkPalette:appearance?.light
  return {'--accent':palette?.primaryColor||appearance?.color,'--surface':palette?.surfaceColor,'--text':palette?.textColor,
    '--muted':palette?.mutedColor,'--border':palette?.borderColor,'--coverage':(100-(config.value?.transparency??32))+'%'}
})
const clock=computed(()=>zonedClock(now.value,view.value?.timeZone))
const pendingGroups=ref(new Map<string,boolean>())
const foldedGroups=computed(()=>{
  const folded=new Set(config.value?.collapsedListGroups)
  for(const [id,value] of pendingGroups.value) {if(value)folded.add(id);else folded.delete(id)}
  return folded
})
// Renderer publications cross IPC, so even unchanged rows arrive as new
// objects. Compare groups once per payload. Frequent freshness/header updates
// reuse the result, and a single large group still benefits from row memoization.
const sections=computed(()=>{
  const groups=floatingSections(view.value?.rows||[],foldedGroups.value)
  return groups.map((group,index)=>({
    ...group,key:group.heading?.id||index,
    stamp:groups.length===1 ? group : JSON.stringify(group),
    folded:Boolean(group.heading && foldedGroups.value.has(group.heading.id)),
  }))
})
const foldedParents=shallowRef(new Set<string>())
const parentStorageKey=computed(()=>{
  if(!data.value?.windowId || !config.value) return ''
  const {accountKey,scopeId,page}=config.value
  return 'nextspace.float.parents.'+JSON.stringify([accountKey,data.value.windowId,scopeId,page])
})
watch(parentStorageKey,key=>{
  let saved:unknown
  try {saved=key?JSON.parse(localStorage.getItem(key)??'[]'):[]} catch {saved=[]}
  foldedParents.value=new Set(Array.isArray(saved)?saved.filter((id):id is string=>typeof id==='string'):[])
},{flush:'sync'})
function toggleParent(id:string) {
  const next=new Set(foldedParents.value)
  if(next.has(id))next.delete(id)
  else next.add(id)
  foldedParents.value=next
  if(parentStorageKey.value)try{localStorage.setItem(parentStorageKey.value,JSON.stringify([...next]))}catch{/* The current window can still fold rows in memory. */}
}
async function toggleGroup(id:string) {
  if(!config.value)return
  const folded=!foldedGroups.value.has(id)
  pendingGroups.value.set(id,folded)
  try{await port.setListGroupCollapsed(id,folded,config.value.generation)}
  catch(reason){if(pendingGroups.value.get(id)===folded)pendingGroups.value.delete(id);throw reason}
}
const compact=computed(()=>config.value?.density!=='comfortable')
const isBoard=computed(()=>view.value?.page==='board')
const chart=computed(()=>Boolean(view.value?.timelineAxis||view.value?.month||view.value?.calendarGrid))
const canFocus=computed(()=>Boolean((view.value?.timelineAxis?.ticks.length||0)>2 || (view.value?.calendarGrid?.days.length||0)>1 || (view.value?.calendarGrid && view.value.calendarGrid.hourEnd-view.value.calendarGrid.hourStart>4)))
const focus=ref(false),listInstead=ref(false)
const kinds=computed(()=>config.value?.kinds||[])
const notesList=ref<HTMLElement>()
watch([view,notesList],([view,element],_,onCleanup)=>{
  if(view?.page!=='notes' || !element || !port.previewNotes)return
  const generation=config.value!.generation,visible=new Set<string>()
  let timer:ReturnType<typeof setTimeout>|undefined
  const observer=new IntersectionObserver(entries=>{
    for (const entry of entries) {
      const id=(entry.target as HTMLElement).dataset.previewId
      if (!id) continue
      if (entry.isIntersecting)visible.add(id)
      else visible.delete(id)
    }
    clearTimeout(timer)
    timer=setTimeout(()=>{if(visible.size)void port.previewNotes([...visible].slice(0,24),generation).catch(()=>{})},120)
  })
  for (const node of element.querySelectorAll('[data-preview-id]'))observer.observe(node)
  onCleanup(()=>{observer.disconnect();clearTimeout(timer)})
},{flush:'post'})
const preferredKind={overview:'task',notes:'note',calendar:'event',board:'card',timeline:'task',list:'task'} as const
function glyph(row:WidgetRow){return row.kind==='note'?FileText:row.kind==='event'?CalendarDays:row.kind==='card'?Columns3:row.completed?Check:Circle}
let unsubscribe:(()=>void)|undefined,stopClose:(()=>void)|undefined, stopFreshness:(()=>void)|undefined,timer:ReturnType<typeof setTimeout>|undefined
const lastChecked=ref('')
function tick(){now.value=new Date();timer=setTimeout(tick,60000-now.value.getTime()%60000)}
function updateClock(){
  clearTimeout(timer)
  if(chart.value && !listInstead.value && !document.hidden)tick()
}
watch([chart,listInstead],updateClock)
function receive(value:FloatingPayload){
  if(data.value?.windowId!==value.windowId || data.value?.config.generation!==value.config.generation || value.view.state==='unavailable'){
    pendingGroups.value.clear()
  }
  const saved=new Set(value.config.collapsedListGroups)
  for(const [id,folded] of pendingGroups.value)if(saved.has(id)===folded)pendingGroups.value.delete(id)
  data.value=value
  lastChecked.value=value.view.sourceVerifiedAt||''
  document.title=value.view.title+' — NextGlance'
}
function appearanceChanged(){darkSystem.value=system.matches}
async function act(job:()=>Promise<void>){try{await job();error.value=''}catch(reason){error.value=reason instanceof Error?reason.message:'This action could not finish.'}}
function select(id?:string){void act(()=>view.value?.page==='notes' && id ? port.openSticky(id) : port.openInPlanner(id))}
function newItem(){
  const cfg=config.value, page=view.value?.page
  if(!cfg||!page||!kinds.value.length)return
  const wanted=preferredKind[page], kind=kinds.value.includes(wanted)?wanted:kinds.value[0]!
  void act(()=>port.openCapture(kind,cfg.generation))
}
function chooseFolder(event:Event){
  const value=JSON.parse((event.currentTarget as HTMLSelectElement).value)
  if(config.value)void act(()=>port.setNoteFolder(value??undefined,config.value!.generation))
}
function closeWindow(){void act(()=>port.close())}
watch([()=>config.value?.page,()=>config.value?.scopeId,()=>config.value?.calendarLayout],()=>{focus.value=false;listInstead.value=false})
const captureNotice=ref('')
let stopNotice:(()=>void)|undefined
onMounted(async()=>{
  stopNotice=port.onCaptureNotice?.(message=>captureNotice.value=message)
  stopClose=port.onCloseRequested?.(closeWindow)
  system.addEventListener('change',appearanceChanged)
  document.addEventListener('visibilitychange',updateClock)
  let published=false
  unsubscribe=port.subscribe(value=>{published=true;receive(value)})
  stopFreshness=port.subscribeFreshness?.(update=>{if(data.value?.windowId===update.windowId)lastChecked.value=update.sourceVerifiedAt||''})
  try{const value=await port.read();if(!published)receive(value)}catch{error.value='The saved window could not open.'}
})
onBeforeUnmount(()=>{stopNotice?.();unsubscribe?.();stopFreshness?.();stopClose?.();clearTimeout(timer);document.removeEventListener('visibilitychange',updateClock);system.removeEventListener('change',appearanceChanged)})
</script>
<template>
  <main class="float" :class="{night,glass:data?.glass&&config?.transparency,compact,'note-collection':view?.page==='notes'}" :style="theme">
    <header>
      <img :src="icon" alt="" width="25" height="25">
      <div class="identity" :title="lastChecked?'Last checked '+new Date(lastChecked).toLocaleString():undefined"><h1>{{view?.title||'NextGlance'}}</h1><p v-if="view?.contextLabel">{{view.contextLabel}}</p></div>
      <nav aria-label="Window controls">
        <button aria-label="Configure window" title="Configure window" @click="act(()=>port.configure())"><Settings2/></button>
        <button :aria-label="data?.pinned?'Unpin window':'Pin window on top'" :title="data?.pinned?'Unpin window':'Pin window on top'" :aria-pressed="data?.pinned" @click="act(()=>port.setPinned(!data?.pinned))"><Pin v-if="data?.pinned"/><PinOff v-else/></button>
        <button title="Open in NextGlance" aria-label="Open in NextGlance" @click="select()"><ExternalLink/></button>
        <button title="Close window" aria-label="Close window" @click="closeWindow"><X/></button>
      </nav>
    </header>
    <div v-if="view && view.state!=='unavailable'" class="tools">
      <div class="new-action" v-if="kinds.length">
        <button class="tool-button" @click="newItem"><Plus/>{{view.page==='notes'?'Quick note':'New item'}}</button>
      </div>
      <div class="display-actions">
        <button v-if="chart" class="tool-button" :aria-pressed="listInstead" @click="listInstead=!listInstead"><component :is="listInstead?LayoutGrid:List"/>{{listInstead?'Show chart':'Show rows'}}</button>
        <button v-if="canFocus && !listInstead" class="tool-button" :aria-pressed="focus" @click="focus=!focus"><component :is="focus?Minimize2:Maximize2"/>{{focus?'Zoom out':'Zoom in'}}</button>
      </div>
    </div>
    <label v-if="view?.page==='notes'&&!config?.noteId&&view.state!=='unavailable'" class="note-folder-picker">
      <Folder aria-hidden="true"/><select aria-label="Notes folder" :value="JSON.stringify(config?.noteFolder??null)" @change="chooseFolder">
        <option value="null">All notes</option><option :value="JSON.stringify('')">Notes root</option>
        <option v-if="config?.noteFolder&&!view.noteFolders?.includes(config.noteFolder)" :value="JSON.stringify(config.noteFolder)">Unavailable folder</option>
        <option v-for="name in view.noteFolders" :key="name" :value="JSON.stringify(name)">{{name}}</option>
      </select>
    </label>
    <div v-if="captureNotice"  class="capture-notice" role="status">{{captureNotice}}<button title="Dismiss" aria-label="Dismiss" @click="captureNotice=''"><X/></button></div>
    <p v-if="error" class="notice problem" role="alert">{{error}}</p>
    <div v-if="view" class="content">
      <p v-if="view.message" class="notice">{{view.message}}</p>
      <template v-if="view.state!=='unavailable' && !listInstead">
        <FloatingTimeline v-if="view.timelineAxis" :view="view" :today="clock.date" :minute="clock.minute" :focus="focus" :comfortable="!compact" :folded-parents="foldedParents" @toggle-parent="toggleParent" @select="select"/>
        <FloatingCalendar v-if="view.calendarGrid||view.month" :view="view" :today="clock.date" :minute="clock.minute" :focus="focus" @select="select" @date="day=>act(()=>port.openDate(day))"/>
      </template>
      <div v-if="view.state==='ready' && (!chart||listInstead)" ref="notesList" :class="isBoard?'board':view.page==='notes'?'notes-list':'list'">
        <section v-for="section in sections" :key="section.key" v-memo="[section.stamp,section.folded,view.page]" class="panel" :style="{'--group':section.heading?.color}">
          <h2 v-if="section.heading && view.page==='list'" class="list-group-heading"><button :aria-expanded="!section.folded"
            @click="act(()=>toggleGroup(section.heading!.id))"><component :is="section.folded?ChevronRight:ChevronDown"/><i v-if="section.heading.color"/>{{section.heading.title}}<small>{{section.heading.sectionCount}}</small></button></h2>
          <h2 v-else-if="section.heading"><i v-if="section.heading.color"/>{{section.heading.title}}<small>{{section.heading.sectionCount}}</small></h2>
          <button v-for="row in section.items" :key="row.id" v-memo="[JSON.stringify(row),view.page,section.heading?.title]" class="item" :data-preview-id="view.page==='notes' && (!row.summary||row.needsNotePreview) ? row.recordId : undefined" :class="{child:row.parentId,completed:row.completed}" :style="{'--item':row.color,'--status':row.statusColor}" :title="row.title" @click="select(row.recordId)">
            <span class="item-heading"><CornerDownRight v-if="row.parentId" class="indent"/><component :is="glyph(row)"/><strong>{{row.title}}</strong><PriorityMarker v-if="row.priorityMarker" :marker="row.priorityMarker"/></span>
            <MarkdownContent v-if="view.page==='notes' && row.summary" class="excerpt" :body="row.summary" excerpt/>
            <span v-if="row.attachmentLabel" class="item-source">{{row.attachmentLabel}}</span>
            <span v-if="row.secondaryLabel || view.page==='notes' && row.subtitle" class="item-source">{{row.secondaryLabel || row.subtitle}}</span>
            <span v-if="row.trailingLabel||row.leadingLabel||row.nativeStatusLabel||row.statusLabel" class="item-meta">
              <small v-if="row.nativeStatusLabel || (row.statusLabel && row.statusLabel!==section.heading?.title)" class="status"><i/>{{row.nativeStatusLabel||row.statusLabel}}</small>
              <small v-if="row.trailingLabel||row.leadingLabel"><CalendarDays/>{{row.trailingLabel||row.leadingLabel}}</small>
            </span>
          </button>
          <button v-if="isBoard && (section.heading?.sectionCount||0)>section.items.length" class="more" @click="select()">View column in planner <ChevronRight/></button>
        </section>
      </div>
      <button v-if="view.truncated" class="more" @click="select()">See all in NextGlance <ChevronRight/></button>
    </div>
  </main>
</template>
<style scoped>
.board .item-heading :deep(.priority-marker){margin-inline-start:auto}
.note-folder-picker{display:flex;align-items:center;gap:6px;padding:4px 12px;color:var(--muted)}
.note-folder-picker select{min-width:0;max-width:100%;padding:5px 8px;color:var(--text);background:var(--panel);border:1px solid var(--line);border-radius:5px}
.note-folder-picker option{color:var(--text);background:var(--surface)}
.float.note-collection {box-shadow:none}
.note-collection.glass {background:color-mix(in srgb,var(--surface) var(--coverage),transparent)}
@media(forced-colors:active),(prefers-reduced-transparency:reduce){.note-collection.glass{background:var(--surface)}}
.note-collection .content {padding:4px 9px}
.notes-list .panel {background:transparent;border:0;border-radius:0}
.notes-list h2 {margin-top:8px;color:var(--muted);font-size:12px}
.notes-list .item {
  display:grid;grid-template-columns:15px minmax(0,1fr);column-gap:8px;row-gap:3px;
  position:relative;width:100%;min-width:0;margin:0;padding:11px 9px 11px 11px;
  background:color-mix(in srgb,var(--item,var(--surface)) 12%,var(--surface));border:0;border-radius:2px;color:var(--text);
}
.notes-list .item::before {content:"";position:absolute;inset:5px auto 5px 0;width:2px;background:color-mix(in srgb,var(--item,var(--muted)) 52%,var(--muted))}
.note-collection.glass .notes-list .item {background:color-mix(in srgb,var(--item,var(--surface)) 12%,var(--panel))}
@media(forced-colors:active),(prefers-reduced-transparency:reduce){.note-collection.glass .notes-list .item{background:var(--surface)}}
.notes-list .item+.item {margin-top:3px}
.compact .notes-list .item {padding-block:8px}
.notes-list .item:hover,.notes-list .item:focus-visible {background:color-mix(in srgb,var(--accent) 12%,var(--surface))}
.notes-list .item-heading {display:contents}
.notes-list .item-heading>svg {width:14px;height:14px;margin-top:3px;color:var(--muted)}
.notes-list .item-heading strong {font-size:14px;line-height:1.45;font-weight:600;overflow-wrap:anywhere}
.notes-list :is(.excerpt,.item-source,.item-meta) {grid-column:2;min-width:0;margin:0}
.notes-list .excerpt {display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere;line-height:1.45;color:var(--muted)}
.notes-list .item-source {font-size:11px;color:var(--muted)}
</style>
