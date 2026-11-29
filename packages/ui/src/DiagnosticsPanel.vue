<script setup lang="ts">
import {onBeforeUnmount,onMounted,ref} from 'vue'
import type {DiagnosticInput,DiagnosticSummary,WorkspaceApi} from '@nextspace/contracts'
const props=defineProps<{api:WorkspaceApi; android?:boolean}>()
const summary=ref<DiagnosticSummary>(),message=ref(''),fallback=ref(''),working=ref(false)
const recent=ref<Array<DiagnosticInput&{atMs:number}>>([])
let timer:ReturnType<typeof setTimeout>|undefined,alive=false
function refresh(){clearTimeout(timer);timer=undefined;summary.value=props.api.getDiagnostics?.();recent.value=props.api.getDiagnosticHistory?.()||[];if(alive&&summary.value?.recording)timer=setTimeout(refresh,props.android?2000:500)}
function elapsed(ms:number){const seconds=Math.floor(ms/1000),hours=Math.floor(seconds/3600),minutes=Math.floor(seconds%3600/60);return [hours?`${hours}h`:'',minutes?`${minutes}m`:'',`${seconds%60}s`].filter(Boolean).join(' ')}
function start(){message.value='';fallback.value='';summary.value=props.api.startDiagnostics?.();window.dispatchEvent(new Event('nextspace:diagnostics'))}
function stop(){summary.value=props.api.stopDiagnostics?.();window.dispatchEvent(new Event('nextspace:diagnostics'))}
function clear(){fallback.value='';message.value='';summary.value=props.api.clearDiagnostics?.();window.dispatchEvent(new Event('nextspace:diagnostics'))}
async function copy(){working.value=true;message.value='';fallback.value='';try{let copied=false;if(props.api.copyDiagnostics){try{copied=(await props.api.copyDiagnostics()).copied}catch{/* Try the browser clipboard next. */}}if(!copied){if(!navigator.clipboard?.writeText)throw new Error('Clipboard unavailable');await navigator.clipboard.writeText(props.api.readDiagnostics?.()||'')}message.value='Log copied.'}catch{fallback.value=props.api.readDiagnostics?.()||'';message.value='Select and copy the log below.'}finally{working.value=false}}
async function save(){working.value=true;message.value='';try{const result=await props.api.saveDiagnostics?.();if(result?.saved)message.value='Log saved.'}catch{message.value='Could not save the log. Use Copy log instead.'}finally{working.value=false}}
onMounted(()=>{alive=true;window.addEventListener('nextspace:diagnostics',refresh);refresh()})
onBeforeUnmount(()=>{alive=false;window.removeEventListener('nextspace:diagnostics',refresh);clearTimeout(timer)})
</script>
<template>
  <section v-if="api.startDiagnostics" class="diagnostics-panel" aria-labelledby="diagnostics-title">
    <h3 id="diagnostics-title">{{android?'Troubleshooting':'Performance diagnostics'}}</h3>
    <p class="muted">Start recording, reproduce the slow action, then stop and copy or save the log. Only timings, counts and error codes are recorded; no account details or item content.</p>
    <p v-if="android" class="muted">Keep a rolling record of startup, sync, and freezes for up to 24 hours. The report stays on this device across restarts and is available to export or clear.</p>
    <p v-if="summary" class="diagnostics-summary" role="status">{{summary.recording?'Recording':'Stopped'}} · {{elapsed(summary.elapsedMs)}} · {{summary.eventCount}} entries<span v-if="summary.dropped"> · {{summary.dropped}} older entries dropped</span><span v-if="summary.stopReason==='duration'"> · recording limit reached</span><span v-if="summary.stopReason==='background'"> · app moved to background</span></p>
    <div class="diagnostics-actions">
      <button v-if="!summary?.recording" class="button primary" @click="start">Start recording</button><button v-else class="button primary" @click="stop">Stop recording</button>
      <button class="button" :disabled="working||!summary?.eventCount" @click="copy">Copy log</button>
      <button class="button" v-if="summary?.canSaveFile" :disabled="working||!summary?.eventCount" @click="save">Save log</button>
      <button class="button" :disabled="working||!summary?.eventCount" @click="clear">Clear</button>
    </div>
    <details v-if="recent.length" class="diagnostics-history"><summary>Recent failures and cancellations</summary>
      <ul><li v-for="(event,index) in recent" :key="index">{{elapsed(event.atMs)}} · {{event.source||event.kind}} · {{event.stage?.replaceAll('-',' ')||event.method||'operation'}}<template v-if="event.code||event.status"> · {{event.code||event.status}}</template></li></ul>
    </details>
    <p v-if="message" role="status">{{message}}</p>
    <textarea v-if="fallback" :value="fallback" readonly aria-label="Diagnostic log to copy" @focus="($event.target as HTMLTextAreaElement).select()"/>
  </section>
</template>
<style scoped>
.diagnostics-panel{padding:14px 0;border-top:1px solid var(--border)}.diagnostics-panel h3{margin:0 0 8px}.diagnostics-panel p{font-size:13px;line-height:1.45;margin:8px 0}.diagnostics-actions{display:flex;gap:6px;flex-wrap:wrap}.diagnostics-actions button{min-height:40px;padding:7px 12px}.diagnostics-panel textarea{width:100%;min-height:160px;font:12px monospace;user-select:text}
</style>
