// Isolated renderer timing. Wait for Vue's DOM commit and force layout, excluding
// IPC transport, worker projection, frame scheduling, OS composition and paint.
import assert from 'node:assert/strict'
import path from 'node:path'
import {chromium} from 'playwright'
import {createServer} from 'vite'
import {plannerFixture} from '../../tests/fixtures.mjs'
import {floatingWindowConfig} from '@nextspace/core/floating-windows.mjs'
import {projectFloatingWindows} from '@nextspace/core/widgets.mjs'

const root=path.resolve(import.meta.dirname,'../..')
const now=Date.parse('2026-03-16T08:00:00Z'),state=plannerFixture(new Date(now))
const task=state.records.find(row=>row.kind==='task')
const event=state.records.find(row=>row.kind==='event')
state.records=Array.from({length:400},(_,i)=>({...task,id:'task-'+i,title:'Review brief '+i,due:'2026-03-16'}))
for(let i=0;i<80;i++) {
  const start=now+(i%7)*86400000+Math.floor(i/7)*3600000
  state.records.push({...event,id:'event-'+i,title:'Meeting '+i,start:new Date(start).toISOString(),end:new Date(start+3000000).toISOString()})
}
const configs=['list','calendar'].map(page=>floatingWindowConfig({title:'Example',scopeId:'all',page,options:{
  assignment:'all',kinds:[page==='calendar'?'event':'task'],dateRange:'week',calendarLayout:'week'
}},'fixture'))
const views=projectFloatingWindows(state,configs,{accountKey:'fixture',now,timeZone:'UTC'})
// A single long group and many short ones exercise different Vue patch paths.
const grouped={...configs[0],dateRange:'all'}
const dated=state.records.filter(row=>row.kind==='task').map((row,i)=>({
  ...row,due:new Date(now+Math.floor(i/4)*86400000).toISOString().slice(0,10)
}))
configs.push(grouped)
views.push(...projectFloatingWindows({...state,records:dated},[grouped],{accountKey:'fixture',now,timeZone:'UTC'}))
const server=await createServer({configFile:path.join(root,'win/vite.config.ts'),server:{host:'127.0.0.1',port:0,strictPort:false},logLevel:'error'})
let browser
try {
  await server.listen()
  browser=await chromium.launch({channel:'msedge',headless:true})
  const page=await browser.newPage({viewport:{width:920,height:560},timezoneId:'UTC'})
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.addInitScript(()=>{
    window.floatingView={read:async()=>new Promise(()=>{}),subscribe:fn=>{window.publish=fn;return ()=>{}}}
  })
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/floating.html')
  await page.waitForFunction(()=>window.publish!==undefined)
  for(const [index,view] of views.entries()) {
    const data={windowId:'bench',view,config:configs[index],pinned:true,glass:true,appearance:{mode:'dark'}}
    const result=await page.evaluate(async data=>{
      window.publish(data)
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
      const selector=data.view.page==='calendar'?'.booking':'.list .item'
      const samples=[]
      for(let i=0;i<18;i++) {
        const change=structuredClone(data)
        const row=change.view.calendarGrid?.timed[0]??change.view.rows.filter(row=>row.type==='item').at(i%2?-1:0)
        row.title='Edited '+i
        const start=performance.now()
        window.publish(change)
        await Promise.resolve()
        document.querySelector('.content').getBoundingClientRect()
        const elapsed=performance.now()-start
        if(!document.querySelector('.content').textContent.includes(row.title))throw Error('Missing edited row')
        if(i>2)samples.push(elapsed)
      }
      return {elements:document.querySelectorAll(selector).length,groups:document.querySelectorAll('.list .panel').length,medianMs:samples.sort((a,b)=>a-b)[7]}
    },data)
    assert.ok(result.elements>40)
    if(configs[index]===grouped)assert.equal(result.groups,100)
    console.log(view.page,result)
  }
  assert.deepEqual(errors,[])
} finally {await browser?.close();await server.close()}
