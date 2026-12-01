<script setup lang="ts">
import {computed,onBeforeUnmount,onMounted,ref,shallowRef,watch} from 'vue'
import {CalendarDays,Check,ChevronDown,ChevronRight,Circle,Columns3,CornerDownRight,ExternalLink,LayoutGrid,List,Maximize2,Minimize2,Pin,PinOff,Plus,Settings2,X} from 'lucide-vue-next'
import type {WidgetRow} from '@nextspace/core/widgets.mjs'
import type {FloatingPayload} from './floating-types'
import {floatingSections,zonedClock} from './floating-layout'
import FloatingTimeline from './FloatingTimeline.vue'
import FloatingCalendar from './FloatingCalendar.vue'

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
const sections=computed(()=>floatingSections(view.value?.rows||[],foldedGroups.value))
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
const focus=ref(false),listInstead=ref(false),chooseKind=ref(false)
const kinds=computed(()=>config.value?.kinds||[])
const names={task:'Task',card:'Deck card',event:'Calendar event'}
function glyph(row:WidgetRow){return row.kind==='event'?CalendarDays:row.kind==='card'?Columns3:row.completed?Check:Circle}
let unsubscribe:(()=>void)|undefined,timer:ReturnType<typeof setTimeout>|undefined
function tick(){now.value=new Date();timer=setTimeout(tick,60000-now.value.getTime()%60000)}
function receive(value:FloatingPayload){
  if(data.value?.windowId!==value.windowId || data.value?.config.generation!==value.config.generation)pendingGroups.value.clear()
  const saved=new Set(value.config.collapsedListGroups)
  for(const [id,folded] of pendingGroups.value)if(saved.has(id)===folded)pendingGroups.value.delete(id)
  data.value=value
  document.title=value.view.title+' — NextGlance'
}
function appearanceChanged(){darkSystem.value=system.matches}
async function act(job:()=>Promise<void>){try{await job();error.value=''}catch(reason){error.value=reason instanceof Error?reason.message:'This action could not finish.'}}
function select(id?:string){void act(()=>port.openInPlanner(id))}
function create(kind:'event'|'task'|'card'){chooseKind.value=false;void act(()=>port.create(kind))}
function newItem(){if(kinds.value.length===1)create(kinds.value[0]!);else chooseKind.value=!chooseKind.value}
watch([()=>config.value?.page,()=>config.value?.scopeId,()=>config.value?.calendarLayout],()=>{focus.value=false;listInstead.value=false;chooseKind.value=false})
onMounted(async()=>{
  system.addEventListener('change',appearanceChanged)
  tick()
  let published=false
  unsubscribe=port.subscribe(value=>{published=true;receive(value)})
  try{const value=await port.read();if(!published)receive(value)}catch{error.value='The saved window could not open.'}
})
onBeforeUnmount(()=>{unsubscribe?.();clearTimeout(timer);system.removeEventListener('change',appearanceChanged)})
</script>
<template>
  <main class="float" :class="{night,glass:data?.glass&&config?.transparency,compact}" :style="theme" @keydown.esc="chooseKind=false">
    <header>
      <img :src="icon" alt="" width="25" height="25">
      <div class="identity"><h1>{{view?.title||'NextGlance'}}</h1><p v-if="view?.contextLabel">{{view.contextLabel}}</p></div>
      <nav aria-label="Window controls">
        <button aria-label="Configure window" title="Configure window" @click="act(()=>port.configure())"><Settings2/></button>
        <button :aria-label="data?.pinned?'Unpin window':'Pin window on top'" :title="data?.pinned?'Unpin window':'Pin window on top'" :aria-pressed="data?.pinned" @click="act(()=>port.setPinned(!data?.pinned))"><Pin v-if="data?.pinned"/><PinOff v-else/></button>
        <button title="Open in NextGlance" aria-label="Open in NextGlance" @click="select()"><ExternalLink/></button>
        <button title="Close window" aria-label="Close window" @click="act(()=>port.close())"><X/></button>
      </nav>
    </header>
    <div v-if="view && view.state!=='unavailable'" class="tools">
      <div class="new-action" v-if="kinds.length">
        <button class="tool-button" :aria-expanded="kinds.length>1?chooseKind:undefined" @click="newItem"><Plus/>New item</button>
        <div v-if="chooseKind" class="kind-menu">
          <button v-for="kind in kinds" :key="kind" @click="create(kind)">{{names[kind]}}</button>
        </div>
      </div>
      <div class="display-actions">
        <button v-if="chart" class="tool-button" :aria-pressed="listInstead" @click="listInstead=!listInstead"><component :is="listInstead?LayoutGrid:List"/>{{listInstead?'Show chart':'Show rows'}}</button>
        <button v-if="canFocus && !listInstead" class="tool-button" :aria-pressed="focus" @click="focus=!focus"><component :is="focus?Minimize2:Maximize2"/>{{focus?'Zoom out':'Zoom in'}}</button>
      </div>
    </div>
    <p v-if="error" class="notice problem" role="alert">{{error}}</p>
    <div v-if="view" class="content" @click="chooseKind=false">
      <p v-if="view.message" class="notice">{{view.message}}</p>
      <template v-if="view.state!=='unavailable' && !listInstead">
        <FloatingTimeline v-if="view.timelineAxis" :view="view" :today="clock.date" :minute="clock.minute" :focus="focus" :comfortable="!compact" :folded-parents="foldedParents" @toggle-parent="toggleParent" @select="select"/>
        <FloatingCalendar v-if="view.calendarGrid||view.month" :view="view" :today="clock.date" :minute="clock.minute" :focus="focus" @select="select" @date="day=>act(()=>port.openDate(day))"/>
      </template>
      <div v-if="view.state==='ready' && (!chart||listInstead)" :class="isBoard?'board':'list'">
        <section v-for="section,index in sections" :key="section.heading?.id||index" class="panel" :style="{'--group':section.heading?.color}">
          <h2 v-if="section.heading && view.page==='list'" class="list-group-heading"><button :aria-expanded="!foldedGroups.has(section.heading.id)"
            @click="act(()=>toggleGroup(section.heading!.id))"><component :is="foldedGroups.has(section.heading.id)?ChevronRight:ChevronDown"/><i v-if="section.heading.color"/>{{section.heading.title}}<small>{{section.heading.sectionCount}}</small></button></h2>
          <h2 v-else-if="section.heading"><i v-if="section.heading.color"/>{{section.heading.title}}<small>{{section.heading.sectionCount}}</small></h2>
          <button v-for="row in section.items" :key="row.id" class="item" :class="{child:row.parentId,completed:row.completed}" :style="{'--item':row.color,'--status':row.statusColor}" :title="row.title" @click="select(row.recordId)">
            <span class="item-heading"><CornerDownRight v-if="row.parentId" class="indent"/><component :is="glyph(row)"/><strong>{{row.title}}</strong></span>
            <span v-if="row.secondaryLabel" class="item-source">{{row.secondaryLabel}}</span>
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
