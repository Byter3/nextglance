<script setup lang="ts">
import {computed,onBeforeUnmount,ref,watch} from 'vue'
import {CalendarDays,ChevronLeft,ChevronRight,Circle,FolderKanban} from 'lucide-vue-next'
import DependencyIcon from './DependencyIcon.vue'
import type {PlanSession,Relation,WorkspaceRecord} from '@nextspace/contracts'
import {priorityGroups,priorityBookings,priorityRelationships,unresolvedPriorityBookings} from '@nextspace/core/priorities.mjs'
import OverviewAgenda from './OverviewAgenda.vue'
import {shortDate,clockTime} from './planner-ui'

const props=defineProps<{
  records:WorkspaceRecord[];available:WorkspaceRecord[];relations:Relation[];plans:PlanSession[];days:Date[];now:Date
  selectedId?:string|null;hours:number;canSchedule:boolean;colorFor:(record:WorkspaceRecord)=>string
}>()
const emit=defineEmits<{open:[record:WorkspaceRecord];follow:[parent:WorkspaceRecord,peer:WorkspaceRecord];calendar:[record:WorkspaceRecord];schedule:[record:WorkspaceRecord];resolveBookings:[ids:string[]]}>()
const groups=computed(()=>priorityGroups(props.records,props.now,props.hours))
const links=computed(()=>priorityRelationships(props.available,props.relations))
const bookings=computed(()=>priorityBookings(props.available,props.relations,props.now))
const unresolved=computed(()=>unresolvedPriorityBookings(props.available,props.relations))
const pages=ref<Record<string,number>>({})
const pageSize=12
function page(id:string,count:number){return Math.min(pages.value[id]||0,Math.max(0,Math.ceil(count/pageSize)-1))}
const displayed=computed(()=>groups.value.map(group=>{
  const offset=page(group.id,group.records.length)*pageSize
  return {...group,shown:group.records.slice(offset,offset+pageSize)}
}))
const neededBookings=computed(()=>JSON.stringify(displayed.value.flatMap(group=>group.shown.filter(record=>unresolved.value.has(record.id)).map(record=>record.id))))
watch(neededBookings,key=>emit('resolveBookings',JSON.parse(key)),{immediate:true})
onBeforeUnmount(()=>emit('resolveBookings',[]))
function dueLabel(record:WorkspaceRecord) {
  return record.due ? shortDate(record.due)+(record.due.includes('T')?' · '+clockTime(record.due):'') : 'No deadline'
}
</script>
<template>
  <section class="priorities-layout" aria-label="Priorities">
    <div class="priority-main">
      <div class="priority-grid">
        <section v-for="group in displayed" :key="group.id" class="priority-group" :aria-label="group.label" :style="{'--quadrant':group.color}">
          <header><span class="quadrant-dot" aria-hidden="true"/><h2>{{group.label}}</h2><span class="group-count">{{group.records.length}}</span>
            <nav v-if="group.records.length>pageSize" :aria-label="group.label+' pages'">
              <button type="button" class="icon-button" :aria-label="'Previous '+group.label+' page'" :disabled="page(group.id,group.records.length)===0" @click="pages[group.id]=page(group.id,group.records.length)-1"><ChevronLeft :size="15"/></button>
              <small>{{page(group.id,group.records.length)+1}} / {{Math.ceil(group.records.length/pageSize)}}</small>
              <button type="button" class="icon-button" :aria-label="'Next '+group.label+' page'" :disabled="page(group.id,group.records.length)+1>=Math.ceil(group.records.length/pageSize)" @click="pages[group.id]=page(group.id,group.records.length)+1"><ChevronRight :size="15"/></button>
            </nav>
          </header>
          <div class="priority-tiles">
            <article v-for="record in group.shown"
              :key="record.id" class="board-card priority-tile" :class="{selected:record.id===selectedId}" :data-record-id="record.id" :style="{'--item-color':colorFor(record)}">
              <button class="board-card-main" type="button" @click="emit('open',record)">
                <component :is="record.kind==='card'?FolderKanban:Circle" :size="16" aria-hidden="true"/>
                <strong>{{record.title}}</strong><small>{{record.collectionTitle}} · {{dueLabel(record)}}</small>
              </button>
              <div v-if="links.has(record.id)" class="priority-dependencies">
                <button v-for="edge in links.get(record.id)" :key="edge.direction+edge.record.id"
                  type="button" class="priority-dependency" :title="edge.label+' '+edge.record.title"
                  :aria-label="edge.label+' '+edge.record.title" @click="emit('follow',record,edge.record)">
                  <DependencyIcon :direction="edge.direction"/><span>{{edge.record.title}}</span>
                </button>
              </div>
              <small v-if="bookings.get(record.id)" class="priority-session"><CalendarDays :size="13"/> {{bookings.get(record.id)!.title}} · {{shortDate(bookings.get(record.id)!.start)}} {{bookings.get(record.id)!.allDay?'':clockTime(bookings.get(record.id)!.start)}}</small>
              <div class="priority-actions">
                <button v-if="bookings.get(record.id)" type="button" class="priority-action" @click="emit('calendar',bookings.get(record.id)!)">Open in Calendar</button>
                <small v-else-if="unresolved.has(record.id)" class="priority-session">Linked booking unavailable</small>
                <button v-else type="button" class="priority-action" :disabled="!canSchedule" @click="emit('schedule',record)">Schedule work</button>
              </div>
            </article>
            <p v-if="!group.records.length" class="field-hint">No matching work</p>
          </div>
        </section>
      </div>
    </div>
    <OverviewAgenda class="matrix-agenda" :records="records" :plans="plans" :relations="relations" :days="days" :now="now" :selected-id="selectedId" :color-for="colorFor" @open="emit('open',$event)"/>
  </section>
</template>
<style scoped>
.priorities-layout{display:grid;grid-template-columns:minmax(0,1fr) clamp(170px,20%,290px);gap:12px;width:100%;height:100%;min-height:0;overflow:auto;align-content:stretch;color:var(--text);container-type:inline-size}
.priority-main{min-width:0;min-height:0;display:flex;flex-direction:column;gap:8px}
.priority-grid{min-height:0;flex:1;display:grid;gap:10px;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:repeat(2,minmax(0,1fr))}
.priority-group{min-height:0;display:flex;flex-direction:column;border:1px solid var(--glass-edge,var(--border));border-top:3px solid var(--quadrant);border-radius:10px;background:var(--glass-lane,var(--surface));overflow:hidden}
.priority-group header{display:flex;align-items:center;gap:7px;padding:8px}.priority-group h2{margin:0;font-size:14px}.group-count,.priority-group nav small{color:var(--muted);font-size:11px}
.quadrant-dot{width:8px;height:8px;border-radius:50%;background:var(--quadrant)}.priority-group nav{margin-left:auto;display:flex;align-items:center;gap:2px}.priority-group nav button{min-width:24px;width:24px;height:24px}
.priority-tiles{overflow:auto;overscroll-behavior:contain;padding:0 7px 7px;min-height:0;scrollbar-width:thin}
.priority-tile{background:color-mix(in srgb,var(--item-color) 9%,var(--surface));border:1px solid var(--border);border-inline-start:3px solid var(--item-color);border-radius:9px;padding-bottom:5px}
.priority-tile.selected{outline:2px solid var(--primary);outline-offset:-2px}.priority-tile .board-card-main{width:100%;display:grid;grid-template-columns:16px minmax(0,1fr);align-items:center;gap:2px 7px;padding:8px 10px 4px;min-height:42px;text-align:left;background:transparent;color:inherit;border:0}
.priority-tile .board-card-main>strong{margin:0;line-height:1.35}
.priority-tile .board-card-main svg{color:var(--item-color)}.priority-tile strong{overflow-wrap:anywhere}.priority-tile small{grid-column:2;color:var(--muted);font-size:11px}
.priority-action,.priority-session{display:flex;align-items:center;gap:4px;text-align:left;margin:1px 5px;padding:3px 4px;overflow-wrap:anywhere;font-size:12px}.priority-action{color:var(--primary);background:transparent;border:0}.priority-action:disabled{color:var(--muted)}
.priority-actions{display:flex;align-items:center;flex-wrap:wrap;gap:3px;padding-inline-end:7px}
.priority-dependencies{display:flex;flex-direction:column;align-items:flex-start;margin:2px 6px}
.priority-dependency{display:inline-flex;align-items:center;gap:7px;min-height:26px;max-width:100%;padding:3px 4px;border:0;border-radius:6px;color:var(--primary);background:transparent;font-size:12px;line-height:1.35;text-align:start}
.priority-dependency span{min-width:0;overflow-wrap:anywhere;white-space:normal}
.priority-dependency:hover,.priority-dependency:focus-visible{background:var(--primary-soft);text-decoration:underline}
.priority-dependency:focus-visible{outline:2px solid var(--primary);outline-offset:1px}
@media(pointer:coarse){.priority-dependency{min-height:44px;width:100%}}
.matrix-agenda{border-inline-start:1px solid var(--border);padding-inline-start:10px}
@media(max-width:850px){.priorities-layout{display:block}.priority-grid{grid-auto-rows:auto;grid-template-rows:auto}.priority-tiles{max-height:48vh}.matrix-agenda{height:auto;max-height:55vh;border:0;margin-top:12px}}
@media(max-width:540px){.priority-grid{grid-template-columns:1fr}}
</style>
