// Isolated publication benchmark. No Electron profile, credentials, or network.
import {strict as assert} from 'node:assert'
import {serialize} from 'node:v8'
import {plannerFixture} from '../../tests/fixtures.mjs'
import {FloatingWorker} from '../electron/floating-worker.mjs'
import {floatingChanges,floatingNeedsContent} from '../electron/floating-changes.mjs'
import {normalizeWidgetConfig,widgetCaptureContext,widgetPlannerContext} from '@nextspace/core/widgets.mjs'

const state=plannerFixture(), now=Date.parse('2026-03-16T08:00:00Z')
const configs=['calendar','timeline','list','board','notes'].map((page,i)=>normalizeWidgetConfig({
  widgetId:i+1,accountKey:'fixture',page,assignment:'all',
  kinds:page==='notes'?['note']:['board','list'].includes(page)?['task','card']:['event','task','card']
}))
const rows=(kind,count)=>Array.from({length:count},(_,i)=>{
  const record=state.records.find(row=>row.kind===kind)
  const title='Production check '+kind+' '+i, id=kind+'-'+i
  const start=now+(i%365)*86400000+Math.floor(i/365)*1800000
  const stamp=new Date(start).toISOString()
  return {...record,id,title,...(kind==='event'?{start:stamp,end:new Date(start+1800000).toISOString()}:{due:stamp})}
})
state.records=[...rows('event',8000),...rows('task',1800),...rows('card',100),...rows('note',100)]
const worker=new FloatingWorker(), options={accountKey:'fixture',now,timeZone:'UTC',locale:'en'}
const post=worker.worker.postMessage.bind(worker.worker)
let message,version=1
worker.worker.postMessage=value=>{message=value;post(value)}
const readings={}
const children=new Map()
let previous=state
async function publish(name,next,init=false){
  const start=performance.now(),cpu=process.cpuUsage()
  const change=init?null:floatingChanges(previous,next)
  const requested=configs.filter(config=>floatingNeedsContent(change,children.get(config.page)||{},config.page))
  const diff=performance.now()-start
  message=undefined
  if(requested.length) {
    const views=await worker.run(next,requested,options,undefined,'project',++version,change?.delta && {...change.delta,baseVersion:version-1})
    for (const [i,view] of views.entries()) {
      assert.equal(view.state,'ready')
      children.set(view.page,{data:{config:requested[i],view}})
    }
  }
  const ms=performance.now()-start
  const usage=process.cpuUsage(cpu),cpuMs=(usage.user+usage.system)/1000
  const bytes=message ? serialize(message).length : 0
  previous=next
  ;(readings[name]??=[]).push({ms,diff,cpuMs,bytes,windows:requested.length})
}
try {
  await publish('start',state,true)
  for(let n=0;n<7;n++){
    const change=(i,value)=>{const copy=structuredClone(previous);copy.records[i].title=value+' '+n;return copy}
    await publish('event',change(0,'Check event'))
    await publish('task',change(8000,'Check task'))
    await publish('note',change(9900,'Check note'))
    await publish('upload status',{...previous,pendingNativeEdits:[{id:'p',status:n%2?'pending':'sending'}]})
  }
  for(const [name,runs] of Object.entries(readings)){
    const median=key=>runs.map(run=>run[key]).sort((a,b)=>a-b)[Math.floor(runs.length/2)]
    const averageCpu=runs.reduce((sum,row)=>sum+row.cpuMs,0)/runs.length
    console.log(name, {windows:median('windows'),bytes:median('bytes'),ms:+median('ms').toFixed(1),mainDiffMs:+median('diff').toFixed(1),meanProcessCpuMs:+averageCpu.toFixed(1)})
  }
} finally {worker.close()}

for(const scopeId of ['all','space-work']){
  const config={...configs[0],scopeId}
  const full=[],launch=[]
  const time=(read,durations)=>{
    const start=performance.now()
    const result=read(state,config,options)
    durations.push(performance.now()-start)
    assert.equal(result.ok,true)
    return result.collections
  }
  for(let n=0;n<11;n++)assert.deepEqual(time(widgetCaptureContext,launch),time(widgetPlannerContext,full))
  const median=times=>+times.sort((a,b)=>a-b)[5].toFixed(3)
  console.log('Calendar creation destinations',{scopeId,fullSelectionMs:median(full),launchMs:median(launch)})
}
