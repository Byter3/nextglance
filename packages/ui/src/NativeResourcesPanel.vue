<script setup lang="ts">
import {computed,onBeforeUnmount,ref,watch} from 'vue'
import {ExternalLink,File,FolderOpen,LoaderCircle,Paperclip,Plus,RefreshCw,X} from 'lucide-vue-next'
import type {DeckAttachment,WorkspaceApi,WorkspaceRecord} from '@nextspace/contracts'
const props=withDefaults(defineProps<{record:WorkspaceRecord;records:WorkspaceRecord[];api:WorkspaceApi;canWrite:boolean;connected:boolean;canAttach?:boolean;canReadAttachments?:boolean;linkedNoteCount?:number;removing?:boolean;confirmedAttachments?:DeckAttachment[]}>(),{canReadAttachments:true})
const emit=defineEmits<{changed:[];attach:[];remove:[id:string,knownAttachments:DeckAttachment[]];external:[url:string]}>()
const attachments=ref<DeckAttachment[]>([]),related=ref<{providerId:string;itemId:string;title:string;subtitle?:string;url:string}[]>([])
const loading=ref(false),relatedLoading=ref(false),error=ref(''),relatedError=ref(''),relatedAvailable=ref(false)
let attachmentGeneration=0,relatedGeneration=0,attachmentsLoaded=false
const noteFileIds=computed(()=>new Set(props.records.filter(record=>record.kind==='note'&&record.fileId).map(record=>record.fileId)))
const noteFor=(file:DeckAttachment)=>Boolean(file.fileId&&noteFileIds.value.has(file.fileId))
const files=computed(()=>attachments.value.filter(file=>!noteFor(file)))
const noteCount=computed(()=>props.linkedNoteCount??attachments.value.filter(noteFor).length)
async function reloadAttachments(){
  const token=++attachmentGeneration;error.value=''
  const read=props.api.readDeckAttachments
  if(!props.connected||props.removing||props.record.kind!=='card'||!props.canReadAttachments||!read){loading.value=false;return}
  loading.value=true
  try{
    const result=await read.call(props.api,{id:props.record.id})
    if(token!==attachmentGeneration)return
    attachments.value=result.attachments;attachmentsLoaded=true
    const loaded=new Set(attachments.value.map(file=>file.fileId).filter(Boolean)),known=new Set(props.record.attachmentFileIds||[])
    if(loaded.size!==known.size||[...loaded].some(id=>!known.has(id!)))emit('changed')
  }catch(reason){if(token===attachmentGeneration)error.value=reason instanceof Error?reason.message:'Could not load attachments.'}
  finally{if(token===attachmentGeneration)loading.value=false}
}
async function reloadRelated(){
  const token=++relatedGeneration;relatedError.value=''
  const read=props.api.readRelatedResources
  if(!props.connected||!read){relatedLoading.value=false;return}
  relatedLoading.value=true
  try{
    const result=await read.call(props.api,{id:props.record.id})
    if(token===relatedGeneration){related.value=result.resources;relatedAvailable.value=result.available}
  }catch(reason){if(token===relatedGeneration)relatedError.value=reason instanceof Error?reason.message:'Could not load related resources.'}
  finally{if(token===relatedGeneration)relatedLoading.value=false}
}
async function reload(){await Promise.all([reloadAttachments(),reloadRelated()])}
watch([()=>props.record.id,()=>props.connected,()=>props.canReadAttachments],()=>{attachments.value=[];attachmentsLoaded=false;void reloadAttachments()},{immediate:true})
watch([()=>props.record.id,()=>props.connected],()=>{related.value=[];relatedAvailable.value=false;void reloadRelated()},{immediate:true})
watch(()=>props.removing,removing=>{
  if(removing){attachmentGeneration++;loading.value=false;error.value=''}
  else if(!attachmentsLoaded&&!props.confirmedAttachments)void reloadAttachments()
})
watch(()=>props.confirmedAttachments,result=>{
  if(result&&props.connected&&props.canReadAttachments){attachmentGeneration++;attachments.value=result;attachmentsLoaded=true;loading.value=false;error.value=''}
})
if(props.removing&&props.confirmedAttachments&&props.connected&&props.canReadAttachments){attachments.value=props.confirmedAttachments;attachmentsLoaded=true}
onBeforeUnmount(()=>{attachmentGeneration++;relatedGeneration++})
defineExpose({reload})
</script>

<template>
  <section v-if="record.kind==='card'" class="inspector-section native-attachments linked-notes-section" aria-label="Attachments">
    <header><h3><Paperclip :size="15"/>Attachments <span v-if="files.length+noteCount">{{files.length+noteCount}}</span></h3><LoaderCircle v-if="loading||removing" :size="15" class="spinning"/><button class="text-button" aria-label="Attach" :disabled="!(canAttach??canWrite)||removing" @click="emit('attach')"><Plus :size="15"/>Attach</button></header>
    <p v-if="removing" class="field-hint" role="status">Removing attachment…</p>
    <slot name="notes"/>
    <div v-for="file in files" :key="file.id" class="native-file-row"><button :disabled="!file.url" @click="file.url&&emit('external',file.url)"><File :size="17"/><span><strong>{{file.name}}</strong><small>{{file.path||'Deck attachment'}}</small></span><ExternalLink :size="13"/></button><button class="icon-button" :disabled="!canWrite||removing||!api.removeDeckAttachment" :aria-label="'Remove attachment '+file.name" title="Remove attachment; keep the original file" @click="emit('remove',file.id,attachments)"><X :size="14"/></button></div>
    <p v-if="!files.length&&!loading&&!removing&&!noteCount&&!error" class="field-hint">Keep notes, briefs and files with this work.</p>
    <p v-if="error" class="inline-error" role="alert">{{error}} <button class="text-button" :disabled="loading||removing||!connected" @click="reloadAttachments"><RefreshCw :size="13"/>Retry</button></p>
  </section>
  <section v-if="api.readRelatedResources" class="inspector-section related-resources" aria-label="Nextcloud related resources">
    <header><h3>Related resources</h3><LoaderCircle v-if="relatedLoading" :size="14" class="spinning"/></header>
    <p class="field-hint">Nextcloud suggestions based on shared access. These are not dependencies.</p>
    <button v-for="item in related" :key="item.providerId+':'+item.itemId" class="related-resource" @click="emit('external',item.url)"><FolderOpen :size="17"/><span><strong>{{item.title}}</strong><small v-if="item.subtitle">{{item.subtitle}}</small></span><ExternalLink :size="13"/></button>
    <p v-if="relatedError" class="inline-error">{{relatedError}} <button class="text-button" @click="reloadRelated">Retry</button></p>
    <p v-else-if="!related.length&&!relatedLoading" class="field-hint">{{!connected?'Connect to Nextcloud to load suggestions.':relatedAvailable?'No related resources suggested by Nextcloud.':'Related resources are not available for this item or server.'}}</p>
  </section>
</template>

<style scoped>
.native-attachments h3{display:flex;align-items:center;gap:7px}.native-file-actions{display:flex;gap:8px;flex-wrap:wrap}.native-file-actions .button{font-size:12px;min-height:34px}.native-file-row{display:flex;gap:6px;align-items:center;border:1px solid var(--border);border-radius:8px;margin:8px 0;padding:5px}.native-file-row>button:first-child,.related-resource{display:flex;align-items:center;gap:10px;border:0;background:none;color:var(--text);padding:8px;text-align:left;min-width:0;flex:1}.native-file-row span,.related-resource span{min-width:0;flex:1}.native-file-row strong,.related-resource strong{display:block;overflow-wrap:anywhere;font-size:13px}.native-file-row small,.related-resource small{display:block;color:var(--muted);font-size:11px;overflow-wrap:anywhere}.related-resource{width:100%;border-radius:8px}.related-resource:hover,.native-file-row>button:first-child:hover{background:var(--hover)}
</style>
