import assert from 'node:assert/strict'
import test from 'node:test'
import {savedCalendarPanWindow} from '../packages/core/src/history.mjs'
import {createSavedCalendarReads,createSavedCalendarPanPrefetch} from '../packages/ui/src/saved-calendar-reads.mjs'

const day=86400000
const local = date=>+new Date(date+'T00:00:00')
const settle=()=>new Promise(resolve=>setImmediate(resolve))

test('moving within a local week reuses its padded range across a daylight-saving boundary',()=>{
  const expected={from:local('2026-03-16'),to:local('2026-04-13')}
  assert.deepEqual(savedCalendarPanWindow(local('2026-03-23'),local('2026-03-26')),expected)
  assert.deepEqual(savedCalendarPanWindow(local('2026-03-29'),local('2026-04-01')),expected)
  const wide=savedCalendarPanWindow(local('2026-01-02'),local('2026-04-01'))
  assert.ok(wide.from<local('2026-01-02')&&wide.to>local('2026-04-01')&&wide.to-wide.from<=120*day)
  assert.equal(savedCalendarPanWindow(local('2026-04-01'),local('2026-03-23')),null)
})

test('one saved read runs at a time; successive edges combine, reversal takes priority and another scope gets its own request',async()=>{
  const first=Promise.withResolvers(),seen=[]
  const queue=createSavedCalendarReads(async request=>{seen.push(request);if(seen.length===1)await first.promise})
  const frame=(from,to,scopeId='all')=>({from:from*day,to:to*day,account:'fixture',scopeId,view:'calendar'})
  queue.offer(frame(0,28))
  queue.offer(frame(7,35));queue.offer(frame(14,42))
  assert.equal(seen.length,1)
  first.resolve();await settle()
  assert.deepEqual(seen,[frame(0,28),frame(7,42)])

  const hold=Promise.withResolvers(),after=[]
  const back=createSavedCalendarReads(async request=>{after.push(request);if(after.length===1)await hold.promise})
  back.offer(frame(0,28));back.offer(frame(7,35));back.offer(frame(1,27))
  back.offer(frame(1,27,'another'));hold.reject(Error('Cold index'))
  await settle()
  assert.deepEqual(after,[frame(0,28),frame(1,27,'another')])
})

test('fast panning requests a bounded forward runway and passes the exact visible days for dense indexes',()=>{
  let time=0,timer
  const reads=[]
  const pan=createSavedCalendarPanPrefetch({send:request=>reads.push(request),clock:()=>time,
    schedule:callback=>{timer=callback;return 1},cancel:()=>{timer=undefined}})
  const start=local('2026-01-05'),move=offset=>pan.observe(start+offset*day,start+(offset+3)*day)
  move(0)
  assert.equal(timer,undefined)
  for(let offset=1;offset<=56;offset++){time+=35;move(offset)}
  const broad=reads.filter(r=>r.to-r.from>r.visibleWindow.to-r.visibleWindow.from)
  assert.ok(broad.length>=1&&broad.length<=4)
  assert.ok(reads.length<28,'coalesce consecutive visible dates')
  const first=reads[0]
  assert.deepEqual(first.visibleWindow,{from:start+2*day,to:start+6*day})
  assert.ok(first.to-first.visibleWindow.to>=49*day)
  assert.ok(first.visibleWindow.from-first.from<15*day)
  for(const window of reads)assert.ok(window.to-window.from<=120*day)
  const before=reads.length
  time+=30;move(54);time+=30;move(52)
  assert.equal(reads.length,before+1)
  assert.ok(reads.at(-1).visibleWindow.from-reads.at(-1).from>=49*day,'reverse motion looks backward')
  time+=5000;move(-200)
  assert.equal(timer,undefined,'jump navigation has its own required read')
  pan.reset()
})

test('a speculative read cannot certify required dates the dense index may have omitted',async()=>{
  const hold=Promise.withResolvers(),seen=[]
  const queue=createSavedCalendarReads(async request=>{seen.push(request);await hold.promise})
  const key={account:'a',scopeId:'all',view:'calendar'}
  queue.offer({...key,from:0,to:50*day,visibleWindow:{from:5*day,to:7*day}})
  assert.equal(queue.covers({...key,from:5*day,to:6*day}),true)
  assert.equal(queue.covers({...key,from:30*day,to:32*day}),false)
  hold.resolve();await settle()
})

test('a dense calendar loads successive visible dates in both directions when every speculative runway is declined',async()=>{
  const start=local('2026-01-05'),seen=[],loaded=new Set()
  let time=0,active,peak=0,concurrent=0
  const queue=createSavedCalendarReads(async request=>{
    ++concurrent;peak=Math.max(concurrent,peak)
    const finished=Promise.withResolvers()
    active={due:time+150,finished}
    await finished.promise
    const v=request.visibleWindow
    for(let d=(v.from-start)/day;d<(v.to-start)/day;d++)loaded.add(d)
    seen.push(request);--concurrent
  })
  const pan=createSavedCalendarPanPrefetch({send:request=>queue.offer({...request,scopeId:'all',view:'calendar',account:'fixture'}),
    clock:()=>time,schedule:()=>1,cancel:()=>{}})
  async function complete(){
    if(active&&active.due<=time){
      const {finished}=active;active=undefined;finished.resolve();await settle()
    }
  }
  async function move(offset){time+=45;await complete();pan.observe(start+offset*day,start+(offset+4)*day)}
  await move(0)
  for(let offset=1;offset<=56;offset++)await move(offset)
  assert.ok(loaded.size>=49,'required reads reached the intermediate visible dates during motion')
  for(let offset=54;offset>=-60;offset--)await move(offset)
  while(active){time=active.due;await complete()}
  for(let i=-56;i<=55;i++)assert.ok(loaded.has(i),'display read skipped day '+i)
  const broad=seen.filter(r=>r.to-r.from>r.visibleWindow.to-r.visibleWindow.from)
  assert.ok(broad.length<=9)
  assert.ok(seen.length<65,'bounded to viewport changes rather than every date')
  assert.equal(peak,1)
})

test('new visible dates update the required part of an overlapping queued runway while a local read is slow',async()=>{
  const first=Promise.withResolvers(),seen=[]
  const queue=createSavedCalendarReads(async request=>{seen.push(request);if(seen.length===1)await first.promise})
  const request=(from,to,first,last)=>({account:'fixture',scopeId:'all',view:'calendar',from,to,visibleWindow:{from:first,to:last}})
  queue.offer(request(10,70,20,25))
  queue.offer(request(-60,30,15,20))
  queue.offer(request(5,10,5,10))
  queue.offer(request(0,5,0,5))
  first.resolve();await settle()
  assert.deepEqual(seen,[request(10,70,20,25),request(-60,30,0,5)])
})
