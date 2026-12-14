import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {createServer} from 'vite'
import vue from '@vitejs/plugin-vue'
const require=createRequire(new URL('../packages/ui/package.json',import.meta.url))
const {createSSRApp,h}=require('vue'),{renderToString}=require('vue/server-renderer')

test('actual Calendar/Month and Overview render pinned labels and the collapsed aligned 40px rail',async()=>{
  const server=await createServer({root:fileURLToPath(new URL('../packages/ui',import.meta.url)),configFile:false,plugins:[vue()],server:{middlewareMode:true,ws:false},logLevel:'error',optimizeDeps:{noDiscovery:true}})
  try{
    const {default:Calendar}=await server.ssrLoadModule('/src/PlannerCalendar.vue'),{default:Month}=await server.ssrLoadModule('/src/CalendarMonth.vue'),{default:Overview}=await server.ssrLoadModule('/src/OverviewSplit.vue')
    const props={records:[{id:'booking',kind:'event',source:'calendar',collectionId:'calendar',title:'Production window',start:'2026-11-09',end:'2026-11-15',allDay:true},{id:'work',kind:'task',source:'tasks',collectionId:'tasks',title:'Prepare draft',due:'2026-11-12'}],plans:[],relations:[],spaces:[],categories:[],projects:[],collections:[],anchor:new Date(2026,10,12),days:[new Date(2026,10,12),new Date(2026,10,13)],daysCount:2,scopeId:'all',colorFor:()=>'#123456',sourceColorFor:()=>'#abcdef',canCreate:false}
    const render=(component,extra={})=>renderToString(createSSRApp({render:()=>h(component,{...props,...extra})}))
    props.records[1].priority=1
    const calendar=await render(Calendar,{embedded:true,contextCollapsed:true,axis:{labelWidth:40,dayWidth:100,scrollLeft:0}})
    assert.match(calendar,/<span class="priority-marker"[^>]*aria-label="High Priority"/)
    assert.match(calendar,/--calendar-label-width:40px/);assert.doesNotMatch(calendar,/class="calendar-context"|class="overview-agenda/)
    assert.match(calendar,/all-day-pinned-label/);assert.match(calendar,/calendar-source-edge/)
    assert.equal((calendar.match(/class="all-day-title"[^>]*>Production window/g)||[]).length,1)
    const month=await render(Month)
    assert.match(month,/<span class="priority-marker"[^>]*aria-label="High Priority"/)
    assert.match(month,/month-pinned-label/);assert.match(month,/month-source-edge/)
    const overview=await render(Overview,{listCollapsed:true})
    assert.match(overview,/--list-width:40px/);assert.match(overview,/--calendar-label-width:40px/)
    assert.match(overview,/aria-label="Expand work list"/);assert.match(overview,/timeline-point-title/)
  }finally{await server.close()}
})

test('the inspector checks each displayed booking against calendar history only once',async()=>{
  const server=await createServer({root:fileURLToPath(new URL('../packages/ui',import.meta.url)),configFile:false,plugins:[vue()],server:{middlewareMode:true,ws:false},logLevel:'error',optimizeDeps:{noDiscovery:true}})
  try{
    const {default:CalendarConnections}=await server.ssrLoadModule('/src/CalendarConnections.vue')
    const card={id:'card',kind:'card',title:'Draft review'}
    const event={id:'booking',kind:'event',title:'Review session',start:'2026-11-09T11:00:00Z',end:'2026-11-09T12:00:00Z'}
    const overlapping={...event,id:'meeting',title:'Studio meeting',end:'2026-11-09T11:30:00Z'}
    let historyReads=0
    const history={id:'historical-booking',kind:'event',get start(){historyReads++;return '2000-01-01T10:00:00Z'},end:'2000-01-01T11:00:00Z'}
    const records=[card,event,overlapping,history]
    const relations=[{id:'related-booking',type:'scheduled_during',fromId:card.id,toId:event.id}]
    const render=record=>renderToString(createSSRApp({render:()=>h(CalendarConnections,{record,records,relations,locked:false,canSchedule:true,calendarAvailable:true,pending:false,colorFor:()=>'#123456'})}))
    const cardPanel=await render(card)
    assert.match(cardPanel,/Overlaps 1 other busy booking/)
    assert.match(cardPanel,/Studio meeting/)
    assert.equal(historyReads,1)
    historyReads=0
    const eventPanel=await render(event)
    assert.match(eventPanel,/Overlapping busy bookings/)
    assert.match(eventPanel,/Studio meeting/)
    assert.equal(historyReads,1)
  }finally{await server.close()}
})
