<script setup lang="ts">
import DateRangeFields from './DateRangeFields.vue'
import PriorityFlag from './PriorityFlag.vue'
import {creationTags} from '@nextspace/core/item-actions.mjs'
import DependencyIcon from './DependencyIcon.vue'
import { computed,defineAsyncComponent,nextTick,ref,watch } from 'vue'
import { CalendarDays,Plus,X } from 'lucide-vue-next'
import type { Collection,EventParticipantInput,FileTag,RecordTag,Relation,WorkspaceRecord } from '@nextspace/contracts'
import type { CreateItemKind, CreateItemRange, CreateItemRequest } from './create-item'
import {relationPickerIntent} from '@nextspace/core/relation-picker.mjs'
import type {CreationDependency,RelationPickerIntent} from '@nextspace/core/relation-picker.mjs'
import { creationDateInputs, creationDatePayload, creationRangeFromInputs, convertCreationDateMode } from '@nextspace/core/creation-dates.mjs'
import type { CreationDateDraft } from '@nextspace/core/creation-dates.mjs'
import {newEventDetails,normalizeEventDetails} from '@nextspace/core/event-details.mjs'
import EventCalendarOptions from './EventCalendarOptions.vue'
import EventReminders from './EventReminders.vue'
import EventAttendees from './EventAttendees.vue'
import NoteTagsEditor from './NoteTagsEditor.vue'
import MarkdownEditor from './MarkdownEditor.vue'
import {markdownNoteTitle} from '@nextspace/core/markdown.mjs'
import CreationTagsField from './CreationTagsField.vue'
import {validateEventInvitees} from '@nextspace/core/event-scheduling.mjs'

const props=withDefaults(defineProps<{
  collections:Collection[]
  initialType?:CreateItemKind
  initialDependency?:CreationDependency
  initialTags?:string[]
  initialRange?:CreateItemRange
  initialFolder?:string
  quickNote?:boolean
  restrictFolder?:boolean
  listNoteTags?:()=>Promise<FileTag[]>
  initialStackId?:string
  destinations?:Partial<Record<CreateItemKind,string>>
  availableTypes?:CreateItemKind[]
  contextLabel?:string
  dependencyRecords?:WorkspaceRecord[]|(()=>WorkspaceRecord[])
  dependencyRelations?:Relation[]
  tagRecords?:WorkspaceRecord[]
  tagCollections?:Collection[]
  deckDependencies?:boolean
  canSubmit?: (type:CreateItemKind, collectionId:string, stackId:string, needsServer:boolean)=>boolean
  unavailableHint?: (type:CreateItemKind, collectionId:string)=>string
  busy?:boolean
  error?:string
}>(),{initialType:'task',availableTypes:()=>['task','card','event','note'],destinations:()=>({}),busy:false,error:''})
const emit=defineEmits<{submit:[input:CreateItemRequest];cancel:[];dirty:[value:boolean];link:[url:string]}>()
const sourceFor={task:'tasks',card:'deck',event:'calendar',note:'notes'} as const
const labels:Record<CreateItemKind,string>={task:'Task',card:'Deck card',event:'Calendar event',note:'Note'}
const destinationLabels:Record<CreateItemKind,string>={task:'Task list',card:'Deck board',event:'Calendar',note:'Folder'}
const type=ref<CreateItemKind>(props.availableTypes.includes(props.initialType)?props.initialType:props.availableTypes[0]||'task')
const title=ref(''),content=ref(''),validation=ref(''),assignToMe=ref(true)
const folderInput=ref(props.initialFolder)
const pickedFileTags=ref<RecordTag[]>([]),availableFileTags=ref<FileTag[]>([]),fileTagEditor=ref<InstanceType<typeof NoteTagsEditor>>()
const cardPriority=ref(false)
const priority=computed({
  get:()=>type.value==='task'?tags.value.task.includes('High Priority'):cardPriority.value,
  set:(marked:boolean)=>{if(type.value==='task') tags.value.task=creationTags(tags.value.task,marked);else cardPriority.value=marked}
})
const tags=ref({task:[...(props.initialTags||[])],event:[] as string[]})
const eventDetails=ref(newEventDetails()),attendees=ref<EventParticipantInput[]>([]),attendeePending=ref(false)
const eventCalendar=computed(()=>props.collections.find(c=>c.id===destinations.value.event&&c.source==='calendar'))
const destinationFor=(kind:CreateItemKind)=>props.destinations[kind]??''
const destinations=ref<Record<CreateItemKind,string>>({task:destinationFor('task'),card:destinationFor('card'),event:destinationFor('event'),note:destinationFor('note')})
const dateDrafts=ref<Record<CreateItemKind,CreationDateDraft>>({task:creationDateInputs(props.initialRange,'task'),card:creationDateInputs(props.initialRange,'card'),event:creationDateInputs(props.initialRange,'event'),note:creationDateInputs(undefined,'note')})
const rememberedTimed:Partial<Record<CreateItemKind,CreationDateDraft>>={}
const dates=computed(()=>dateDrafts.value[type.value])
const chosenDestinations=ref<Partial<Record<CreateItemKind,string>>>({})
const collectionId=computed({get:()=>destinations.value[type.value],set:value=>{chosenDestinations.value[type.value]=value;destinations.value[type.value]=value}})
const collections=computed(()=>props.collections.filter(c=>c.source===sourceFor[type.value]&&!c.readonly))
const folderName=(collection:Collection)=>typeof collection.remote?.category==='string'?collection.remote.category:collection.title==='Uncategorized (default)'?'':collection.title
const folder=computed({get:()=>folderInput.value??(collections.value.find(c=>c.id===collectionId.value)?folderName(collections.value.find(c=>c.id===collectionId.value)!):''),set:(value:string)=>{folderInput.value=value;collectionId.value=collections.value.find(c=>folderName(c)===value)?.id||''}})
watch(type,async(kind,_,cleanup)=>{let current=true;cleanup(()=>{current=false});if(kind==='note'&&props.listNoteTags)try{const result=await props.listNoteTags();if(current)availableFileTags.value=result}catch{/* New tag names can still be entered. */}},{immediate:true})
if(type.value==='note'&&props.initialFolder!==undefined&&!props.restrictFolder)folder.value=props.initialFolder
const captureTitle=computed(()=>title.value.trim()||(type.value==='note'?markdownNoteTitle(content.value):''))
const board=computed(()=>props.collections.find(c=>c.id===destinations.value.card&&c.source==='deck'))
const stackId=ref(board.value?.stacks?.some(stack=>stack.id===props.initialStackId)?props.initialStackId!:board.value?.stacks?.[0]?.id||'')
const chosenStack=ref('')
const stackChoice=computed({get:()=>stackId.value,set:value=>{chosenStack.value=value;stackId.value=value}})
watch(()=>destinations.value.card,()=>{chosenStack.value='';stackId.value=board.value?.stacks?.[0]?.id||''})
watch(board,()=>{if(!chosenStack.value&&!board.value?.stacks?.some(s=>s.id===stackId.value))stackId.value=board.value?.stacks?.[0]?.id||''})
watch(()=>props.destinations, defaults=>{
  for(const kind of props.availableTypes) {
    const destination=defaults[kind]
    if(!Object.hasOwn(chosenDestinations.value,kind)&&!destinations.value[kind]&&destination)destinations.value[kind]=destination
  }
})
const isWork=computed(()=>type.value==='task'||type.value==='card')
const RelationPicker=defineAsyncComponent(()=>import('./RelationPicker.vue'))
// The preselected item's direction follows the user when switching item type.
const initialLinks=props.initialDependency?[{...props.initialDependency}]:[]
const dependencies=ref<{task:CreationDependency[];card:CreationDependency[]}>({task:[...initialLinks],card:[...initialLinks]})
const pickerOpen=ref(false),pickerDirty=ref(false),addDependencyButton=ref<HTMLButtonElement>()
const links=computed(()=>type.value==='task'||type.value==='card'?dependencies.value[type.value]:[])
const draftRecord=computed<WorkspaceRecord>(()=>({id:'$creation-draft',title:title.value.trim()||labels[type.value],kind:type.value,source:sourceFor[type.value],collectionId:collectionId.value}))
const candidateRecords=computed(()=>typeof props.dependencyRecords==='function'?props.dependencyRecords():props.dependencyRecords||[])
const pickerRecords=computed(()=>pickerOpen.value?[draftRecord.value,...candidateRecords.value]:[])
const pickerRelations=computed(()=>pickerOpen.value?[...(props.dependencyRelations||[]),...links.value.map((link,index)=>({id:`$creation-link-${index}`,...relationPickerIntent(draftRecord.value.id,link.targetId,'dependency',link.direction)}))]:[])
const dependencyTitles=computed(()=>new Map(candidateRecords.value.map(record=>[record.id,record.title])))
async function closePicker(){pickerOpen.value=false;pickerDirty.value=false;await nextTick();addDependencyButton.value?.focus()}
function stageDependency(intent:RelationPickerIntent){
  if (!isWork.value || props.busy) return
  const incoming=intent.fromId===draftRecord.value.id
  links.value.push({targetId:incoming?intent.toId:intent.fromId,direction:incoming?'incoming':'outgoing'})
  void closePicker()
}
const hasDestination=computed(()=>type.value==='note'&&!collectionId.value||collections.value.some(c=>c.id===collectionId.value))
const destinationReady=computed(()=>!props.canSubmit||props.canSubmit(type.value,collectionId.value,stackId.value,Boolean(links.value.length||type.value==='event'&&(attendees.value.length||eventDetails.value.repeat!=='none'))))
const signature=()=>JSON.stringify({type:type.value,cardPriority:cardPriority.value,title:title.value,content:content.value,destinations:chosenDestinations.value,dates:dateDrafts.value,stack:chosenStack.value,assignToMe:assignToMe.value,eventDetails:eventDetails.value,attendees:attendees.value,attendeePending:attendeePending.value,dependencies:dependencies.value,pickerDirty:pickerDirty.value,tags:tags.value,folder:folderInput.value,fileTags:pickedFileTags.value})
const baseline=signature()
watch(signature,value=>emit('dirty',value!==baseline),{immediate:true})
let currentRange=props.initialRange
watch(type,(kind,previous)=>{
  validation.value=''
  if(previous!=='note')currentRange=creationRangeFromInputs(previous,dateDrafts.value[previous])
  if(kind!=='note')dateDrafts.value[kind]=creationDateInputs(currentRange,kind)
})
function toggleAllDay(event:Event){
  const target=(event.target as HTMLInputElement).checked,current={...dates.value}
  if(target&&!current.allDay)rememberedTimed[type.value]=current
  dateDrafts.value[type.value]=convertCreationDateMode(current,target,type.value,rememberedTimed[type.value])
}
async function submit(){
  if(props.busy||pickerOpen.value||!destinationReady.value)return
  validation.value=''
  if(type.value==='event'&&attendeePending.value){validation.value='Add or clear the pending attendee before saving.';return}
  if(content.value.length>(type.value==='event'?500000:100000)){validation.value='This description is too long.';return}
  if(type.value==='note'&&fileTagEditor.value&&!await fileTagEditor.value.flush())return
  if(!captureTitle.value){validation.value='Enter a title.';return}
  if(!hasDestination.value){validation.value=`Choose a writable ${destinationLabels[type.value].toLowerCase()}.`;return}
  if(type.value==='card'&&!board.value?.stacks?.some(s=>s.id===stackId.value)){validation.value='Choose a Deck stack.';return}
  try{
    const details=type.value==='event'?normalizeEventDetails({...eventDetails.value,title:title.value,description:content.value},{requireTitle:true}):{}
    const names=type.value==='task'||type.value==='event'?tags.value[type.value]:[]
    emit('submit',{type:type.value,title:captureTitle.value,collectionId:collectionId.value,content:content.value,...(type.value==='note'?{category:folder.value,tagIds:pickedFileTags.value.filter(t=>!t.id.startsWith('new:')).map(t=>t.id),newTags:pickedFileTags.value.filter(t=>t.id.startsWith('new:')).map(t=>t.title)}:{}),...creationDatePayload(type.value,dates.value),...(type.value==='event'?{location:details.location,reminders:details.reminders,busy:details.busy,repeat:details.repeat,attendees:validateEventInvitees(attendees.value,eventCalendar.value?.calendarScheduling)}:{}),...(type.value==='card'?{stackId:stackId.value,assignToMe:assignToMe.value,...(cardPriority.value?{highPriority:true}:{})}:{}),...(links.value.length?{dependencies:links.value.map(link=>({...link}))}:{}),...(names.length?{tags:[...names]}:{})})
  }catch(error){validation.value=error instanceof Error?error.message:'Check the selected dates.'}
}
</script>

<template>
  <div class="create-item-form">
    <RelationPicker v-if="pickerOpen" :record="draftRecord" :records="pickerRecords" :relations="pickerRelations" mode="dependency" :busy="busy" :deck-available="deckDependencies" @add="stageDependency" @cancel="closePicker" @dirty="pickerDirty=$event"/>
    <div v-show="!pickerOpen">
    <h2>{{quickNote?'Quick note':'Create an item'}}</h2>
    <p v-if="contextLabel" class="creation-context">Creating in <strong>{{contextLabel}}</strong></p>
    <p v-if="initialRange" class="selected-range-hint"><CalendarDays :size="16"/><span>{{type==='note'?'Notes have no scheduled dates. The selected range will not be saved.':'Your selected range is filled in below. Adjust it before creating.'}}</span></p>
    <form @submit.prevent="submit">
      <fieldset :disabled="busy">
        <label v-if="!quickNote">Item type<select v-model="type" aria-label="Item type"><option v-for="kind in availableTypes" :key="kind" :value="kind">{{labels[kind]}}</option></select></label>
        <label v-if="!quickNote">Title<input id="capture-title" v-model="title" :required="type!=='note'" :maxlength="type==='card'?255:500" placeholder="What needs your attention?"/></label>
        <MarkdownEditor v-if="quickNote" v-model="content" label="Note" allow-highlight autofocus :max-length="100000" placeholder="Write a note…" :disabled="busy" @link="emit('link',$event)"/>
        <template v-if="type==='note'&&!restrictFolder"><label>Folder<input v-model="folder" list="note-capture-folders" placeholder="Notes root" aria-label="Folder"/></label><datalist id="note-capture-folders"><option v-for="entry in collections" :key="entry.id" :value="folderName(entry)"/></datalist></template>
        <label v-else>{{destinationLabels[type]}}<select v-model="collectionId" :aria-label="destinationLabels[type]" :required="type!=='note'"><option value="" :disabled="type!=='note'">{{type==='note'?'Default folder':'Choose a destination'}}</option><option v-for="collection in collections" :key="collection.id" :value="collection.id">{{collection.title}}</option></select></label>
        <NoteTagsEditor v-if="type==='note'" ref="fileTagEditor" :tags="pickedFileTags" :options="availableFileTags" :save-changes="async tags=>{pickedFileTags=tags;return true}"/>
        <button v-if="type==='task'||type==='card'" class="button create-priority" type="button" :aria-pressed="priority" :disabled="busy" @click="priority=!priority"><PriorityFlag :filled="priority"/>High priority</button>
        <CreationTagsField v-if="type==='task'||type==='event'" :key="type" v-model="tags[type]" :records="tagRecords" :collections="tagCollections||props.collections" :disabled="busy"/>
        <template v-if="type==='card'">
          <label>Deck stack<select v-model="stackChoice" aria-label="Deck stack" required><option value="" disabled>Choose a stack</option><option v-for="stack in board?.stacks||[]" :key="stack.id" :value="stack.id">{{stack.title}}</option></select></label>
          <p v-if="collectionId&&!board?.stacks?.length" class="field-hint">This board has no available stacks. Create a stack in Deck and refresh sources.</p>
          <label class="check-label"><input v-model="assignToMe" type="checkbox"/>Assign to me</label>
        </template>
        <template v-if="type!=='note'">
          <DateRangeFields :key="type" v-model:start="dates.start" v-model:end="dates.end" :kind="type" :all-day="dates.allDay" :disabled="busy"/>
          <label class="check-label"><input :checked="dates.allDay" type="checkbox" @change="toggleAllDay"/>{{isWork?'Date only':'All day'}}</label>
          <p v-if="dates.allDay" class="field-hint">{{isWork?'The deadline includes the selected day. Work dates do not reserve calendar time.':'End is the first day after the event.'}}</p>
          <p v-if="type==='task'&&dates.allDay&&!dates.start&&dates.end" class="field-hint">A one-day task uses a deadline. Add a start for a longer range.</p>
        </template>
        <section v-show="type==='event'" class="creation-event-details"><label>Location<input v-model="eventDetails.location" maxlength="2000"/></label><EventCalendarOptions :range="dates" v-model:busy="eventDetails.busy" v-model:repeat="eventDetails.repeat" :disable-repeat="attendeePending||attendees.length>0" :all-day="dates.allDay"/><EventReminders v-model="eventDetails.reminders" :disabled="busy"/><EventAttendees v-model="attendees" @pending="attendeePending=$event" :disabled="busy||eventDetails.repeat!=='none'||!eventCalendar?.calendarScheduling?.canInvite" :organizer="eventCalendar?.calendarScheduling?.organizer?.name||eventCalendar?.calendarScheduling?.organizer?.uri" :reason="eventDetails.repeat!=='none'?'Add attendees to a recurring event in Nextcloud Calendar.':eventCalendar?.calendarScheduling?.canInvite?undefined:'Invitation sending is not verified for this calendar. Choose an owned calendar or open Nextcloud.'"/></section>
<MarkdownEditor v-if="!quickNote" :allow-highlight="type==='note'" :max-length="type==='event'?500000:undefined" v-model="content" :label="type==='note'?'Note':'Description'" :disabled="busy" :rows="6" @link="emit('link',$event)"/>
        <section v-if="isWork&&dependencyRecords" class="creation-dependencies" aria-label="Dependencies">
          <header><strong>Dependencies</strong><button ref="addDependencyButton" type="button" class="text-button" @click="pickerOpen=true"><Plus :size="15"/>Add</button></header>
          <ul v-if="links.length"><li v-for="(link,index) in links" :key="link.targetId+link.direction"><span>
            <label v-if="initialDependency?.targetId===link.targetId" class="peer-direction">
              <DependencyIcon :direction="link.direction" :size="15"/> New item
              <select v-model="link.direction" aria-label="New item dependency direction" :disabled="busy">
                <option value="outgoing">Needed by</option>
                <option value="incoming">Waits for</option>
              </select>
            </label>
            <small v-else><DependencyIcon :direction="link.direction" :size="14"/> {{link.direction==='incoming'?'Waits for':'Needed by'}}</small>{{dependencyTitles.get(link.targetId)||'Unavailable item'}}
          </span><button type="button" class="icon-button" :aria-label="'Remove dependency on '+(dependencyTitles.get(link.targetId)||'item')" @click="links.splice(index,1)"><X :size="16"/></button></li></ul>
        </section>
      </fieldset>
      <p v-if="!destinationReady" class="field-hint" role="status">{{unavailableHint?.(type,collectionId)||'You can prepare the draft now. Creation needs a writable Nextcloud destination.'}}</p>
      <p v-if="validation||error" role="alert" class="inline-error">{{validation||error}}</p>
      <div class="form-actions"><button type="button" class="button quiet" :disabled="busy" @click="emit('cancel')">Cancel</button><button class="button primary" :disabled="busy||!destinationReady||type==='event'&&attendeePending||!captureTitle||!hasDestination||type==='card'&&!stackId">{{busy?'Creating…':`Create ${type==='card'?'card':type}`}}</button></div>
    </form>
    </div>
  </div>
</template>

<style scoped>
.create-item-form h2{font-size:23px;line-height:1.3;margin:8px 0 18px}.selected-range-hint{display:flex;gap:8px;align-items:flex-start;padding:10px 12px;margin:0 0 18px;border-radius:8px;background:var(--primary-soft);color:var(--primary-soft-text);font-size:13px;line-height:1.5}.selected-range-hint svg{flex:none;margin-top:2px}fieldset{border:0;padding:0;margin:0;min-width:0}fieldset>label,fieldset>.form-two{margin-bottom:14px}label small{font-weight:400;color:var(--muted)}.field-hint{margin-top:6px;margin-bottom:14px}.form-actions{margin-top:16px}
.creation-context{font-size:12px;color:var(--muted);margin:-7px 0 16px;overflow-wrap:anywhere}.creation-context strong{font-weight:600;color:var(--text)}
.creation-dependencies .peer-direction{display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:13px;color:var(--muted);margin-bottom:5px}
.creation-dependencies .peer-direction select{width:auto;margin:0;padding:4px 8px;min-height:32px;font-size:13px}
.creation-dependencies{border-top:1px solid var(--border);margin-top:14px;padding-top:10px}.creation-dependencies header,.creation-dependencies li{display:flex;align-items:center;justify-content:space-between;gap:8px}.creation-dependencies ul{list-style:none;padding:0}.creation-dependencies li{border-bottom:1px solid var(--border);padding:5px 0}.creation-dependencies small{display:block;color:var(--muted)}.creation-dependencies button{min-height:40px}
.button.create-priority{display:inline-flex;align-items:center;gap:6px;justify-self:start;align-self:flex-start;border-radius:9px;min-height:38px}
.button.create-priority svg{width:16px;height:16px;flex:none}
.button.create-priority[aria-pressed=true]{color:var(--red,#e74747);border-color:currentColor;background:color-mix(in srgb,currentColor 10%,var(--surface))}
</style>
