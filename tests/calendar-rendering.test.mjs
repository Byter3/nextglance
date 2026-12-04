import test from 'node:test'
import assert from 'node:assert/strict'
import {calendarDragLayout,calendarLayoutSource,calendarTimedLayout,calendarDateWindow,calendarLaneWindow} from '../packages/core/src/calendar-rendering.mjs'

const date=(day,hour=0,minute=0)=>new Date(2026,10,day,hour,minute)
const item=(id,start,end)=>({id,start:+start,end:+end,record:{id,title:id},allDay:false,point:+start===+end,label:'Event',planned:false})

test('panning to another date reuses native timestamps and includes a spanning event',()=>{
  let dateReads=0
  const record={id:'span',kind:'event',title:'Handover',allDay:true,
    get start(){dateReads++;return '2026-11-12'},get end(){dateReads++;return '2026-11-23'}}
  const forDays=calendarLayoutSource([record],[])
  const initialReads=dateReads
  for(let day=12;day<=23;day++){
    const layout=forDays([date(day)],27.5)
    assert.deepEqual(layout.base.allDay.items.map(row=>row.id),day===23?[]:['span'])
  }
  assert.ok(initialReads>0)
  assert.equal(dateReads,initialReads)
})

test('indexed timed layout preserves overlapping lanes, minimum height, points and exclusive midnight',()=>{
  const days=[date(12),date(13),date(14)]
  const items=[item('outside',date(10,10),date(10,11)),item('long',date(12,9),date(12,11)),item('short',date(12,9),date(12,10)),item('adjacent',date(12,10),date(12,11)),item('point',date(12,12),date(12,12)),item('near-point',date(12,12,15),date(12,12,30)),item('overnight',date(12,23),date(14)),item('midnight-point',date(14),date(14))]
  const rows=calendarTimedLayout(items,days)
  assert.deepEqual(rows.get(+days[0]).map(({id,from,to,lane,lanes})=>({id,from,to,lane,lanes})),[
    {id:'long',from:540,to:660,lane:0,lanes:2},{id:'short',from:540,to:600,lane:1,lanes:2},{id:'adjacent',from:600,to:660,lane:1,lanes:2},
    {id:'point',from:720,to:720,lane:0,lanes:2},{id:'near-point',from:735,to:750,lane:1,lanes:2},{id:'overnight',from:1380,to:1440,lane:0,lanes:1}
  ])
  assert.deepEqual(rows.get(+days[1]).map(({id,from,to})=>({id,from,to})),[{id:'overnight',from:0,to:1440}])
  assert.deepEqual(rows.get(+days[2]).map(({id,from,to})=>({id,from,to})),[{id:'midnight-point',from:0,to:0}])
  assert.equal(rows.get(+days[0])[0].record,items[1].record,'original record identity stays intact for interaction/permissions')
})

test('scheduling retains its existing 20-minute display minimum while ordinary Calendar keeps actual ends',()=>{
  const days=[date(12)],items=[item('point',date(12,10),date(12,10)),item('next',date(12,10,20),date(12,11))]
  const scheduling=calendarTimedLayout(items,days,{minimumMinutes:20,minimumDuration:20}).get(+days[0])
  assert.deepEqual(scheduling.map(({to,lane,lanes})=>({to,lane,lanes})),[{to:620,lane:0,lanes:1},{to:660,lane:0,lanes:1}])
  assert.equal(calendarTimedLayout(items,days).get(+days[0])[0].to,600)
})

test('local-day indexing survives daylight-saving boundaries in positive and negative zones',()=>{
  const previous=process.env.TZ
  try{for(const zone of ['Europe/Budapest','America/New_York']){
    process.env.TZ=zone
    const first=zone==='Europe/Budapest'?new Date(2026,9,25):new Date(2026,10,1)
    const second=new Date(first);second.setDate(second.getDate()+1)
    const last=new Date(second);last.setDate(last.getDate()+1)
    const projected=calendarTimedLayout([item('span',first,last)],[first,second])
    assert.deepEqual([...projected.values()].map(rows=>rows.map(({from,to})=>[from,to])),[[[0,1440]],[[0,1440]]])
  }}finally{if(previous===undefined)delete process.env.TZ;else process.env.TZ=previous}
})

test('presentation windows are bounded, exclusive and stable within a date/lane',()=>{
  assert.deepEqual(calendarDateWindow({first:7,last:14,days:21}),{first:6,last:15})
  assert.deepEqual(calendarDateWindow({first:0,last:0,days:270}),{first:0,last:8})
  assert.deepEqual(calendarDateWindow({first:269,last:270,days:270}),{first:268,last:270})
  assert.deepEqual(calendarLaneWindow({scrollTop:0,viewportHeight:0,lanes:2000}),{first:0,last:8})
  assert.deepEqual(calendarLaneWindow({scrollTop:310,viewportHeight:160,lanes:2000}),{first:7,last:18})
  assert.deepEqual(calendarLaneWindow({scrollTop:311,viewportHeight:160,lanes:2000}),calendarLaneWindow({scrollTop:310,viewportHeight:160,lanes:2000}))
  assert.deepEqual(calendarLaneWindow({scrollTop:0,viewportHeight:160,lanes:0}),{first:0,last:0})
})

test('date indexing does not rescan every item for every buffered day',()=>{
  const days=Array.from({length:270},(_,index)=>new Date(2026,0,index+1))
  let startReads=0
  const items=Array.from({length:1000},(_,index)=>{
    const start=+days[index%270]+10*3600000
    return {id:String(index),record:{id:String(index)},get start(){startReads++;return start},end:start+3600000}
  })
  const layout=calendarTimedLayout(items,days)
  assert.equal([...layout.values()].reduce((sum,rows)=>sum+rows.length,0),1000)
  assert.ok(startReads<20000,`Indexed one-day items should avoid 270,000 full date scans; observed ${startReads} start reads`)
})

test('drag preview matches committed layout for ties, midnight, and a previously hidden plan', () => {
  const days = [date(12), date(13), date(14), date(15)]
  const event = (id, start, end) => ({id, title:id, kind:'event', start:start.toISOString(), end:end.toISOString()})
  const records = [
    event('first', date(13, 23), date(14)),
    event('moving', date(12, 8), date(12, 9)),
    event('last', date(13, 23), date(14)),
    event('unrelated', date(15, 8), date(15, 10)),
  ]
  const plan = {id:'plan', recordId:'moving', start:records[1].start, end:records[1].end}
  const initial = calendarDragLayout(records, [plan], days, 27.5)
  const edit = {id:'moving', start:records[0].start, end:records[0].end}
  const preview = initial.preview('moving', edit)
  const committed = calendarDragLayout(records.map(row => row.id === edit.id ? {...row, ...edit} : row), [plan], days, 27.5)
  assert.deepEqual(preview, committed.base)
  assert.deepEqual(preview.timed.get(+days[0]).map(block => block.id), ['plan'])
  assert.deepEqual(preview.timed.get(+days[1]).map(block => block.id), ['first', 'moving', 'last'])
  for (const day of days.slice(2)) assert.equal(preview.timed.get(+day), initial.base.timed.get(+day))
  assert.equal(preview.allDay, initial.base.allDay)
  assert.deepEqual(initial.base.timed.get(+days[0]).map(block => block.id), ['moving'])

  const planEdit = {...plan, start:edit.start, end:edit.end}
  const movedPlan = initial.preview('moving', null, planEdit)
  assert.deepEqual(movedPlan, calendarDragLayout(records, [planEdit], days, 27.5).base)
})
