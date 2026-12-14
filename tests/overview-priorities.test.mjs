import test from 'node:test'
import assert from 'node:assert/strict'
import {isImportant, normalizePriorityUrgencyHours, nextPriorityChangeAt, priorityBookings,
  priorityEditReason, priorityGroups, priorityMarker, priorityQuadrant, priorityRelationships,
  dependencySummaries, unresolvedPriorityBookings} from '@nextspace/core/priorities.mjs'
import {projectWidget} from '@nextspace/core/widgets.mjs'
import {plannerFixture} from './fixtures.mjs'

const now = Date.parse('2026-03-10T09:00:00Z')
const task = (id, fields={}) => ({id,kind:'task',source:'tasks',title:id,...fields})
const card = (id, fields={}) => ({id,kind:'card',source:'deck',title:id,...fields})
const event = (id, start, end, fields={}) => ({id,kind:'event',source:'calendar',title:id,start,end,...fields})
const dependency = (work, prerequisite) => ({type:'depends_on',fromId:work,toId:prerequisite})
const link = (work, booking) => ({type:'scheduled_during',fromId:work,toId:booking})

test('dependency indicators distinguish directions and deduplicate peers without treating subtasks as blockers',()=>{
  const index=dependencySummaries([task('approve'),card('edit'),task('publish')],[
    dependency('edit','approve'),dependency('edit','approve'),dependency('edit','unloaded'),
    dependency('publish','edit'),{type:'subtask_of',fromId:'child',toId:'edit'}
  ])
  assert.equal(index.has('child'),false)
  const {incoming,outgoing,edges}=index.get('edit')
  assert.deepEqual([incoming,outgoing],[2,1])
  assert.deepEqual(edges.map(edge=>[edge.direction,edge.description]),[
    ['incoming','Waiting for approve'],['incoming','Prerequisite unavailable item'],['outgoing','Unblocks publish']
  ])
})

test('four quadrants and their markers use the same clock, importance and inclusive deadline',()=>{
  const due='2026-03-11T21:00:00Z'
  const records = [task('approval',{priority:3,due}),card('edit',{tagDetails:[{id:'4',title:'High Priority'}],due}),
    task('review',{priority:7,due}),card('upload',{tags:['Important'],due})]
  const original=structuredClone(records)
  for (const [index,record] of records.entries()) {
    const important=index<2
    const threshold=Date.parse(due)-24*3600000
    assert.equal(nextPriorityChangeAt(record,now,24),threshold)
    assert.equal(priorityQuadrant(record,threshold-1,24).id,important?'important':'revisit-later')
    assert.equal(priorityQuadrant(record,threshold,24).id,important?'focus-now':'handle-soon')
    assert.equal(nextPriorityChangeAt(record,threshold,24),null)
    for (const [hours,value] of [[48,important?0:2],[24,important?1:3]]) {
      const {id,...marker}=priorityQuadrant(record,now,hours)
      assert.equal(marker.cell,value)
      assert.deepEqual(priorityMarker(record,now,hours,true),marker)
      assert.deepEqual(priorityMarker(record,now,hours,false),important?{label:'High Priority'}:null)
    }
  }
  assert.deepEqual(records,original)
})

test('date-only deadlines use local midnight across daylight-saving changes and remain urgent',()=>{
  const record=task('proof',{due:'2026-03-09'})
  const zone='America/New_York',midnight=Date.parse('2026-03-09T04:00:00Z')
  assert.equal(nextPriorityChangeAt(record,midnight-1,0,zone),midnight)
  assert.equal(priorityQuadrant(record,midnight-1,0,zone).id,'revisit-later')
  assert.equal(priorityQuadrant(record,midnight,0,zone).id,'handle-soon')
  assert.equal(priorityQuadrant(record,midnight+2*86400000,0,zone).id,'handle-soon')
  assert.equal(nextPriorityChangeAt(record,midnight-49*3600000,48,zone),midnight-48*3600000)
  for (const value of [undefined,null,Infinity,-5,'24',NaN]) assert.equal(normalizePriorityUrgencyHours(value),48)
  for (const value of [0,0.5,24,48]) assert.equal(normalizePriorityUrgencyHours(value),value)
})

test('scope selection retains its order, including crowded quadrants, and excludes closed work',()=>{
  const work=Array.from({length:75},(_,n)=>card('card-'+(75-n)))
  const records=[task('done',{completed:true}), ...work, event('meeting'), task('withdrawn',{status:'CANCELLED'}), {kind:'note'}]
  assert.deepEqual(priorityGroups(records,now,48).map(group=>group.records.length),[0,0,0,75])
  assert.deepEqual(priorityGroups(records,now,48)[3].records,work)
  assert.equal(isImportant(task('native',{priority:4})),true)
  assert.equal(isImportant(card('unmarked',{priority:1})),false)
  assert.equal(isImportant(task('category',{tags:['high priority']})),false)
})

test('named dependencies distinguish the last unfinished prerequisite from peers, missing records and subtasks',()=>{
  const work=card('publish'), approval=task('approval'), sound=task('sound'), finished=task('credits',{completed:true})
  const records=[work,approval,sound,finished]
  const edges=[dependency('publish','approval'),dependency('publish','approval'),dependency('publish','credits'),
    {type:'subtask_of',fromId:'sound',toId:'publish'}]
  const names=(map,id)=>(map.get(id)||[]).map(({label,record})=>label+' '+record.title)
  const first=priorityRelationships(records,edges)
  assert.deepEqual(names(first,'publish'),['Waiting for approval'])
  assert.deepEqual(names(first,'approval'),['Unblocks publish'])
  assert.deepEqual(names(first,'sound'),[])
  assert.deepEqual(names(priorityRelationships(records,[...edges,dependency('publish','missing')]),'approval'),['Needed by publish'])
  assert.deepEqual(names(priorityRelationships(records,[...edges,dependency('publish','sound')]),'sound'),['Needed by publish'])
})

test('earliest ongoing or future linked booking wins, and an unavailable linked event is distinguished from unbooked work',()=>{
  const work=card('mix',{tags:['High Priority']})
  const records=[work,event('ended','2026-03-10T07:00Z','2026-03-10T09:00Z'),
    event('now','2026-03-10T08:30Z','2026-03-10T09:30Z'),event('later','2026-03-12T12:00Z','2026-03-12T14:00Z'),
    event('cancelled','2026-03-10T08:00Z','2026-03-10T10:00Z',{status:'CANCELLED'})]
  const relations=[link('mix','later'),link('ended','mix'),link('mix','now'),link('mix','cancelled'),link('other','unloaded')]
  assert.equal(priorityBookings(records,relations,now).get('mix').id,'now')
  assert.equal(priorityBookings(records,relations,Date.parse('2026-03-10T09:30Z')).get('mix').id,'later')
  assert.deepEqual([...unresolvedPriorityBookings([...records,task('other')],relations)],['other'])
  assert.equal(priorityQuadrant(work,now,48).id,'important')
})

test('importance edit guard requires writable access and a usable task version',()=>{
  const list={id:'work'},record=task('1',{collectionId:'work',etag:'"verified"'})
  assert.equal(priorityEditReason(record,list,true),'')
  assert.ok(priorityEditReason(record,{...list,readonly:true},true))
  assert.ok(priorityEditReason(record,undefined,true))
  assert.ok(priorityEditReason(record,list,false))
  for (const etag of [undefined,'W/"v1"','*','unquoted'])assert.ok(priorityEditReason({...record,etag},list,true))
  assert.equal(priorityEditReason(card('card',{collectionId:'work'}),list,true),'')
})

test('widget rows, Day/Week bookings and Month itinerary use the same markers and next deadline',()=>{
  const state=plannerFixture(new Date(now))
  const record={...state.records.find(value=>value.kind==='task'),id:'review',due:'2026-03-10T15:00:00Z',priority:3}
  state.records=[record]
  state.priorityUrgencyHours=2
  state.workspace.plans=[]
  const options={accountKey:'fixture',now,timeZone:'UTC'}
  const config={widgetId:1,accountKey:'fixture',page:'calendar',kinds:['task'],showPriorityQuadrant:true}
  for(const calendarLayout of ['day','week','month']){
    const snapshot=projectWidget(state,{...config,calendarLayout},options)
    const rows=[...snapshot.rows,...(snapshot.month?.itineraryRows||[]),...(snapshot.calendarGrid?.timed||[])]
    const visible=rows.filter(row=>row.recordId===record.id)
    assert.ok(visible.length>=2,calendarLayout)
    for (const row of visible) assert.deepEqual(row.priorityMarker,{cell:1,label:'Important',color:'#c97820'})
    assert.equal(snapshot.nextPriorityChangeAt,Date.parse('2026-03-10T13:00:00Z'))
  }
  const snapshot=projectWidget(state,{...config,calendarLayout:'day',showPriorityQuadrant:false},options)
  assert.deepEqual(snapshot.calendarGrid.timed[0].priorityMarker,{label:'High Priority'})
  assert.equal(snapshot.nextPriorityChangeAt,undefined)
})
