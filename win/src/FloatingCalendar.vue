<script setup lang="ts">
import {computed,ref} from 'vue'
import {CalendarDays,CalendarRange,Clock3,Columns3,ListChecks,Link2} from 'lucide-vue-next'
import type {WidgetSnapshot} from '@nextspace/core/widgets.mjs'
import {calendarViewport} from './floating-layout'
import PriorityMarker from '@nextspace/ui/components/PriorityMarker.vue'
const props=defineProps<{view:WidgetSnapshot;today:string;minute:number;focus:boolean}>()
const emit=defineEmits<{select:[id:string];date:[date:string]}>()
const focusHour=computed(()=>props.focus && props.view.calendarGrid?.days.length===1 ? Math.floor(props.minute/60) : 0)
const grid=computed(()=>props.view.calendarGrid && calendarViewport(props.view.calendarGrid,props.today,focusHour.value*60,props.focus))
const bookings=computed(()=>{
  const days=grid.value?.days.map(():NonNullable<typeof grid.value>['timed']=>[])??[]
  for(const block of grid.value?.timed??[])days[block.dayIndex]?.push(block)
  return days
})
const month=computed(()=>props.view.month)
const chosen=ref('')
const cell=computed(()=>month.value?.cells.find(cell=>cell.date===(chosen.value||props.today)) || month.value?.cells.find(cell=>cell.inMonth))
const itinerary=computed(()=>(cell.value?.itinerary||[]).flatMap(index=>month.value?.itineraryRows?.[index]||[]))
const dayLabels=new Intl.DateTimeFormat(undefined,{timeZone:'UTC',weekday:'short',month:'short',day:'numeric'})
const dateLabel=(date:string)=>dayLabels.format(new Date(date+'T12:00:00Z'))
const icon=(kind:string)=>kind==='task'?ListChecks:kind==='card'?Columns3:CalendarDays
const timeLabels=new Intl.DateTimeFormat(undefined,{timeZone:'UTC',hour:'2-digit',minute:'2-digit'})
const time=(minute:number)=>timeLabels.format(Date.UTC(2020,0,1,0,minute))
</script>
<template>
  <section v-if="grid" class="calendar panel" aria-label="Calendar">
    <div class="section-bar"><span><CalendarDays/>Calendar</span><strong>{{grid.label}}</strong></div>
    <div class="week-scroll">
      <div class="week" :style="{'--days':grid.days.length}">
        <div class="dates"><span aria-hidden="true"/><button v-for="day in grid.days" :key="day.date" :class="{today:day.date===today}" :title="'Open '+day.label" @click="emit('date',day.date)">{{day.label}}</button></div>
        <div v-if="grid.allDay.length" class="all-day-band">
          <span class="time-label">All day</span>
          <div class="all-day"><button v-for="item in grid.allDay" :key="item.id" class="cal-mark" :data-kind="item.kind"
            :style="{gridColumn:(item.startDay+1)+' / '+(item.endDay+1),gridRow:item.lane+1,'--item':item.color}"
            :title="item.title" @click="emit('select',item.recordId)"><component :is="icon(item.kind)"/>{{item.title}} <PriorityMarker v-if="item.priorityMarker" :marker="item.priorityMarker"/></button></div>
        </div>
        <div class="hours" :style="{'--hours':grid.hourEnd-grid.hourStart}">
          <div class="clock" aria-hidden="true"><span v-for="tick in grid.ticks.slice(0,-1)" :key="tick.minute">{{tick.label}}</span></div>
          <div v-for="day,index in grid.days" :key="day.date" :class="['day',{today:day.date===today}]">
            <button v-for="block in bookings[index]" :key="block.id" class="booking cal-mark" :class="{point:block.point,planned:block.planned}" :data-kind="block.kind" :title="block.title+' · '+time(block.startMinute)"
              @click="emit('select',block.recordId)" :style="{top:((block.startMinute/60-grid.hourStart)/(grid.hourEnd-grid.hourStart)*100)+'%',height:((block.endMinute-block.startMinute)/60/(grid.hourEnd-grid.hourStart)*100)+'%',left:block.lane/block.laneCount*100+'%',width:100/block.laneCount+'%','--item':block.color}">
              <span><component :is="block.planned?Link2:icon(block.kind)"/>{{block.title}} <PriorityMarker v-if="block.priorityMarker" :marker="block.priorityMarker"/></span><small v-if="!block.point&&block.endMinute-block.startMinute>=45">{{time(block.startMinute)}}</small>
            </button>
            <div v-if="day.date===today && minute>=grid.hourStart*60 && minute<grid.hourEnd*60" class="now-time" :aria-label="'Current time '+time(minute)" :style="{top:(minute/60-grid.hourStart)/(grid.hourEnd-grid.hourStart)*100+'%'}"/>
          </div>
        </div>
      </div>
    </div>
  </section>
  <section v-else-if="month" class="calendar panel" aria-label="Calendar month">
    <div class="section-bar"><span><CalendarRange/>Calendar</span><strong>{{month.label}}</strong></div>
    <div class="month-grid">
      <span v-for="label in month.weekdays" :key="label" class="weekday">{{label}}</span>
      <button v-for="day in month.cells" :key="day.date" :aria-label="dateLabel(day.date)+' · '+day.count+' items'"
        :aria-pressed="day.date===cell?.date" :class="{outside:!day.inMonth,today:day.date===today}" @click="chosen=day.date">
        <span>{{day.day}}</span><small v-if="day.count">{{day.count}}</small>
      </button>
    </div>
    <div v-if="cell" class="itinerary">
      <div class="section-bar"><span><Clock3/>{{dateLabel(cell.date)}}</span><button class="inline" @click="emit('date',cell.date)">Open day</button></div>
      <p v-if="!cell.count" class="notice">No scheduled items.</p>
      <button v-for="row in itinerary" :key="row.id" class="itinerary-row" :style="{'--item':row.color}" @click="emit('select',row.recordId!)"><component :is="icon(row.kind||'event')"/><strong>{{row.title}}</strong><PriorityMarker v-if="row.priorityMarker" :marker="row.priorityMarker"/><small>{{row.leadingLabel||row.trailingLabel}}</small></button>
      <button v-if="cell.count>itinerary.length" class="more" @click="emit('date',cell.date)">View {{cell.count}} items</button>
    </div>
  </section>
</template>
