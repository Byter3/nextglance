<script setup lang="ts">
import {computed,onBeforeUnmount,onMounted,ref,shallowRef} from 'vue'
import {BookOpen,CalendarDays,Check,CheckCheck,ChevronRight,Circle,ExternalLink,FileText,FolderKanban,Pin,PinOff,X} from 'lucide-vue-next'
import type {ItemData} from './item-window-types'

const port=window.itemWindow!
const data=shallowRef<ItemData>(), error=ref(''), item=computed(()=>data.value?.record)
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
function receive(value:ItemData){data.value=value;document.title=(value.record?.title||'Item unavailable')+' — NextGlance'}
let unsubscribe:(()=>void)|undefined
onMounted(async()=>{
  system.addEventListener('change',themeChanged)
  let published=false
  unsubscribe=port.subscribe(value=>{published=true;receive(value)})
  try {const value=await port.read(); if(!published)receive(value)} catch {error.value='The saved item could not be opened.'}
})
onBeforeUnmount(()=>{unsubscribe?.();system.removeEventListener('change',themeChanged)})
</script>
<template>
  <main class="float" :class="{night,glass:data?.glass}" :style="theme">
    <header>
      <template v-if="item"><component :is="kinds[item.kind][1]" :style="{color:item.color}"/><span class="identity">{{kinds[item.kind][0]}}</span></template>
      <span v-else class="identity">NextGlance</span>
      <nav aria-label="Item window">
        <button :title="data?.pinned?'Unpin window':'Pin window on top'" :aria-label="data?.pinned?'Unpin window':'Pin window on top'" :aria-pressed="data?.pinned" @click="act(()=>port.setPinned(!data?.pinned))"><component :is="data?.pinned?Pin:PinOff"/></button>
        <button v-if="item" title="Open in NextGlance" aria-label="Open in NextGlance" @click="open(item.id)"><ExternalLink/></button>
        <button title="Close item window" aria-label="Close item window" @click="act(()=>port.close())"><X/></button>
      </nav>
    </header>
    <article v-if="item">
      <p v-if="item.sourceTitle" class="source"><i/>{{item.sourceTitle}}</p>
      <h1>{{item.title}}</h1>
      <div v-if="item.status||item.tags.length" class="chips">
        <span v-if="item.status" class="status">{{item.status}}</span>
        <span v-for="tag in item.tags" :key="tag.id"><i :style="{backgroundColor:tag.color||item.color}"/>{{tag.title}}</span>
      </div>
      <dl v-if="item.start||item.end||item.due||item.location">
        <template v-if="item.start"><dt>Start</dt><dd>{{formatDate(item.start)}}</dd></template>
        <template v-if="item.end"><dt>{{item.allDay?'Ends before':'End'}}</dt><dd>{{formatDate(item.end)}}</dd></template>
        <template v-if="item.due"><dt>Due</dt><dd>{{formatDate(item.due)}}</dd></template>
        <template v-if="item.location"><dt>Location</dt><dd>{{item.location}}</dd></template>
      </dl>
      <p v-if="item.body" class="body">{{item.body}}</p>
      <section v-if="item.kind==='card' && item.subtasks.length" aria-label="Subtasks">
        <h2>Subtasks <small>{{item.subtasks.length}}</small></h2>
        <button v-for="task in item.subtasks" :key="task.id" class="task" @click="open(task.id)">
          <component :is="task.completed?Check:Circle"/><span :class="{done:task.completed}">{{task.title}}</span><ChevronRight/>
        </button>
      </section>
    </article>
    <p v-else class="notice" role="status">{{data?'This item is unavailable.':'Opening item…'}}</p>
    <p v-if="error" class="notice problem" role="alert">{{error}}</p>
  </main>
</template>
<style scoped>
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
.body{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.55;margin-top:12px;font-size:14px}
section{margin-top:16px;border-top:1px solid var(--line);padding-top:12px}
h2{font-size:14px;margin-bottom:6px}.task{width:100%;padding:7px 4px;border:0;border-bottom:1px solid var(--line);background:transparent;text-align:left}
.task:hover{background:var(--panel)}.task span{flex:1;overflow-wrap:anywhere}.task svg{color:var(--muted)}.done{text-decoration:line-through;color:var(--muted)}
</style>
