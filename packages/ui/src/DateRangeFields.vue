<script setup lang="ts">
import {computed,nextTick,ref,useId,watch} from 'vue'
import {CalendarDays,ChevronLeft,ChevronRight,Clock3,X} from 'lucide-vue-next'
import {creationDay,pickCreationDate,pickerMonth,shiftCreationDay,type CreationDateChoice} from '@nextspace/core/creation-dates.mjs'
import {dateValue} from './planner-ui'
import {useDateLabels} from './useDateLabels'
import {useIsWeekend} from './useWeekendDays'

type Bound='start'|'end'
type Panel='date'|'time'
const props=defineProps<{
  kind:'task'|'card'|'event'
  start:string
  end:string
  allDay:boolean
  disabled?:boolean
  startLabel?:string
  endLabel?:string
  endTitle?:string
}>()
const emit=defineEmits<{'update:start':[value:string];'update:end':[value:string]}>()
const fields=['start','end'] as const
const work=computed(()=>props.kind!=='event')
const names=computed(()=>({start:'Start',end:props.endTitle||(work.value?'Deadline':'End')}))
const labels=computed(()=>({start:props.startLabel||names.value.start,end:props.endLabel||names.value.end}))
const id=useId()
const panel=ref<Panel>(),bound=ref<Bound>('start'),message=ref(''),month=ref(''),today=ref('')
const picker=ref<HTMLElement>()
const isWeekend=useIsWeekend()
const selected=computed(()=>props[bound.value].slice(0,10))
const compactTime=computed(()=>props[bound.value].slice(11,16))
const clock=ref('')
const weekStart=()=>{
  const locale=new Intl.Locale(new Intl.DateTimeFormat().resolvedOptions().locale) as Intl.Locale & {
    getWeekInfo?:()=>{firstDay:number};weekInfo?:{firstDay:number}
  }
  return (locale.getWeekInfo?.().firstDay??locale.weekInfo?.firstDay??1)%7
}
const dates=computed(()=>panel.value==='date'?pickerMonth(month.value,0,weekStart()).days:[])
const days=computed(()=>dates.value.map(dateValue))
const dayLabels=useDateLabels(()=>days.value)
const monthName=computed(()=>dateValue(month.value).toLocaleDateString(undefined,{month:'long',year:'numeric'}))
const padded=(value:number)=>String(value).padStart(2,'0')
let opener:HTMLElement|undefined
function close(restore=false){
  panel.value=undefined
  message.value=''
  if(restore)opener?.focus({preventScroll:true})
}
watch(()=>[props.kind,props.allDay,props.disabled],()=>close())
function open(field:Bound,view:Panel,event:Event){
  if(props.disabled)return
  if(panel.value===view&&bound.value===field){close();return}
  if(!picker.value?.contains(event.currentTarget as Node))opener=event.currentTarget as HTMLElement
  bound.value=field
  panel.value=view
  message.value=''
  today.value=creationDay(new Date())
  month.value=selected.value||props.start.slice(0,10)||props.end.slice(0,10)||today.value
  clock.value=compactTime.value
  void nextTick(()=>{
    const active=picker.value?.querySelector<HTMLElement>('[aria-pressed=true][data-day], .time-text')
      ??picker.value?.querySelector<HTMLElement>('[aria-current=date], [data-day]')
    if(event instanceof MouseEvent && event.detail===0)active?.focus()
    else picker.value?.scrollIntoView({block:'nearest'})
  })
}
function manual(field:Bound,value:string){
  if(props.disabled)return
  if(field==='start')emit('update:start',value)
  else emit('update:end',value)
  message.value=''
}
function choose(field:Bound,choice:CreationDateChoice){
  if(props.disabled)return
  try{
    const result=pickCreationDate(props.kind,{start:props.start,end:props.end,allDay:props.allDay},field,choice,new Date())
    if(result.start!==props.start)manual('start',result.start)
    if(result.end!==props.end)manual('end',result.end)
    if(panel.value==='time' && field===bound.value)clock.value=result[field].slice(11,16)
    message.value=''
    if(!('time' in choice))close(Boolean(panel.value))
  }catch(error){message.value=error instanceof Error?error.message:'Check the date and time.'}
}
function keyboardDay(event:KeyboardEvent,day:string){
  const offset:Record<string,number>={ArrowLeft:-1,ArrowRight:1,ArrowDown:7,ArrowUp:-7}
  if(!Object.hasOwn(offset,event.key))return
  event.preventDefault()
  event.stopPropagation()
  const target=shiftCreationDay(day,offset[event.key])
  if(!dates.value.includes(target))month.value=target
  void nextTick(()=>picker.value?.querySelector<HTMLElement>('[data-day="'+target+'"]')?.focus())
}
function applyTime(){
  choose(bound.value,{time:clock.value})
  if(!message.value)close(true)
}
function chooseHour(hour:number){
  clock.value=padded(hour)+':'+(clock.value.slice(3,5)||'00')
  choose(bound.value,{time:clock.value})
}
// A touch can turn into a scroll. Delay opening and scrolling the panel until
// the tap is complete so its release cannot select a day underneath the finger.
let touchField:Bound|undefined
function touchStart(field:Bound,event:PointerEvent){
  touchField=event.pointerType==='touch'||event.pointerType==='pen'?field:undefined
  if(touchField)event.preventDefault()
}
function touchOpen(field:Bound,event:MouseEvent){
  if(touchField===field)open(field,'date',event)
  touchField=undefined
}
</script>

<template>
  <div class="date-fields" :class="{timed:!allDay}" @keydown.esc="panel&&($event.preventDefault(),$event.stopPropagation(),close(true))">
    <div class="bounds">
      <div v-for="field in fields" :key="field" class="bound">
        <label :for="id+field">{{names[field]}} <small v-if="work">optional</small></label>
        <div class="date-entry" :class="{open:panel&&bound===field}">
          <input :id="id+field" :key="field+allDay" :aria-label="labels[field]" :type="allDay?'date':'datetime-local'"
            :value="props[field]" :required="!work" :disabled="disabled" @input="manual(field,($event.target as HTMLInputElement).value)"
            @pointerdown="touchStart(field,$event)" @pointercancel="touchField=undefined" @click.prevent="touchOpen(field,$event)" />
          <button type="button" :aria-label="'Choose '+names[field].toLowerCase()+' date'" :aria-expanded="panel==='date'&&bound===field"
            :aria-controls="id" :disabled="disabled" @click="open(field,'date',$event)"><CalendarDays :size="17"/></button>
          <button v-if="!allDay" type="button" :aria-label="'Choose '+names[field].toLowerCase()+' time'" :aria-expanded="panel==='time'&&bound===field"
            :aria-controls="id" :disabled="disabled" @click="open(field,'time',$event)"><Clock3 :size="17"/></button>
        </div>
      </div>
    </div>
    <div v-if="panel!=='time'" class="choices">
      <span>{{panel?names[bound]:work?'Deadline':'Start'}}</span>
      <button v-for="(label,offset) in {0:'Today',1:'Tomorrow',7:'In a week'}" :key="offset" type="button" :disabled="disabled"
        @click="choose(panel?bound:work?'end':'start',{daysFromToday:Number(offset)})">{{label}}</button>
    </div>
    <div v-if="panel" :id="id" ref="picker" class="date-picker" role="group" :aria-label="names[bound]+' picker'">
      <div class="picker-head">
        <strong>{{names[bound]}}</strong>
        <button v-if="work&&props[bound]" type="button" :disabled="disabled" :aria-label="'Remove '+names[bound].toLowerCase()" @click="manual(bound,'');close(true)">Clear</button>
        <template v-if="!allDay">
          <button type="button" :aria-pressed="panel==='date'" :disabled="disabled" @click="panel!=='date'&&open(bound,'date',$event)">Date</button>
          <button type="button" :aria-pressed="panel==='time'" :disabled="disabled" @click="panel!=='time'&&open(bound,'time',$event)">Time</button>
        </template>
        <button type="button" aria-label="Close picker" :disabled="disabled" @click="close(true)"><X :size="17"/></button>
      </div>
      <template v-if="panel==='date'">
        <div class="month-nav">
          <button type="button" aria-label="Previous month" :disabled="disabled" @click="month=pickerMonth(month,-1,weekStart()).month"><ChevronLeft :size="17"/></button>
          <strong aria-live="polite">{{monthName}}</strong>
          <button type="button" aria-label="Next month" :disabled="disabled" @click="month=pickerMonth(month,1,weekStart()).month"><ChevronRight :size="17"/></button>
        </div>
        <div class="dates">
          <span v-for="day in days.slice(0,7)" :key="day.getDay()">{{dayLabels.get(+day)?.weekday}}</span>
          <button v-for="(day,i) in days" :key="dates[i]" type="button" :aria-label="dayLabels.get(+day)?.full"
            :class="{outside:dates[i].slice(0,7)!==month.slice(0,7),weekend:isWeekend(day)}"
            :aria-current="dates[i]===today?'date':undefined" :aria-pressed="dates[i]===selected" :data-day="dates[i]"
            :tabindex="dates[i]===(dates.includes(selected)?selected:month)?0:-1" :disabled="disabled"
            @keydown="keyboardDay($event,dates[i])" @click="choose(bound,{day:dates[i]})">{{day.getDate()}}</button>
        </div>
      </template>
      <template v-else>
        <div class="clock-editor">
          <label :for="id+'clock'">24-hour time</label>
          <input :id="id+'clock'" v-model="clock" class="time-text" type="text" inputmode="text" maxlength="5" placeholder="HH:mm"
            :disabled="disabled" @keydown.enter.prevent.stop="applyTime"/>
          <button type="button" class="apply" :disabled="disabled" @click="applyTime">Set time</button>
        </div>
        <div class="hours" role="group" aria-label="Hours">
          <button v-for="h in 24" :key="h" type="button" :disabled="disabled" :aria-pressed="padded(h-1)===clock.slice(0,2)"
            @click="chooseHour(h-1)">{{padded(h-1)}}</button>
        </div>
        <div class="minutes" role="group" aria-label="Minutes">
          <button v-for="m in ['00','15','30','45']" :key="m" type="button" :disabled="disabled||!clock.slice(0,2)" :aria-pressed="m===clock.slice(3)"
            @click="clock=clock.slice(0,2)+':'+m;applyTime()">:{{m}}</button>
        </div>
        <div v-if="!work&&bound==='end'&&start" class="choices">
          <span>Duration</span>
          <button v-for="m in [15,30,60,120]" :key="m" type="button" :disabled="disabled" @click="choose('end',{duration:m})">{{m>=60?m/60+'h':m+'m'}}</button>
        </div>
      </template>
    </div>
    <p v-if="message" role="alert" class="inline-error">{{message}}</p>
  </div>
</template>

<style scoped>
.date-fields{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;min-width:0;max-width:100%;width:100%;color:var(--text);font-size:14px}
.bounds{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,184px),1fr));gap:10px}
.timed .bounds{grid-template-columns:repeat(auto-fit,minmax(min(100%,286px),1fr))}
.bound{display:grid;min-width:0;gap:6px}
.date-fields .bound label,.date-fields .clock-editor label{display:flex;flex-direction:row;align-items:center;gap:6px;margin:0;font:inherit;font-weight:600;color:var(--heading)}
.bound small,.choices>span,.dates span{font-size:12px;color:var(--muted);font-weight:400}
.date-entry,.clock-editor{display:flex;align-items:center;min-width:0}
.date-entry{border:1px solid var(--border-strong);border-radius:10px;background:var(--surface);padding:2px}
.date-entry.open,.date-entry:focus-within{border-color:var(--primary);box-shadow:0 0 0 2px var(--primary-soft)}
.date-fields .date-entry input{display:block;flex:1;width:0;min-width:0;height:40px;line-height:normal;font:inherit;margin:0;padding:0 0 0 8px;border:none;box-shadow:none;background:transparent;color:var(--heading);font-variant-numeric:tabular-nums}
.date-entry input::-webkit-calendar-picker-indicator{display:none}
.date-fields button{display:inline-flex;align-items:center;justify-content:center;min-width:0;min-height:36px;margin:0;padding:4px 8px;border:1px solid transparent;border-radius:8px;font:inherit;font-weight:500;line-height:1.2;color:var(--text);background:transparent;touch-action:manipulation;cursor:pointer}
.date-entry button,.picker-head button:last-child,.month-nav button{flex:none;color:var(--muted);width:38px;height:40px}
.choices,.picker-head,.month-nav{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.choices>span{margin-right:2px}
.choices button,.minutes button{padding-inline:10px;border-color:var(--border);border-radius:20px;font-size:13px;background:var(--surface)}
.date-fields button:not(:disabled):hover,.date-fields button[aria-expanded=true]{background:var(--hover);color:var(--primary)}
.date-fields button:focus-visible{outline:2px solid var(--primary);outline-offset:-2px}
.date-fields button:disabled{opacity:.55;cursor:default}
.date-picker{display:grid;gap:8px;border:1px solid var(--border);border-radius:12px;padding:10px;background:var(--surface);width:min(100%,410px);box-sizing:border-box;justify-self:center;scroll-margin-block:12px}
.picker-head{padding-bottom:6px;border-bottom:1px solid var(--border)}
.picker-head strong{margin-right:auto}
.month-nav{justify-content:space-between}
.dates,.hours,.minutes{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));text-align:center;gap:2px;align-items:center;font-variant-numeric:tabular-nums}
.dates span{overflow:hidden;padding-block:4px}
.dates button{padding:0}
.dates .weekend{background:var(--canvas)}
.dates .outside{color:var(--muted)}
.dates [aria-current=date]{border-color:var(--primary);color:var(--primary)}
.date-fields button[aria-pressed=true],.date-fields .apply{background:var(--primary);color:var(--on-primary)}
.hours{grid-template-columns:repeat(6,minmax(0,1fr))}
.minutes{grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}
.clock-editor{justify-content:space-between;gap:6px;flex-wrap:wrap}
.date-fields .clock-editor input{margin:0;width:78px;min-height:38px;text-align:center;padding:4px 6px;font-size:16px}
@media(pointer:coarse){.date-fields button{min-height:42px}.date-entry button{width:42px}}
@media(max-width:520px){.choices{gap:4px}.choices button{padding-inline:8px}.date-picker{padding:6px}}
</style>
