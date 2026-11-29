import test from 'node:test'
import assert from 'node:assert/strict'
import {createPublisher,createPublicState} from '../src/worker/publication.mjs'
import {installWorkerRuntime} from '../src/worker/runtime.mjs'
import {WORKER_PROTOCOL} from '../src/worker/protocol.mjs'

const row=index=>({id:`event-${index}`,kind:'event',source:'calendar',title:`Fictional event ${index}`,collectionId:'calendar',
  body:'Fictional event description. '.repeat(12),start:'2026-11-25T09:00:00Z',end:'2026-11-25T10:00:00Z',busy:true,
  reminders:[15,60],eventAccess:{editDetails:true,editReminders:true,editAttendees:false,delete:true}})
const planner=records=>({records,collections:[{id:'calendar',source:'calendar',title:'Fixture calendar'}],workspace:{spaces:[]},
  connection:{serverUrl:'https://example.test',username:'fixture'},statuses:[{source:'calendar',state:'connected'}]})
const noRows={upserts:[],removed:[]}

test('cloned status-only snapshots reuse large mirror arrays and public reads remain detached',()=>{
  const publisher=createPublisher(),mirror=createPublicState(),before=planner(Array.from({length:9950},(_,i)=>row(i)))
  mirror.apply(structuredClone(publisher.encode(before)))
  const original=mirror.peek(),next=structuredClone(before)
  next.statuses[0].state='unavailable'
  const delta=publisher.encode(next)
  assert.deepEqual(delta.fields,{statuses:next.statuses})
  assert.deepEqual(delta.records,noRows)
  assert.deepEqual(delta.collections,noRows)
  mirror.apply(structuredClone(delta))
  assert.equal(mirror.peek().records,original.records)
  assert.equal(mirror.peek().collections,original.collections)
  const caller=mirror.read()
  caller.records[0].eventAccess.delete=false
  caller.collections[0].title='Caller edit'
  assert.deepEqual(mirror.read(),next)
})

test('aligned patches replace only changed rows, including exact nested and optional fields',()=>{
  const publisher=createPublisher(),mirror=createPublicState(),before=planner([row(0),row(1),row(2)])
  mirror.apply(publisher.encode(before))
  const original=mirror.peek(),next=structuredClone(before)
  next.records[1].eventAccess.editDetails=false
  next.records[1].location=undefined
  const delta=publisher.encode(next)
  assert.deepEqual(delta.records,{upserts:[next.records[1]],removed:[]})
  mirror.apply(delta)
  assert.notEqual(mirror.peek().records,original.records)
  assert.equal(mirror.peek().records[0],original.records[0])
  assert.equal(mirror.peek().collections,original.collections)
  assert.equal(Object.hasOwn(mirror.read().records[1],'location'),true)
  assert.deepEqual(mirror.read(),next)
  const sameRecords=mirror.peek().records
  mirror.apply(publisher.encode({...next,storage:{syncStatus:'synced'}}))
  assert.equal(mirror.peek().records,sameRecords)
})

test('reorder and removal preserve wire order and later updates use the new positions',()=>{
  const publisher=createPublisher(),mirror=createPublicState(),before=planner([row(0),row(1),row(2)])
  mirror.apply(publisher.encode(before))
  const next={...before,records:[before.records[2],row(3),before.records[0]]}
  const delta=publisher.encode(next)
  assert.deepEqual(delta.records,{upserts:[row(3)],removed:['event-1'],order:['event-2','event-3','event-0']})
  mirror.apply(delta)
  const records=next.records.map(item=>item.id==='event-2'?{...item,title:'Reviewed fixture'}:item)
  mirror.apply(publisher.encode({...next,records}))
  assert.deepEqual(mirror.read().records,records)
})

test('new rows without complete order still fail and an account change sends a fresh frame',()=>{
  const publisher=createPublisher(),mirror=createPublicState(),before=planner([row(0)])
  const first=publisher.encode(before)
  mirror.apply(first)
  const delta=publisher.encode(before)
  assert.throws(()=>mirror.apply({...delta,records:{upserts:[row(1)],removed:[]}}),{code:'FORMAT'})
  assert.equal(mirror.sequence,first.seq)
  mirror.apply(delta)
  const switched={...before,connection:{serverUrl:'https://another.example.test',username:'fixture'}}
  const full=publisher.encode(switched)
  assert.equal(full.epoch,first.epoch+1)
  assert.deepEqual(full.full,switched)
  mirror.apply(full)
  assert.deepEqual(mirror.read(),switched)
})

test('worker diagnostics sample routine publication but keep each slow result',async t=>{
  const session='1234567890abcdef',frames=[],state=planner([row(0)])
  let receive,clock=0,cost=0,id=0
  const send=value=>receive({data:{session,version:WORKER_PROTOCOL,...value}})
  const tick=()=>new Promise(resolve=>setImmediate(resolve))
  const runtime=installWorkerRuntime({
    addEventListener:(_type,listener)=>{receive=listener},
    postMessage:message=>{frames.push(message);if(message.type==='state')clock+=cost},
  },{makeController:()=>({subscribe(){},subscribeSync(){},getState:()=>state,dispose(){}}),
    now:()=>clock,timeOrigin:()=>0,timers:{setTimeout:callback=>{const timer={};queueMicrotask(()=>{if(!timer.cancelled)callback()});return timer},clearTimeout:timer=>{if(timer)timer.cancelled=true}}})
  t.after(()=>runtime.dispose())
  send({type:'init',isNative:true});await tick()
  send({type:'diagnostic-control',generation:1,recording:true});await tick()
  const durations=[];let publications=0
  for(const [at,elapsed] of [[1,5],[100,4],[200,61],[400,51],[15005,2],[16000,1]]){
    clock=at;cost=elapsed
    send({type:'call',id:++id,method:'getState',args:[]});await tick()
    for(const message of frames.splice(0)){
      if(message.type==='state')publications++
      if(message.type==='diagnostic-batch'){
        durations.push(...message.events.filter(({event})=>event.stage==='publication').map(({event})=>event.durationMs))
        send({type:'diagnostic-ack',generation:message.generation,seq:message.seq})
      }
    }
  }
  assert.deepEqual(durations,[5,61,51,2])
  assert.equal(publications,6)
})
