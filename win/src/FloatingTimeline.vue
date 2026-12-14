<script setup lang="ts">
import {computed,onBeforeUnmount,ref,watch} from 'vue'
import {CalendarDays,Check,ChevronDown,ChevronRight,Circle,Columns3,CornerDownRight,GitBranch,Link2,Rows3} from 'lucide-vue-next'
import type {WidgetSnapshot} from '@nextspace/core/widgets.mjs'
import {UNMAPPED_COLUMN} from '@nextspace/core/status-mapping.mjs'
import {floatingTimeline} from './floating-layout'
import DependencyIcon from '@nextspace/ui/components/DependencyIcon.vue'
import PriorityMarker from '@nextspace/ui/components/PriorityMarker.vue'
const props=defineProps<{view:WidgetSnapshot;today:string;minute:number;focus:boolean;comfortable:boolean;foldedParents:ReadonlySet<string>}>()
const emit=defineEmits<{select:[id:string];toggleParent:[id:string]}>()
const measured=ref<HTMLElement>(),plotWidth=ref(360),expanded=ref(false)
let observer:ResizeObserver|undefined
watch(measured,element=>{
  observer?.disconnect()
  if(!element)return
  const update=()=>{plotWidth.value=Math.max(1,element.clientWidth)}
  observer=new ResizeObserver(update);observer.observe(element);update()
},{flush:'post'})
onBeforeUnmount(()=>observer?.disconnect())
const height=computed(()=>props.comfortable?48:38)
const model=computed(()=>floatingTimeline(props.view,props.today,props.focus,plotWidth.value,height.value,props.foldedParents))
const clockPosition=computed(()=>model.value.todayIndex<0 ? undefined : (model.value.todayIndex+props.minute/1440)/model.value.days*100)
const percent=(value:number)=>value/model.value.days*100+'%'
</script>
<template>
  <section class="timeline panel" aria-label="Work timeline">
    <div class="section-bar"><span><GitBranch/>Timeline</span><strong>{{model.label}}</strong></div>
    <div class="timeline-scroll">
      <div class="timeline-grid" :style="{'--days':model.days,'--row-height':height+'px'}">
        <div class="axis">
          <strong><Rows3/>Tasks &amp; cards</strong><div ref="measured" class="axis-days"><span v-for="tick,index in model.ticks" :key="tick.offset" :class="{today:index===model.todayIndex}" :title="tick.label">{{tick.label}}</span></div>
        </div>
        <div v-if="model.events.entries.length" class="event-axis">
          <div class="event-label"><CalendarDays/>Events <small>{{model.events.entries.length}}</small><button v-if="model.events.overflow.length" :aria-expanded="expanded" aria-label="Show calendar events" @click="expanded=!expanded"><component :is="expanded?ChevronDown:ChevronRight"/></button></div>
          <div class="event-lanes" :style="{height:(model.events.lanes*25+6)+'px'}">
            <button v-for="event in model.events.entries.filter(item=>!item.overflow)" :key="event.record.id" :style="{top:(event.lane*25+3)+'px',left:event.labelLeft+'px',maxWidth:event.labelWidth+'px','--item':model.colors.get(event.record.id)}" :title="event.record.title" @click="emit('select',event.record.id)"><CalendarDays/>{{event.record.title}}</button>
          </div>
        </div>
        <div v-if="expanded && model.events.overflow.length" class="event-overflow"><button v-for="event in model.events.overflow" :key="event.record.id" @click="emit('select',event.record.id)">{{event.record.title}}</button></div>
        <div class="tracks">
          <div class="plot-overlay" aria-hidden="true">
            <span v-if="clockPosition!==undefined" class="timeline-now" :style="{left:clockPosition+'%'}"/>
            <svg v-if="model.links.length" class="arrows" width="100%" height="100%" :viewBox="'0 0 '+plotWidth+' '+model.rows.length*height" preserveAspectRatio="none">
              <defs><marker id="arrow-tip" orient="auto" markerUnits="userSpaceOnUse" markerWidth="7" markerHeight="7" refX="6" refY="3.5"><path d="M 0 0 L 7 3.5 L 0 7 z"/></marker></defs>
              <path v-for="edge in model.links" :key="JSON.stringify([edge.prerequisiteId,edge.dependentId])" class="connector" :d="edge.path" :data-from="edge.prerequisiteId" :data-to="edge.dependentId" marker-end="url(#arrow-tip)"/>
              <circle v-for="point in model.rowAnchors" :key="point.y" class="row-anchor" :cx="point.x" :cy="point.y" r="2.5"/>
            </svg>
          </div>
          <div v-for="row,index in model.rows" :key="row.id" class="track" :class="{heading:row.type==='heading',child:row.parentId,completed:row.completed}" :style="{'--item':row.color,'--depth':row.depth||0,'--status':row.statusColor}">
            <strong v-if="row.type==='heading'" class="group-label"><i/>{{row.title}}<small>{{row.sectionCount}}</small></strong>
            <template v-else>
              <div class="work-heading">
                <button v-if="model.childCounts.has(row.recordId!)" class="fold-parent" :aria-label="(foldedParents.has(row.recordId!)?'Expand':'Collapse')+' subtasks of '+row.title"
                  :title="model.childCounts.get(row.recordId!)+' subtasks'" :aria-expanded="!foldedParents.has(row.recordId!)" @click="emit('toggleParent',row.recordId!)"><component :is="foldedParents.has(row.recordId!)?ChevronRight:ChevronDown"/></button>
                <button class="work-label" :title="row.title" @click="emit('select',row.recordId!)">
                <CornerDownRight v-if="row.parentId" class="indent"/><component :is="row.kind==='card'?Columns3:row.completed?Check:Circle" class="kind"/>
                <span>
                  <span class="timeline-item-title"><strong>{{row.title}}</strong><PriorityMarker v-if="row.priorityMarker" :marker="row.priorityMarker"/></span>
                  <small>
                    <i v-if="row.statusLabel"/><span class="work-status">{{(row.statusId===UNMAPPED_COLUMN?row.nativeStatusLabel:row.statusLabel)||row.secondaryLabel}}</span>
                    <span v-for="badge in model.counts.get(row.recordId!)" :key="badge.direction" class="relation-count" role="img" :title="badge.label" :aria-label="badge.label">
                      <DependencyIcon :direction="badge.direction" :size="13"/>{{badge.count}}
                    </span>
                  </small>
                </span>
                </button>
              </div>
              <div class="rail">
                <button v-if="model.geometry[index]?.bar" class="bar" :title="row.title" :aria-label="row.title+' work range'" @click="emit('select',row.recordId!)"
                  :style="{left:percent(model.geometry[index]!.bar!.start),width:percent(model.geometry[index]!.bar!.end-model.geometry[index]!.bar!.start)}"/>
                <button v-for="(session,slot) in model.geometry[index]?.sessions" :key="slot" class="session" :title="session.title" :aria-label="session.title+' reserved time'" :style="{left:percent(session.start),width:percent(session.end-session.start)}" @click="emit('select',session.recordId||row.recordId!)"><Link2/></button>
                <button v-if="model.geometry[index]?.point" class="milestone" :title="row.title+' · '+row.dateLabel" :aria-label="row.title+' '+model.geometry[index]!.point!.kind" :style="{left:percent(model.geometry[index]!.point!.offset)}" @click="emit('select',row.recordId!)"/>
              </div>
            </template>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
<style scoped>
.timeline-item-title{display:flex;align-items:center;gap:4px;min-width:0}
</style>
