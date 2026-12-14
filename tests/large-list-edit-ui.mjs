/** Measure a real Vue List update excluding network and serialization. */
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {plannerFixture} from './fixtures.mjs'

const browser=await chromium.launch({channel:'msedge',headless:true})
try{
  const page=await browser.newPage({viewport:{width:1540,height:920},timezoneId:'UTC'})
  const errors=[]
  page.on('pageerror',err=>errors.push(err.message))
  const state=plannerFixture()
  state.workspace.planner.view='list'
  await page.addInitScript(saved=>{
    const now=Date.now(),date=i=>new Date(now+i*3600000).toISOString()
    const task=saved.records.find(r=>r.kind==='task')
    const event=saved.records.find(r=>r.kind==='event')
    saved.records=Array.from({length:10000},(_,i)=>({
      ...(i<2000?{...task,due:date(i)}:{...event,start:date(i),end:date(i+1)}),id:'row-'+i,title:'Item '+i
    }))
    saved.workspace.identities=saved.records.map(({id,source})=>({id,source,key:id}))
    saved.workspace.relations=[]
    saved.workspace.plans=[]
    window.workspaceApi={getState:async()=>structuredClone(saved),subscribe:fn=>{window.publishList=fn;return ()=>{}},
      saveWorkspace:async workspace=>({workspace,revision:++saved.revision,storage:saved.storage})}
    window.measure=async i=>{
      const title='Revised item '+i
      saved.records[0]={...saved.records[0],title,etag:'v'+i}
      const next=structuredClone(saved)
      const list=document.querySelector('.list-table-row').parentElement
      const wait=new Promise(resolve=>{
        const observer=new MutationObserver(()=>{
          if(!list.querySelector('.list-table-row')?.textContent.includes(title))return
          observer.disconnect()
          list.getBoundingClientRect()
          resolve(performance.now())
        })
        observer.observe(list,{childList:true,subtree:true,characterData:true})
      })
      const start=performance.now()
      window.publishList(next)
      return (await wait)-start
    }
  },state)
  await page.goto(process.env.NEXTSPACE_TEST_URL||'http://127.0.0.1:5173/')
  await page.getByRole('tab',{name:'List',exact:true}).click()
  await page.locator('.list-table-row').first().waitFor()
  const profiler=process.env.PROFILE_LIST?await page.context().newCDPSession(page):undefined
  if(profiler){await profiler.send('Profiler.enable');await profiler.send('Profiler.start')}
  const samples=[]
  for(let i=0;i<11;i++){
    const ms=await page.evaluate(i=>Promise.race([window.measure(i),new Promise(resolve=>setTimeout(()=>resolve(-1),4000))]),i)
    assert.ok(ms>=0,'A published change should appear in List')
    if(i>1)samples.push(ms)
  }
  console.log('10,000 rows, one changed title, receipt to layout, median of nine',samples.sort((a,b)=>a-b)[4].toFixed(1),'ms')
  if(profiler){
    const {profile}=await profiler.send('Profiler.stop')
    const cost=new Map()
    for(const node of profile.nodes){
      const label=node.callFrame.url.split('/').pop().split('?')[0]+' '+node.callFrame.functionName+' '+node.callFrame.lineNumber
      cost.set(label,(cost.get(label)||0)+(node.hitCount||0))
    }
    console.table([...cost.entries()].sort((a,b)=>b[1]-a[1]).slice(0,20))
  }
  assert.deepEqual(errors,[])
}finally{await browser.close()}
