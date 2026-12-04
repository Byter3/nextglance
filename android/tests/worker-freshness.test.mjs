import assert from 'node:assert/strict'
import test from 'node:test'
import {createWorkerApi} from '../src/worker/client.mjs'
import {createPublisher,isFreshnessFrame} from '../src/worker/publication.mjs'
import {installWorkerRuntime} from '../src/worker/runtime.mjs'

const stateWithRows=(count=2)=>({
  revision:4,connection:{connected:true,serverUrl:'https://cloud.example.test',username:'fixture'},
  workspace:{spaces:[]},collections:[{id:'tasks',source:'tasks'}],
  records:Array.from({length:count},(_,i)=>({id:String(i),title:'Example task',source:'tasks'})),
  statuses:[{source:'tasks',count,state:'connected',cached:true,lastSyncedAt:'2026-01-01T10:00:00Z',message:'Checking and saving this source.'}],
  deviceSync:{restoring:false,activity:{stage:'source-read',completed:1}},
})
const green=state=>{
  const [{cached,message,...status}]=state.statuses
  return {...state,statuses:[{...status,lastSyncedAt:'2026-01-01T11:00:00Z'}],deviceSync:{...state.deviceSync,activity:{stage:'local-cache',completed:2}}}
}

test('only equal-access source freshness or a no-op qualifies for lightweight delivery',()=>{
  const base=stateWithRows(),complete=green(base)
  function eligible(before,after){
    const publisher=createPublisher()
    publisher.encode(before)
    return isFreshnessFrame(publisher.encode(after),before,after)
  }
  assert.equal(eligible(base,complete),true)
  assert.equal(eligible(complete,complete),true)
  for(const [name,fields] of Object.entries({
    count:{statuses:[{...complete.statuses[0],count:3}]},denial:{statuses:[{...complete.statuses[0],permissionDenied:true}]},
    revoked:{statuses:[{...complete.statuses[0],revokedCollectionIds:['tasks']}]},error:{statuses:[{...complete.statuses[0],errorCode:'TIMEOUT'}]},
    unavailable:{statuses:[{...complete.statuses[0],state:'unavailable'}]},stale:{statuses:[{...complete.statuses[0],metadataStale:true}]},
    earlier:{statuses:[{...complete.statuses[0],lastSyncedAt:'2025-01-01T00:00:00Z'}]},
    reorder:{records:base.records.toReversed()},remove:{records:base.records.slice(1)},collection:{collections:[]},
    row:{records:[base.records[0],{...base.records[1],title:'Edited'}]},storage:{storage:{syncStatus:'conflict'}},
    revision:{revision:7},account:{connection:{...base.connection,username:'other'}},permissions:{nativeWriteSources:['tasks']},
    reconnect:{connection:{...base.connection,reconnectRequired:true}},deviceError:{deviceSync:{...base.deviceSync,foregroundError:'TIMEOUT'}},
  }))assert.equal(eligible(base,{...complete,...fields}),false,name)
})

// Use both real endpoints and their independent coalescing timers. Deliver
// acknowledgements after postMessage returns, like a real MessagePort.
function connectedWorker(state){
  let controllerState=state,workerReceive,clientReceive,notify,notifySync,ack
  const wire=[],workerTasks=new Map(),clientTasks=new Map()
  function timers(tasks){return {setTimeout(fn,delay){const timer={fn,delay};tasks.set(timer,timer);return timer},clearTimeout(timer){tasks.delete(timer)}}}
  function flush(tasks){for(const timer of [...tasks.keys()])if(timer.delay===0){tasks.delete(timer);timer.fn()}}
  const runtime=installWorkerRuntime({addEventListener:(_type,listener)=>{workerReceive=listener},
    postMessage:message=>{wire.push(message);clientReceive({data:structuredClone(message)})}},
    {timers:timers(workerTasks),makeController:()=>({getState:()=>controllerState,subscribe(fn){notify=fn},subscribeSync(fn){notifySync=fn},dispose(){}})})
  const api=createWorkerApi({isNative:true,effects:{},timers:timers(clientTasks),
    createWorker:()=>({postMessage:message=>{if(message.type==='ack')ack=message;else workerReceive({data:message})},terminate:()=>runtime.dispose(),
      addEventListener(type,listener){if(type==='message')clientReceive=listener}})})
  return {api,wire,stage(next){controllerState=next;notify(next)},sync(value){notifySync(value)},
    workerFlush:()=>{if(ack){const message=ack;ack=undefined;workerReceive({data:message})}flush(workerTasks)},uiFlush:()=>flush(clientTasks)}
}

test('first getState copies the public mirror once and never exposes the stored row objects',async t=>{
  const f=connectedWorker(stateWithRows(10000))
  t.after(()=>f.api.dispose())
  const copy=globalThis.structuredClone
  let copies=0
  t.mock.method(globalThis,'structuredClone',value=>{
    if(value?.records?.length===10000)copies++
    return copy(value)
  })
  const first=await f.api.getState()
  assert.equal(copies,1)
  first.records[0].title='Caller draft'
  assert.equal((await f.api.getState()).records[0].title,'Example task')
})

test('only the App opts in to immutable shared rows across sparse worker updates',async t=>{
  const base=stateWithRows(10000)
  base.records[0].tags=[{title:'Original'}]
  base.collections[0].stacks=[{id:'one'}]
  const f=connectedWorker(base),app=[],ordinary=[]
  t.after(()=>f.api.dispose())
  f.api.subscribe(value=>app.push(value),undefined,{readonlyRows:true})
  f.api.subscribe(value=>ordinary.push(value))
  await f.api.getState();f.uiFlush()
  const first=app[0]
  assert.throws(()=>{first.records[0].tags[0].title='Changed'},TypeError)
  assert.throws(()=>first.collections[0].stacks.push({id:'two'}),TypeError)
  first.workspace.spaces.push('draft')
  ordinary[0].records[0].tags[0].title='My draft'
  ordinary[0].collections[0].stacks.length=0
  first.records.pop()
  const changed=base.records.slice()
  changed[1]={...changed[1],title:'New'}
  f.stage({...base,records:changed});f.workerFlush();f.uiFlush()
  const second=app[1]
  assert.equal(second.records.length,10000)
  assert.equal(second.records[0],first.records[0])
  assert.equal(second.collections[0],first.collections[0])
  assert.notEqual(second.records[1],first.records[1])
  assert.equal(second.records[1].title,'New')
  assert.equal(second.records[0].tags[0].title,'Original')
  assert.deepEqual(second.workspace.spaces,[])
  assert.deepEqual(second.collections[0].stacks,[{id:'one'}])
  assert.notEqual(ordinary[1].records[0],second.records[0])
  const snapshot=await f.api.getState()
  snapshot.records[0].tags[0].title='Detached'
  assert.equal(second.records[0].tags[0].title,'Original')
  f.stage({...base,records:[],collections:[],statuses:[{source:'tasks',permissionDenied:true}]});f.workerFlush();f.uiFlush()
  assert.deepEqual(app[2].records,[])
  assert.deepEqual(app[2].collections,[])
  f.stage({...base,connection:{...base.connection,username:'other'}});f.workerFlush();f.uiFlush()
  assert.notEqual(app[3].records[0],first.records[0])
})

test('a 10,000-row workspace sends detached freshness to each opted-in listener after its first full state',async t=>{
  const base=stateWithRows(10000),complete=green(base),f=connectedWorker(base)
  t.after(()=>f.api.dispose())
  let full=0,compact=0,legacy=0,declined=0,threw=0
  const updates=[]
  f.api.subscribe(()=>full++,patch=>{compact++;updates.push(structuredClone(patch));patch.statuses[0].count=0;patch.deviceSync.restoring=true;return true})
  f.api.subscribe(()=>legacy++)
  f.api.subscribe(()=>declined++,()=>false)
  f.api.subscribe(()=>threw++,()=>{throw Error('UI not ready')})
  await f.api.getState();f.uiFlush()
  let newcomer=0
  f.api.subscribe(()=>newcomer++,patch=>{assert.equal(patch.statuses[0].count,10000);return true})
  f.stage(complete);f.workerFlush();f.uiFlush()
  assert.equal(full,1);assert.equal(compact,1);assert.equal(legacy,2);assert.equal(declined,2);assert.equal(threw,2);assert.equal(newcomer,1)
  assert.deepEqual(Object.keys(updates[0]).sort(),['connection','deviceSync','revision','statuses'])
  assert.deepEqual(updates[0].statuses,complete.statuses)
  assert.deepEqual((await f.api.getState()).deviceSync,complete.deviceSync)
  f.stage(complete);f.workerFlush();f.uiFlush()
  assert.equal(newcomer,1);assert.equal(compact,2)
})

test('an intermediate change at either coalescing boundary, and a change of account, require full delivery',async t=>{
  const base=stateWithRows(),complete=green(base),f=connectedWorker(base)
  t.after(()=>f.api.dispose())
  let compact=0,full=0,sync=0
  f.api.subscribe(()=>full++,()=>{compact++;return true});f.api.subscribeSync(()=>sync++)
  await f.api.getState();f.uiFlush()
  const denied={...base,statuses:[{...base.statuses[0],permissionDenied:true}]}
  f.stage(denied);f.stage(complete);f.workerFlush();f.uiFlush()
  assert.equal(f.wire.filter(frame=>frame.type==='state').at(-1).requiresFullPublication,true)
  assert.equal(full,2);assert.equal(compact,0)
  f.stage({...complete,records:base.records.slice(1)});f.workerFlush()
  f.stage(complete);f.workerFlush();f.uiFlush()
  assert.equal(full,3);assert.equal(compact,0)
  f.stage(complete);f.workerFlush()
  f.sync({...complete.deviceSync,foregroundError:'TIMEOUT'});f.uiFlush()
  assert.equal(sync,1);assert.equal(full,4)
  f.stage({...complete,connection:{...base.connection,username:'second'}});f.workerFlush();f.uiFlush()
  assert.equal(full,5);assert.equal(compact,0)
})
