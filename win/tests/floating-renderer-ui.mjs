import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import path from 'node:path'
import {chromium} from 'playwright'
import {createServer} from 'vite'
import {plannerFixture} from '../../tests/fixtures.mjs'
import {floatingWindowConfig} from '@nextspace/core/floating-windows.mjs'
import {projectFloatingWindows} from '@nextspace/core/widgets.mjs'
import {setSubtaskParent} from '@nextspace/core/subtasks.mjs'

const root=path.resolve(import.meta.dirname,'../..')
const output=path.join(root,'.runtime/release54-windows-verification')
const instant=new Date(2026,6,6,11,45)
const state=plannerFixture(instant),today='2026-07-06',key='fixture'
for(const [id,color] of [['tasks-work','#66b89c'],['deck-work','#bb91d8'],['deck-gig','#ee9e67'],['deck-shared','#e187a9']])state.collections.find(collection=>collection.id===id).color=color
const due=state.records.find(row=>row.id==='task-today')
const parentCard=state.records.find(row=>row.id==='card-mine')
parentCard.start=today
parentCard.identity={source:'deck',key:'fixture-review-card'}
state.workspace=setSubtaskParent(state.workspace,state.records,'task-undated',parentCard.id)
state.records.push({...due,id:'task-approval',title:'Approval milestone',due:undefined})
state.workspace.relations.push({id:'approval-needs-references',type:'depends_on',fromId:'task-approval',toId:'task-undated'},
  {id:'notes-need-approval',type:'depends_on',fromId:due.id,toId:'task-approval'})
state.workspace.relations.push({id:'cut-after-notes',type:'depends_on',fromId:'card-mine',toId:due.id})
state.records.find(row=>row.id==='card-mine').stackId='stack-review'
state.workspace.relations.push({id:'rough-cut-booking',type:'scheduled_during',fromId:'card-mine',toId:'event-review'})
const server=await createServer({configFile:path.join(root,'win/vite.config.ts'),server:{host:'127.0.0.1',port:0,strictPort:false},logLevel:'error'})
const dataset=(page,options={},folded=[])=>{
  const config=floatingWindowConfig({title:'Production · '+page[0].toUpperCase()+page.slice(1),scopeId:'all',page,options:{theme:'dark',transparency:43,...options}},key)
  if(folded.length)config.collapsedListGroups=folded
  const [view]=projectFloatingWindows(state,[config],{accountKey:key,now:instant,locale:'en-GB',timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone})
  return {windowId:'fixture-'+page,view,config,glass:true,pinned:true,appearance:{mode:'system'}}
}
let browser
try {
  await mkdir(output,{recursive:true})
  await server.listen()
  browser=await chromium.launch({channel:'msedge',headless:true})
  const page=await browser.newPage({viewport:{width:920,height:560},timezoneId:Intl.DateTimeFormat().resolvedOptions().timeZone})
  await page.clock.install({time:instant})
  const errors=[]
  page.on('pageerror',err=>errors.push(err.message))
  const foldedGroups=new Set()
  await page.exposeFunction('foldListGroup',(id,folded)=>{
    if(folded)foldedGroups.add(id)
    else foldedGroups.delete(id)
    return dataset('list',{},[...foldedGroups])
  })
  await page.addInitScript(payload=>{
    let current=payload,listener
    window.updateFixture=value=>{current=value;listener?.(value)}
    window.intents=[]
    window.floatingView={read:async()=>current,subscribe:fn=>{listener=fn;return()=>{listener=undefined}},
      openInPlanner:async id=>window.intents.push(id),openDate:async date=>window.intents.push(date),
      openCapture:async(kind,generation)=>window.intents.push({kind,generation}),configure:async()=>window.intents.push('configure'),setPinned:async()=>{},close:async()=>{},
      setListGroupCollapsed:async(id,folded)=>window.updateFixture(await window.foldListGroup(id,folded))}
  },dataset('calendar'))
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/floating.html')
  // An artificial underlay makes opaque CSS regressions visible. Native desktop
  // composition is exercised separately in the Electron host fixture.
  await page.addStyleTag({content:'html { background: linear-gradient(119deg,#283345 0%, #29515e 35%,#34344d 63%,#535064 100%); }'})
  const readIntents=()=>page.evaluate(()=>window.intents)
  const show=payload=>page.evaluate(value=>window.updateFixture(value),payload)
  await page.locator('.calendar .booking').first().waitFor()
  for(const kind of ['card','task','event'])assert.ok(await page.locator('.cal-mark[data-kind="'+kind+'"]').count(),kind+' visible')
  const band=page.getByRole('button',{name:'Production days',exact:true})
  assert.equal(await band.evaluate(el=>el.style.gridColumn),'3 / 5','two days with exclusive end')
  await page.locator('.now-time').waitFor()
  await page.screenshot({path:path.join(output,'floating-calendar.png')})
  await page.getByRole('button',{name:'Zoom in'}).click()
  assert.equal(await page.locator('.dates button').count(),1)
  await page.locator('.dates button').click()
  assert.ok((await readIntents()).includes(today))
  await page.getByRole('button',{name:'New item'}).click()
  assert.deepEqual((await readIntents()).at(-1),{kind:'event',generation:dataset('calendar').config.generation})
  assert.equal(await page.getByRole('dialog',{name:'Create an item'}).count(),0)
  await page.getByRole('button',{name:'Configure window'}).click()
  assert.ok((await readIntents()).includes('configure'))

  await show(dataset('calendar',{calendarLayout:'month',dateRange:'month'}))
  assert.equal(await page.locator('.month-grid button').count(),42)
  await page.locator('.month-grid button[aria-pressed=true]').click()
  await page.locator('.itinerary-row').first().waitFor()
  await page.getByRole('button',{name:'Open day'}).click()
  assert.equal((await readIntents()).at(-1),today)
  await show(dataset('calendar',{calendarLayout:'agenda'}))
  await page.locator('.list .item').first().waitFor()
  assert.equal(await page.locator('.calendar .booking').count(),0)

  const timeline=dataset('timeline',{dateRange:'week'})
  await show(timeline)
  const work=id=>page.locator('.track').filter({has:page.getByRole('button',{name:id,exact:false}).first()})
  await page.locator('.track .work-label').first().waitFor()
  assert.equal(await page.locator('.work-label').getByText('Client review',{exact:true}).count(),0)
  assert.ok(await page.locator('.event-lanes button,.event-overflow button').count())
  assert.equal(await work('Collect reference material').locator('.bar,.milestone,.session').count(),0)
  assert.ok(await work('Collect reference material').evaluate(el=>el.classList.contains('child')),'explicit subtask is nested')
  assert.equal(await work('Prepare review notes').evaluate(el=>el.classList.contains('child')),false,'a prerequisite is independent')
  assert.equal(await work('Prepare review notes').locator('.milestone').count(),1)
  assert.equal(await work('Edit the opening sequence').locator('.bar').count(),1)
  assert.ok(await page.locator('.rail .session').count())
  const approval=work('Approval milestone')
  assert.equal(await approval.locator('.bar,.milestone,.session').count(),0)
  const directions=locator=>locator.locator('.relation-count').evaluateAll(nodes=>nodes.map(el=>[
    el.querySelector('svg')?.dataset.direction,el.textContent.trim(),el.title,el.getAttribute('aria-label')]))
  const incoming=['incoming','1','Incoming · 1 prerequisite','Incoming · 1 prerequisite']
  const outgoing=['outgoing','1','Outgoing · 1 dependent','Outgoing · 1 dependent']
  assert.deepEqual(await directions(approval),[incoming,outgoing])
  assert.deepEqual(await directions(work('Collect reference material')),[outgoing])
  assert.deepEqual(await directions(work('Edit the opening sequence')),[incoming])
  assert.notEqual(await approval.locator('.dependency-icon path').first().getAttribute('d'),await approval.locator('.dependency-icon path').last().getAttribute('d'))
  const edge=(from,to)=>page.locator(`.connector[data-from="${from}"][data-to="${to}"]`)
  await edge('task-undated','task-approval').waitFor()
  await edge('task-approval',due.id).waitFor()
  assert.equal(await page.locator('.arrows .row-anchor').count(),2)
  assert.ok(await edge('task-undated','task-approval').evaluate(svg=>svg.getTotalLength()>20))
  assert.equal(await page.locator('.axis-days span').count(),7)
  await page.screenshot({path:path.join(output,'floating-timeline.png')})
  const fold=page.getByRole('button',{name:'Collapse subtasks of '+parentCard.title,exact:true})
  const unfold=page.getByRole('button',{name:'Expand subtasks of '+parentCard.title,exact:true})
  await fold.focus();await page.keyboard.press('Space')
  await unfold.waitFor()
  assert.equal(await unfold.getAttribute('aria-expanded'),'false')
  assert.equal(await work('Collect reference material').count(),0)
  assert.equal(await edge('task-undated','task-approval').count(),0)
  await edge('task-approval',due.id).waitFor()
  await show(timeline);await unfold.waitFor()
  await show({...timeline,windowId:'second-timeline'});await fold.waitFor()
  await show(timeline);await unfold.waitFor()
  await page.reload();await show(timeline);await unfold.waitFor()
  await unfold.click();await edge('task-undated','task-approval').waitFor()
  await page.addStyleTag({content:'html { background: linear-gradient(119deg,#283345 0%, #29515e 35%,#34344d 63%,#535064 100%); }'})
  await page.getByRole('button',{name:'Zoom in'}).click()
  assert.equal(await page.locator('.axis-days span').count(),1)
  await show(timeline)
  assert.equal(await page.locator('.axis-days span').count(),1,'publication retains zoom')
  await page.getByRole('button',{name:'Show rows'}).click()
  await page.locator('.list .item').first().waitFor()
  await show(dataset('board',{boardMode:'native'}))
  await page.locator('.board .item').first().waitFor()
  assert.ok(await page.locator('.board h2').count()>1)
  assert.equal(await page.getByRole('heading',{name:/^Unmapped/}).count(),0)
  assert.ok(await page.locator('.board h2 small').count())
  await page.screenshot({path:path.join(output,'floating-board.png')})
  await page.setViewportSize({width:320,height:300})
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320)
  await page.getByRole('button',{name:'Configure window'}).click()
  const opaque={...dataset('list'),glass:false}
  await show(opaque)
  assert.equal(await page.locator('.float.glass').count(),0)
  const todayGroup=page.locator('.list section').filter({has:page.getByRole('button',{name:/^Today /})})
  const groupToggle=todayGroup.locator('h2 button')
  const originalCount=await groupToggle.textContent()
  await groupToggle.focus();await page.keyboard.press('Enter')
  await page.waitForFunction(()=>window.floatingView.read().then(p=>p.config.collapsedListGroups?.length===1))
  assert.equal(await groupToggle.getAttribute('aria-expanded'),'false')
  assert.equal(await groupToggle.textContent(),originalCount)
  assert.equal(await todayGroup.locator('.item').count(),0)
  assert.ok(await page.locator('.list .item').count())
  await groupToggle.click()
  await todayGroup.getByText('Prepare review notes',{exact:true}).waitFor()
  // Whole projection payloads are cloned over IPC. Unchanged groups should
  // retain keyboard focus while a different group updates or disappears.
  const peer=page.locator('.list .item').filter({hasNotText:due.title}).first()
  await peer.focus()
  const oldTitle=due.title
  due.title='Review the new cut'
  await show(dataset('list'))
  await todayGroup.getByText(due.title,{exact:true}).waitFor()
  assert.equal(await todayGroup.getByText(oldTitle,{exact:true}).count(),0)
  assert.equal(await peer.evaluate(node=>node===document.activeElement),true)
  await todayGroup.getByText(due.title,{exact:true}).click()
  assert.equal((await readIntents()).at(-1),due.id)
  const beforeDeletion=state.records
  state.records=beforeDeletion.filter(record=>record!==due)
  await show(dataset('list'))
  assert.equal(await page.getByText(due.title,{exact:true}).count(),0)
  state.records=beforeDeletion
  due.title=oldTitle
  due.priority=2
  await page.setViewportSize({width:920,height:560})
  const defaultMarker=page.getByRole('img',{name:'High Priority',exact:true})
  await show(dataset('list'))
  await defaultMarker.first().waitFor()
  assert.equal(await defaultMarker.first().locator('svg.priority-flag').count(),1)
  assert.equal(await defaultMarker.first().textContent(),'')
  for(const view of ['list','board','timeline','calendar']){
    await show(dataset(view,{showPriorityQuadrant:true,kinds:['task','card','event'],dateRange:'week'}))
    const marker=page.getByRole('img',{name:'Focus now',exact:true}).first()
    await marker.waitFor()
    assert.equal(await marker.getAttribute('title'),'Focus now',view)
    assert.equal(await marker.locator('rect').count(),4,view)
    assert.equal(await marker.locator('rect:not([fill="none"])').count(),1,view)
    assert.equal(await defaultMarker.count(),0,view)
  }
  assert.deepEqual(errors,[])
  console.log('Passed floating Calendar, work geometry, undated dependency arrows, persistent subtask and List group controls, chart controls, source status columns and responsive surface checks.')
} finally {await browser?.close();await server.close()}
