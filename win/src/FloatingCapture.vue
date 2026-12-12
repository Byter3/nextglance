<script setup lang="ts">
import {onMounted,onBeforeUnmount,shallowRef,ref} from 'vue'
import {creationRequiresRemote} from '@nextspace/core/view-updates.mjs'
import CreateItemForm from '@nextspace/ui/components/CreateItemForm.vue'
import type {CreateItemKind,CreateItemRequest} from '@nextspace/ui/components/create-item.ts'
import type {CaptureOptions,CapturePort} from './floating-capture'

const props=defineProps<{port:CapturePort;generation:number;kind?:CreateItemKind}>()
const emit=defineEmits<{close:[];saved:[message:string]}>()
const retryTagId=ref(''), savedWarning=ref('')
const options=shallowRef<CaptureOptions>(),error=ref(''),busy=ref(false),dirty=ref(false)
const source={event:'calendar',task:'tasks',card:'deck',note:'notes'} as const
function ready(kind:CreateItemKind,id:string,stack:string,needsServer:boolean) {
  const values=options.value
  if(!values || !values.availableTypes.includes(kind))return false
  if(creationRequiresRemote({kind,collectionId:id,project:values.project,widget:values.widget,needsServer})&&!values.remoteTypes.includes(kind))return false
  if(kind==='note'&&!id&&values.freeFolder)return true
  return values.collections.some(c=>c.id===id&&c.source===source[kind]&&!c.readonly&&(kind!=='card'||c.stacks?.some(s=>s.id===stack)))
}
function cancel(){
  if(busy.value || dirty.value&&!window.confirm('Discard this item draft?'))return false
  dirty.value=false;emit('close');return true
}
function protect(e:BeforeUnloadEvent){if(dirty.value||busy.value){e.preventDefault();e.returnValue=''}}
async function submit(draft:CreateItemRequest){
  if(busy.value)return
  busy.value=true;error.value=''
  try{
    const result=await props.port.captureSave(props.generation,draft)
    dirty.value=false
    if(result.retryTags && result.createdRecordId){retryTagId.value=result.createdRecordId;error.value=result.warning||'The note was created. Its tags still need to be saved.';return}
    if(result.warning){savedWarning.value=result.warning;return}
    emit('saved',(result.queued?'Saved locally. Syncing to Nextcloud.':'Created in Nextcloud.'))
  }catch(reason){error.value=reason instanceof Error?reason.message:'The item could not be saved.'}
  finally{busy.value=false}
}
async function retryTags(){
  if(!retryTagId.value||busy.value)return
  busy.value=true
  try {await props.port.captureRetryTags(props.generation,retryTagId.value);emit('saved','Note tags saved.')}
  catch{error.value='The note is saved. Its tags could not be applied.'}
  finally{busy.value=false}
}
onMounted(async()=>{
  window.addEventListener('beforeunload',protect)
  try {
    options.value=await props.port.captureOptions(props.generation)
    if(!options.value.availableTypes.length)error.value='No writable destination is available in this window.'
  } catch(reason){error.value=reason instanceof Error?reason.message:'The destinations could not be opened.'}
})
onBeforeUnmount(()=>window.removeEventListener('beforeunload',protect))
defineExpose({cancel})
</script>
<template>
  <div class="floating-compose" role="dialog" aria-modal="true" aria-label="Create an item" @keydown.esc.stop="cancel">
    <div v-if="savedWarning"><p role="status">{{savedWarning}}</p><button @click="cancel">Done</button></div>
    <div v-else-if="retryTagId"><p role="status">{{error}}</p><button :disabled="busy" @click="retryTags">Retry tags</button> <button :disabled="busy" @click="cancel">Done</button></div>
    <CreateItemForm v-else-if="options?.availableTypes.length" :initial-type="kind" :collections="options.collections"
      :available-types="options.availableTypes" :destinations="options.destinations" :initial-stack-id="options.initialStackId" :initial-folder="options.freeFolder?options.initialFolder:undefined"
      :context-label="options.contextLabel" :restrict-folder="!options.freeFolder" :dependency-records="options.records"
      :dependency-relations="options.relations" :tag-records="options.records" :deck-dependencies="options.deckDependencies"
      :list-note-tags="()=>port.captureTags(generation)" :can-submit="ready" :busy="busy" :error="error"
      @link="url=>port.external(url,generation).catch(()=>error='This link could not be opened.')" @submit="submit" @dirty="dirty=$event" @cancel="cancel"/>
    <template v-else><p class="notice" :role="error?'alert':'status'">{{error||'Opening destinations…'}}</p><button @click="cancel">Cancel</button></template>
  </div>
</template>
<style scoped>
.floating-compose {flex:1;min-height:0;overflow:auto;padding:16px;background:var(--surface);color:var(--text);-webkit-app-region:no-drag}
.floating-compose :deep(header){-webkit-app-region:no-drag}
.floating-compose :deep(label){display:grid;gap:4px}
.floating-compose :deep(input:not([type=checkbox]):not([type=radio])),.floating-compose :deep(select),.floating-compose :deep(textarea){min-width:0;width:100%;padding:7px;border:1px solid var(--line);border-radius:5px;background:var(--surface);color:inherit;font:inherit}
.floating-compose :deep(button){background:var(--surface);border:1px solid var(--line);border-radius:5px;padding:4px 8px;font:inherit}
.floating-compose :deep(.primary){background:var(--accent);color:var(--surface)}
.floating-compose :deep(.form-actions){display:flex;justify-content:flex-end;gap:8px}
</style>
