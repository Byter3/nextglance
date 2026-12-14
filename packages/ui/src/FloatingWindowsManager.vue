<script setup lang="ts">
import {tagAccent} from '@nextspace/core/record-presentation.mjs'
import {computed, onBeforeUnmount, onMounted, ref, shallowRef, watch} from 'vue'
import {AppWindow, Check, ExternalLink, Pencil, Plus, Trash2} from 'lucide-vue-next'
import {floatingWindowPages,floatingWindowConfig,normalizeFloatingWindowDraft} from '@nextspace/core/floating-windows.mjs'
import {noteFolderPaths,validNoteFolder} from '@nextspace/core/notes-view.mjs'
import {floatingEditorChoices} from '@nextspace/core/floating-editor.mjs'
import type {FloatingWindowCatalog,FloatingWindowDefinition,FloatingWindowOptions,PlannerView,WorkspaceApi} from '@nextspace/contracts'

const props=defineProps<{api:WorkspaceApi;scopeId:string;page:PlannerView;initialId?:string}>()
const emit=defineEmits<{dirty:[value:boolean]}>()
const windows=shallowRef<FloatingWindowDefinition[]>([])
const catalog=shallowRef<FloatingWindowCatalog>()
const page=ref(props.page), scope=ref(props.scopeId), title=ref('')
const options=shallowRef<FloatingWindowOptions>({})
const editing=ref(''), pending=ref(false), error=ref('')
const tabs=['Sources','Filters','Layout','Creation'] as const
const tab=ref<typeof tabs[number]>('Sources')
const pageNames:Record<PlannerView,string>={overview:'Overview',calendar:'Calendar',timeline:'Timeline',board:'Board',list:'List',notes:'Notes'}
const kinds=['event','task','card','note'] as const
const availableKinds=computed(()=>kinds.filter(kind=>page.value==='notes'?kind==='note':kind!=='note'&&(page.value!=='board'||kind!=='event')))
type Kind=typeof kinds[number]
const kindNames={event:'Calendar events',task:'Tasks',card:'Deck cards',note:'Notes'}
const destinationNames={event:'Calendar',task:'Task list',card:'Deck board and stack',note:'Notes folder'}
function scopeName(id:string) {return catalog.value?.spaces.find(space=>space.id===id)?.title||(id==='all'?'My overview':'Unavailable Space')}
const suggestedTitle=computed(()=>scopeName(scope.value)+' · '+pageNames[page.value])
const input=computed(()=>({title:title.value.trim()||suggestedTitle.value,page:page.value,scopeId:scope.value,...(Object.keys(options.value).length?{options:options.value}:{})}))
const draft=computed(()=>normalizeFloatingWindowDraft(input.value))
const config=computed(()=>floatingWindowConfig(input.value,'settings'))
const noteTags=shallowRef<FloatingWindowCatalog['tags']>()
watch([page,tab],async([view,section],_,cleanup)=>{
  let active=true;cleanup(()=>{active=false})
  if(view!=='notes'||section!=='Filters'||!props.api.listNoteTags)return
  try{
    const tags=await props.api.listNoteTags()
    if(active)noteTags.value=tags.map(({title,color})=>({title,color:tagAccent(title,color)}))
  }catch{/* Saved selection stays available offline. */}
},{immediate:true})
const choices=computed(()=>{
  const current=catalog.value
  if(!current)return undefined
  return floatingEditorChoices(page.value==='notes'?{...current,tags:noteTags.value??current.noteTags??[]}:current,config.value)
})
const noteFolders=computed(()=>noteFolderPaths((catalog.value?.sources||[]).filter(source=>source.source==='notes' && source.scopeIds.includes(scope.value) &&
  (config.value.sourceMode!=='selected'||config.value.collectionIds.includes(source.id))).map(source=>source.noteFolder).filter(validNoteFolder)))
const signature=computed(()=>JSON.stringify([title.value,page.value,scope.value,options.value]))
const baseline=ref(signature.value)
const dirty=computed(()=>signature.value!==baseline.value)
watch(dirty,value=>emit('dirty',value),{flush:'sync'})
let alive=true
onBeforeUnmount(()=>{alive=false})
function setOption<K extends keyof FloatingWindowOptions>(key:K,value:FloatingWindowOptions[K]){
  options.value={...options.value,[key]:value}
}
function changePage(next:PlannerView){
  if(page.value==='notes'||next==='notes'){
    const {noteId,noteFolder,kinds,statusIds,assignment,dateRange,groupBy,creationDefaults,...shared}=options.value
    options.value=shared
  }
  page.value=next
}
function selectValue(event:Event){return (event.target as HTMLSelectElement).value}
function checked(event:Event){return (event.target as HTMLInputElement).checked}
function setSourceMode(selected:boolean){
  options.value={...options.value,sourceMode:selected?'selected':'all',collectionIds:selected?config.value.collectionIds:[]}
}
function toggleId(key:'collectionIds'|'tagNames'|'statusIds',id:string,event:Event){
  const values=config.value[key]
  setOption(key,checked(event)?[...values,id]:values.filter(value=>value!==id))
}
function toggleKind(kind:Kind,event:Event){
  const values=config.value.kinds
  setOption('kinds',checked(event)?[...values,kind]:values.filter(value=>value!==kind))
}
function destinationIndex(kind:Kind){
  const saved=config.value.creationDefaults[kind]
  return saved?choices.value!.destinations[kind].findIndex(({target})=>target.collectionId===saved.collectionId&&target.stackId===saved.stackId):-1
}
function changeDestination(kind:Kind,event:Event){
  const selected=choices.value?.destinations[kind][Number(selectValue(event))]
  const next={...config.value.creationDefaults}
  if(selected)next[kind]=selected.target
  else delete next[kind]
  setOption('creationDefaults',next)
}
function loadDraft(item?:FloatingWindowDefinition){
  editing.value=item?.id||''
  page.value=item?.page||props.page
  scope.value=item?.scopeId||(catalog.value?.spaces.some(space=>space.id===props.scopeId)?props.scopeId:'all')
  title.value=item?.title||''
  options.value=item?.options||{}
  tab.value='Sources'
  baseline.value=signature.value
}
function switchDraft(item?:FloatingWindowDefinition){
  if(dirty.value&&!window.confirm('Discard your changes to these window settings?'))return
  error.value=''
  loadDraft(item)
}
async function run(action:()=>Promise<void>){
  if(pending.value)return
  pending.value=true
  error.value=''
  try{await action()}
  catch(reason){if(alive)error.value=reason instanceof Error?reason.message:'Could not load or save the window settings.'}
  finally{if(alive)pending.value=false}
}
function reload(){
  void run(async()=>{
    const [saved,choices]=await Promise.all([props.api.listFloatingWindows!(),props.api.listFloatingWindowOptions!()])
    if(!alive)return
    catalog.value=choices
    windows.value=saved
    const selected=props.initialId?saved.find(item=>item.id===props.initialId):undefined
    loadDraft(selected)
    if(props.initialId&&!selected)error.value='This floating window is no longer available.'
  })
}
onMounted(reload)
function save(){
  const value=draft.value
  if(!value||!catalog.value)return
  void run(async()=>{
    const saved=editing.value?await props.api.updateFloatingWindow!(editing.value,value):await props.api.createFloatingWindow!(value)
    if(alive){windows.value=saved;loadDraft()}
  })
}
function savedAction(id:string,remove=false){
  if(remove&&editing.value===id&&dirty.value&&!window.confirm('Remove this window and its unsaved settings?'))return
  void run(async()=>{
    const saved=await (remove?props.api.removeFloatingWindow!(id):props.api.openFloatingWindow!(id))
    if(alive){windows.value=saved;if(remove&&editing.value===id)loadDraft()}
  })
}
</script>
<template>
  <h2>Floating windows</h2>
  <p v-if="error" class="field-error" role="alert">{{error}} <button v-if="!catalog" type="button" class="text-button" @click="reload">Retry</button></p>
  <p v-if="!catalog&&!error" role="status">Loading window settings…</p>
  <div v-if="catalog&&choices" class="floating-manager">
    <form class="floating-editor" @submit.prevent="save">
      <h3>{{editing?'Edit window':'New window'}}</h3>
      <label>Name<input v-model="title" maxlength="80" :placeholder="suggestedTitle"/></label>
      <div class="form-two">
        <label>Space<select v-model="scope"><option v-if="!catalog.spaces.some(space=>space.id===scope)" :value="scope">Unavailable Space</option><option v-for="space in catalog.spaces" :key="space.id" :value="space.id">{{space.title}}</option></select></label>
        <label>Page<select :value="page" @change="changePage(selectValue($event) as PlannerView)"><option v-for="view in floatingWindowPages" :key="view" :value="view">{{pageNames[view]}}</option></select></label>
      </div>
      <nav class="window-sections" aria-label="Window options"><button v-for="name in tabs" :key="name" type="button" :aria-pressed="tab===name" @click="tab=name">{{name}}</button></nav>
      <section v-if="tab==='Sources'" class="window-options" aria-label="Source settings">
        <label v-if="page==='notes'&&!options.noteId">Notes folder<select :value="JSON.stringify(options.noteFolder??null)" @change="setOption('noteFolder',JSON.parse(selectValue($event))??undefined)">
          <option value="null">All notes</option><option :value="JSON.stringify('')">Notes root</option>
          <option v-if="options.noteFolder&&!noteFolders.includes(options.noteFolder)" :value="JSON.stringify(options.noteFolder)">Unavailable folder</option>
          <option v-for="name in noteFolders" :key="name" :value="JSON.stringify(name)">{{name}}</option>
        </select></label>
        <fieldset v-if="page!=='notes'"><legend>Item types</legend><div class="inline-choices"><label v-for="kind in availableKinds" :key="kind" class="option"><input type="checkbox" :checked="config.kinds.includes(kind)" @change="toggleKind(kind,$event)"/>{{kindNames[kind]}}</label></div></fieldset>
        <fieldset><legend>Sources in this Space</legend><div class="inline-choices"><label class="option"><input type="radio" name="windowSources" :checked="config.sourceMode==='all'" @change="setSourceMode(false)"/>All sources</label><label class="option"><input type="radio" name="windowSources" :checked="config.sourceMode==='selected'" @change="setSourceMode(true)"/>Selected sources</label></div>
          <div v-if="config.sourceMode==='selected'" class="choice-list">
            <label v-for="source in choices.sources" :key="source.id" class="option"><input type="checkbox" :checked="config.collectionIds.includes(source.id)" @change="toggleId('collectionIds',source.id,$event)"/><i v-if="source.color" :style="{background:source.color}"/><span>{{source.title}} <small>{{source.detail}}</small></span></label>
            <small v-if="!config.collectionIds.length">No sources selected. The window will show no items.</small>
          </div>
        </fieldset>
      </section>
      <section v-else-if="tab==='Filters'" class="window-options" aria-label="Filter settings">
        <label>Search text<input type="search" maxlength="2000" :value="options.query??''" @input="setOption('query',selectValue($event))"/></label>
        <div v-if="page!=='notes'" class="form-two"><label>Assignment<select :value="config.assignment" @change="setOption('assignment',selectValue($event) as 'all'|'me')"><option value="all">Everyone</option><option value="me">Me</option></select></label>
          <label>Dates<select :value="config.dateRange" @change="setOption('dateRange',selectValue($event) as typeof config.dateRange)"><option value="all">All dates</option><option value="today">Today</option><option value="week">Next 7 days</option><option value="month">Next 31 days</option><option value="overdue">Overdue</option></select></label></div>
        <div v-if="page!=='notes'" class="inline-choices"><label class="option"><input type="checkbox" :checked="config.includeUnassigned" @change="setOption('includeUnassigned',checked($event))"/>Include unassigned</label><label class="option"><input type="checkbox" :checked="config.showCompleted" @change="setOption('showCompleted',checked($event))"/>Show completed work</label></div>
        <details v-if="page!=='notes'"><summary>Unified statuses <small>{{config.statusIds.length||'All'}}</small></summary><div class="choice-list"><label v-for="status in choices.statuses" :key="status.id" class="option"><input type="checkbox" :checked="config.statusIds.includes(status.id)" @change="toggleId('statusIds',status.id,$event)"/><i v-if="status.color" :style="{background:status.color}"/>{{status.title}}</label><small v-if="!choices.statuses.length">No statuses available.</small></div></details>
        <details><summary>Tags <small>{{config.tagNames.length||'All'}}</small></summary><div class="choice-list"><label v-for="tag in choices.tags" :key="tag.id" class="option"><input type="checkbox" :checked="config.tagNames.includes(tag.id)" @change="toggleId('tagNames',tag.id,$event)"/><i v-if="tag.color" :style="{background:tag.color}"/>{{tag.title}}</label><small v-if="!choices.tags.length">No tags available.</small></div></details>
        <div v-if="choices.savedGroups.length" class="inline-choices">Saved group filter · {{choices.savedGroups.join(', ')}} <button class="text-button" type="button" @click="setOption('projectIds',[])">Clear group filter</button></div>
      </section>
      <section v-else-if="tab==='Layout'" class="window-options" aria-label="Display settings">
        <label v-if="page!=='notes'" class="option"><input type="checkbox" :checked="config.showPriorityQuadrant" @change="setOption('showPriorityQuadrant',checked($event))"/>Show priority quadrant</label>
        <label v-if="page==='calendar'||page==='overview'">Calendar layout<select :value="page==='overview'&&config.calendarLayout!=='day'?'week':config.calendarLayout" @change="setOption('calendarLayout',selectValue($event) as typeof config.calendarLayout)"><option v-if="page==='calendar'" value="agenda">Agenda</option><option value="day">Today</option><option value="week">Week</option><option v-if="page==='calendar'" value="month">Month</option></select></label>
        <div v-if="page!=='notes'" class="form-two"><label>Group by<select :value="config.groupBy" @change="setOption('groupBy',selectValue($event) as typeof config.groupBy)"><option value="planner">App hierarchy</option><option value="date">Date</option><option value="source">Source</option><option value="status">Status</option><option value="none">None</option><option v-if="config.groupBy==='project'" value="project">Saved grouping</option></select></label>
          <label>Sort<select :value="config.sort" @change="setOption('sort',selectValue($event) as typeof config.sort)"><option value="date">Date</option><option value="title">Title</option></select></label></div>
        <label v-if="page==='board'&&config.groupBy==='status'">Board statuses<select :value="config.boardMode" @change="setOption('boardMode',selectValue($event) as typeof config.boardMode)"><option value="auto">Follow the main Board</option><option value="native">Deck stacks and task statuses</option><option value="unified">Unified statuses</option></select></label>
        <label v-if="page==='board'" class="option"><input type="checkbox" :checked="config.groupLinkedTasks" @change="setOption('groupLinkedTasks',checked($event))"/>Group linked tasks with Deck cards</label>
        <label v-if="page==='timeline'" class="option"><input type="checkbox" :checked="config.hideUnscheduled" @change="setOption('hideUnscheduled',checked($event))"/>Hide unscheduled work</label>
        <div class="form-two"><label>Theme<select :value="config.theme" @change="setOption('theme',selectValue($event) as typeof config.theme)"><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
          <label>Density<select :value="config.density" @change="setOption('density',selectValue($event) as typeof config.density)"><option value="compact">Compact</option><option value="comfortable">Comfortable</option></select></label></div>
        <label>Background transparency <output>{{config.transparency}}%</output><input type="range" min="0" max="50" aria-label="Background transparency" :value="config.transparency" @input="setOption('transparency',Number(selectValue($event)))"/></label>
      </section>
      <section v-else class="window-options" aria-label="Creation destinations">
        <label v-for="kind in availableKinds" :key="kind">{{destinationNames[kind]}}<select :value="destinationIndex(kind)" @change="changeDestination(kind,$event)"><option :value="-1">Choose when creating</option><option v-for="(row,index) in choices.destinations[kind]" :key="index" :value="index">{{row.title}}</option></select></label>
      </section>
      <div class="form-actions"><button v-if="editing" class="button" type="button" :disabled="pending" @click="switchDraft()">Cancel</button><button type="submit" class="button primary" :disabled="pending||!draft"><Check v-if="editing" :size="16"/><Plus v-else :size="16"/>{{editing?'Save changes':'Create window'}}</button></div>
    </form>
    <section v-if="windows.length" aria-label="Saved floating windows" class="floating-saved">
      <h3>Saved windows</h3>
      <article v-for="item in windows" :key="item.id" class="floating-definition" :class="{selected:editing===item.id}">
        <div><AppWindow :size="17" aria-hidden="true"/><span><strong>{{item.title}}</strong><small>{{scopeName(item.scopeId)}} · {{pageNames[item.page]}}</small></span></div>
        <div class="saved-actions"><button type="button" class="text-button" :disabled="pending" :aria-label="'Open '+item.title" @click="savedAction(item.id)"><ExternalLink :size="14"/>Open</button><button type="button" class="text-button" :disabled="pending" :aria-label="'Edit '+item.title" @click="switchDraft(item)"><Pencil :size="14"/>Edit</button><button class="icon-button" type="button" :disabled="pending" :aria-label="'Remove '+item.title" title="Remove saved window" @click="savedAction(item.id,true)"><Trash2 :size="15"/></button></div>
      </article>
    </section>
  </div>
</template>
<style scoped>
:global(.modal.floating-manager-modal){width:min(870px,95vw)}
.floating-manager{display:grid;grid-template-columns:minmax(0,1fr);gap:22px}
.floating-manager:has(.floating-saved){grid-template-columns:minmax(0,1fr) minmax(185px,.52fr)}
.floating-manager h3{margin:0 0 12px;color:var(--heading);font-size:15px}
.floating-editor,.window-options{display:grid;align-content:start;gap:12px;min-width:0}
.floating-editor>.form-actions{margin-top:0}
.window-sections{display:flex;flex-wrap:wrap;gap:3px;border-bottom:1px solid var(--border)}
.window-sections button{padding:7px 8px;border:0;border-bottom:2px solid transparent;background:transparent;color:var(--muted);font:inherit;cursor:pointer}
.window-sections button[aria-pressed=true]{color:var(--primary);border-bottom-color:currentColor;font-weight:600}
.window-options fieldset{margin:0;padding:0;border:0}
.window-options legend,.window-options summary{font-weight:600;color:var(--heading);padding:0 0 6px}
.window-options summary{cursor:pointer}
.window-options summary small,.window-options output{color:var(--muted);margin-left:4px;font-weight:400}
.inline-choices{display:flex;flex-wrap:wrap;gap:6px 16px}
.window-options label.option{display:inline-flex;flex-direction:row;align-items:center;justify-content:flex-start;gap:7px;margin:0;min-height:28px;font-weight:400}
.window-options input[type=checkbox],.window-options input[type=radio]{appearance:auto;width:16px;height:16px;padding:0;margin:0;accent-color:var(--primary);flex-shrink:0}
.window-options input[type=range]{width:100%;padding:0;accent-color:var(--primary)}
.window-options i{width:8px;height:8px;border-radius:50%;flex:none}
.window-options small,.floating-definition small{color:var(--muted)}
.choice-list{display:grid;gap:3px;max-height:180px;overflow:auto;padding:8px 10px;background:var(--canvas);border:1px solid var(--border);border-radius:8px}
.choice-list .option{overflow-wrap:anywhere}
.floating-saved{border-inline-start:1px solid var(--border);padding-inline-start:18px;min-width:0}
.floating-definition{padding-block:10px;border-bottom:1px solid var(--border);min-width:0}
.floating-definition>div{display:flex;align-items:center;gap:8px}
.floating-definition span{min-width:0;overflow-wrap:anywhere}
.floating-definition small{display:block}
.floating-definition.selected>div:first-child{color:var(--primary)}
.floating-definition .saved-actions{justify-content:flex-end;gap:10px;margin-top:3px}
@media(max-width:740px){.floating-manager:has(.floating-saved){grid-template-columns:minmax(0,1fr)}.floating-saved{border-inline-start:0;border-top:1px solid var(--border);padding:14px 0 0}}
</style>
