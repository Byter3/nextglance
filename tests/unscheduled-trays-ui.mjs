/** VIEW-15: actual shared UI, fictional account, no build or native/server writes. */
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import path from 'node:path'
import {chromium} from 'playwright'
import {createServer} from 'vite'
import {plannerFixture} from './fixtures.mjs'
import {selectScope} from './ui-navigation.mjs'
import {scopePreferenceStorageKey} from '@nextspace/core/scope-preferences.mjs'
const root=path.resolve(import.meta.dirname,'..'),artifacts=path.join(root,'.runtime/unscheduled-trays')
await mkdir(artifacts,{recursive:true})
const server=await createServer({configFile:path.join(root,'win/vite.config.ts'),server:{host:'127.0.0.1',port:0,strictPort:false},logLevel:'error'})
await server.listen();const origin=`http://127.0.0.1:${server.httpServer.address().port}`
let browser,page;const errors=[],checks=[]
try{
 browser=await chromium.launch({headless:true,channel:'msedge'})
 const context=await browser.newContext({viewport:{width:1600,height:980},hasTouch:true})
 page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message))
 const state=plannerFixture();state.workspace.planner.view='overview';state.storage.syncStatus='synced'
 state.workspace.relations.push({id:'tray-link',type:'depends_on',fromId:'task-undated',toId:'card-mine'})
 for(let index=0;index<2000;index++)state.records.push({id:`tray-task-${index}`,kind:'task',source:'tasks',title:`Fictional unscheduled ${index}`,collectionId:'tasks-work',collectionTitle:'Fixture tasks',readonly:false})
 const overviewKey=`nextspace.unscheduled-tray.v1:${scopePreferenceStorageKey(state.connection)}:all:overview`
 await page.addInitScript(key=>{
  if(localStorage.getItem(key)===null)localStorage.setItem(key,JSON.stringify({open:true,width:260,inline:false}))
 },overviewKey)
 await page.addInitScript(initial=>{
  const read=async()=>structuredClone(initial)
  window.workspaceApi={
   getState:read,refresh:read,syncWorkspace:read,openExternal:async()=>{},
   async readSavedCalendarWindow({scopeId,view,from,to}){
    if(!window.__exerciseSavedWindows)return null
    if(!Number.isFinite(from)||to<=from)throw Error('Invalid requested window')
    const slice=await read(),task=slice.records.find(record=>record.id==='task-undated')
    slice.records.unshift({...task,id:`saved-${scopeId}-${view}`,title:'A saved undated task'})
    return slice
   },
   readDeckAttachments:async()=>({attachments:[]}),readRelatedResources:async()=>({resources:[]}),
   saveWorkspace:async()=>{throw Error('Unexpected write')}
  }
 },state)
 await page.route('**/*',route=>route.request().url().startsWith(origin)||route.request().url().startsWith('data:')?route.continue():route.abort())
 await page.goto(origin,{waitUntil:'domcontentloaded',timeout:60000})
 const tray=()=>page.getByRole('complementary',{name:'Not scheduled',exact:true})
 const hideRows=()=>page.getByRole('checkbox',{name:'Hide unscheduled items in timeline',exact:true})
 const undatedRows=()=>page.locator('.timeline-row-label[data-record-id="task-undated"]')
 await tray().getByRole('button',{name:/Collect reference material/}).waitFor()
 assert.equal(await hideRows().isChecked(),false,'Older Overview geometry had no row choice')
 await undatedRows().waitFor()
 assert.equal(await page.locator('.overview-calendar-pane [data-record-id="task-undated"]').count(),0)
 await hideRows().check()
 await undatedRows().waitFor({state:'detached'})
 assert.ok(await tray().getByRole('button',{name:/Collect reference material/}).isVisible())
 await tray().getByRole('button',{name:/Collect reference material/}).hover()
 await page.locator('.timeline-row-label[data-record-id="card-mine"].hover-linked').waitFor()
 assert.ok(await page.locator('.overview-work-pane .timeline-scroll').evaluate(e=>e.clientHeight)>100)
 assert.ok(await page.locator('.overview-calendar-pane .calendar-times-scroll').evaluate(e=>e.clientHeight)>100)
 const resize=()=>page.getByRole('separator',{name:'Resize unscheduled sidebar',exact:true})
 const widthBefore=Number(await resize().getAttribute('aria-valuenow'))
 await resize().focus();await page.keyboard.press('ArrowLeft')
 assert.equal(Number(await resize().getAttribute('aria-valuenow')),widthBefore+20)
 const chartBefore=await page.locator('.overview-panels').evaluate(e=>e.clientWidth)
 await page.getByRole('button',{name:'Hide unscheduled sidebar',exact:true}).click()
 assert.equal(await tray().count(),0)
 assert.ok(await page.locator('.overview-panels').evaluate(e=>e.clientWidth)>chartBefore+200)
 await page.getByRole('button',{name:'Show unscheduled sidebar',exact:true}).click()
 checks.push('Overview shows undated work by default and hides its row independently of the tray, calendar and tray geometry')
 assert.equal(await page.locator('.unscheduled-item').count(),40,'Thousands of undated items render a bounded page')
 await page.getByRole('tab',{name:'List',exact:true}).click()
 const query=page.getByRole('textbox',{name:'Search this view',exact:true});if(!await query.isVisible())await page.locator('#page-options-toggle').click()
 await query.fill('Fictional unscheduled 1999')
 const closePageOptions=page.getByRole('button',{name:'Close page options',exact:true});if(await closePageOptions.isVisible())await closePageOptions.click()
 await page.locator('.list-table-row').filter({hasText:'Fictional unscheduled 1999'}).click()
 await page.getByRole('tab',{name:'Overview',exact:true}).click()
 await page.getByRole('complementary',{name:'Item details'}).locator('.selected-item-jump').getByRole('button',{name:'Jump to Fictional unscheduled 1999',exact:true}).click()
 await tray().locator('[data-record-id="tray-task-1999"]').waitFor()
 assert.ok(await page.locator('.unscheduled-item').count()<=40,'Far-down Jump to does not mount preceding thousands of items')
 await page.getByRole('button',{name:'Close item details',exact:true}).click()
 const previous=page.getByRole('navigation',{name:'Unscheduled item pages'}).getByRole('button',{name:'Previous',exact:true});await previous.focus();await page.keyboard.press('Enter')
 assert.equal(await page.locator('.unscheduled-item').count(),40)
 assert.equal(await page.evaluate(()=>document.activeElement?.classList.contains('unscheduled-item')),true,'Keyboard paging restores row focus')
 checks.push('Two thousand undated items keep at most40 rendered rows during far-down Jump to and keyboard paging')
 await page.getByRole('tab',{name:'Timeline',exact:true}).click()
 await tray().waitFor()
 assert.equal(await hideRows().isChecked(),false)
 assert.ok(await undatedRows().count()>0)
 async function timelineGeometry(){
  return page.locator('.workspace-body>.timeline-view').evaluate(root=>{
   const rect=el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom}}
   return {direction:getComputedStyle(root).flexDirection,overlay:root.classList.contains('tray-overlay'),root:rect(root),content:rect(root.querySelector('.unscheduled-content')),tray:rect(root.querySelector('.unscheduled-tray-v15')),viewport:{width:innerWidth,height:innerHeight}}
  })
 }
 for(const viewport of [{width:1600,height:980},{width:1180,height:720},{width:390,height:844},{width:844,height:390}]){
  await page.setViewportSize(viewport)
  await page.waitForFunction(()=>{const root=document.querySelector('.workspace-body>.timeline-view');return root&&root.classList.contains('tray-overlay')===(root.clientWidth<760)})
  const g=await timelineGeometry()
  assert.equal(g.direction,'row','Timeline wrapper must not stack its aside below the chart')
  assert.ok(Math.abs(g.tray.y-g.content.y)<2,'Sidebar starts beside chart at the same top edge')
  assert.ok(g.tray.bottom<=g.root.bottom+2&&g.root.bottom<=g.viewport.height+2,'Sidebar stays bounded vertically')
  assert.ok(g.tray.right<=g.root.right+2&&g.root.right<=g.viewport.width+2,'Sidebar stays bounded horizontally')
  assert.ok(g.content.height>100&&g.tray.height>100,'Timeline and sidebar remain usable')
  if(!g.overlay)assert.ok(g.tray.x>=g.content.right-2,'Wide sidebar is to the right, not below or on top of chart')
  await hideRows().check()
  assert.equal(await undatedRows().count(),0)
  assert.ok(await tray().isVisible(),'Filtering chart rows never hides the sidebar')
  await hideRows().uncheck()
  assert.ok(await undatedRows().count()>0)
 }
 await page.setViewportSize({width:1600,height:980})
 await hideRows().check()
 await page.getByRole('button',{name:'Hide unscheduled sidebar',exact:true}).click()
 assert.equal(await tray().count(),0)
 assert.equal(await undatedRows().count(),0,'Hiding sidebar preserves the row filter')
 await page.getByRole('button',{name:'Show unscheduled sidebar',exact:true}).click()
 assert.ok(await hideRows().isChecked(),'Reopening sidebar preserves the row filter')
 await hideRows().focus();await page.keyboard.press('Space')
 assert.equal(await hideRows().isChecked(),false)
 assert.ok(await undatedRows().count()>0)
 assert.ok(await tray().isVisible(),'Keyboard checkbox changes do not close sidebar')
 await hideRows().check()
 await resize().focus();await page.keyboard.press('ArrowLeft')
 await page.screenshot({path:path.join(artifacts,'timeline-side-by-side.png')})
 await page.getByRole('button',{name:'Hide unscheduled sidebar',exact:true}).click()
 checks.push('Timeline sidebar is beside content at desktop/tablet/phone/landscape sizes; checkbox filters rows independently with mouse and keyboard')
 await page.getByRole('tab',{name:'Calendar',exact:true}).click()
 await tray().waitFor()
 await page.getByRole('button',{name:'Hide unscheduled sidebar',exact:true}).click()
 assert.equal(await tray().count(),0)
 await page.getByRole('button',{name:'Show unscheduled sidebar',exact:true}).click()
 await page.setViewportSize({width:580,height:880})
 await page.waitForFunction(()=>document.querySelector('.unscheduled-layout.tray-visible')?.classList.contains('tray-overlay'))
 const handle=await resize().boundingBox(),beforeTouch=Number(await resize().getAttribute('aria-valuenow'))
 const cdp=await context.newCDPSession(page),point={x:handle.x+handle.width/2,y:handle.y+handle.height/2}
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]})
 await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:point.x-60,y:point.y}]})
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
 assert.ok(Number(await resize().getAttribute('aria-valuenow'))>=beforeTouch+50)
 assert.ok((await tray().boundingBox()).width<580)
 await page.screenshot({path:path.join(artifacts,'phone-tray.png')})
 await page.getByRole('button',{name:'Hide unscheduled sidebar',exact:true}).click()
 assert.ok(await page.locator('.calendar-times-scroll').evaluate(e=>e.clientWidth)>500)
 checks.push('Calendar narrow overlay is bounded, responds to real touch resize, and hides without leaving reserved space')
 await page.setViewportSize({width:1600,height:980})
 const mode=page.getByRole('combobox',{name:'Calendar view',exact:true})
 if(!await mode.isVisible())await page.locator('#page-options-toggle').click()
 await mode.selectOption('month')
 const closeOptions=page.getByRole('button',{name:'Close page options',exact:true});if(await closeOptions.isVisible())await closeOptions.click()
 await page.locator('.month-calendar .month-scroll').waitFor()
 assert.equal(await tray().count(),0,'Month preserves Calendar hidden tray preference')
 await page.getByRole('button',{name:'Show unscheduled sidebar',exact:true}).click()
 assert.equal(Number(await resize().getAttribute('aria-valuenow')),beforeTouch+60,'Month shares Calendar width')
 assert.ok(await page.locator('.month-scroll').evaluate(e=>e.clientWidth)>500)
 const savedWidth=Number(await resize().getAttribute('aria-valuenow'))
 await page.reload({waitUntil:'domcontentloaded'})
 await page.getByRole('tab',{name:'Overview',exact:true}).click()
 await tray().waitFor()
 assert.equal(Number(await resize().getAttribute('aria-valuenow')),280,'Overview restores its independent per-page width')
 assert.ok(await hideRows().isChecked(),'Explicit Overview row choice survives a restart')
 await page.getByRole('tab',{name:'Calendar',exact:true}).click()
 await tray().waitFor()
 assert.equal(Number(await resize().getAttribute('aria-valuenow')),savedWidth,'Calendar presentation survives app reload')
 checks.push('Month uses the same tray and Calendar presentation survives remount/reload independently of Overview')
 await page.getByRole('tab',{name:'Timeline',exact:true}).click()
 assert.equal(await tray().count(),0,'Timeline restores its hidden sidebar choice after reload')
 assert.equal(await undatedRows().count(),0,'Timeline restores its row filter independently')
 await page.getByRole('button',{name:'Show unscheduled sidebar',exact:true}).click()
 assert.ok(await hideRows().isChecked())
 assert.equal(Number(await resize().getAttribute('aria-valuenow')),280,'Existing local width/inline choices remain readable')
 await page.getByRole('tab',{name:'Calendar',exact:true}).click()

 for(const viewport of [{width:1600,height:980},{width:390,height:844}]){
  await page.setViewportSize(viewport)
  const search=page.getByRole('textbox',{name:'Search this view',exact:true})
  if(!await search.isVisible())await page.locator('#page-options-toggle').click()
  await search.fill('Client review')
  const close=page.getByRole('button',{name:'Close page options',exact:true});if(await close.isVisible())await close.click()
  await tray().waitFor({state:'hidden'})
  assert.equal(await page.locator('.unscheduled-reopen').count(),0,'No empty tray reopen control should cover content')
  assert.ok(await page.locator('.month-layout').evaluate(el=>Math.abs(el.clientWidth-el.querySelector('.unscheduled-content').clientWidth)<2),'An empty tray reserves no width on desktop or phone')
  if(!await search.isVisible())await page.locator('#page-options-toggle').click()
  await search.fill('')
  if(await close.isVisible())await close.click()
  await tray().waitFor()
  assert.equal(Number(await resize().getAttribute('aria-valuenow')),savedWidth,'Matching items restore saved tray size/visibility')
 }
 checks.push('Empty filtered trays leave all content width available on desktop and phone, then restore saved presentation when records return')
 await page.setViewportSize({width:1600,height:980})
 await page.evaluate(()=>{window.__exerciseSavedWindows=true})
 await selectScope(page,'Freelance',{kind:'space'})
 for(const view of ['Overview','Timeline']){
  await page.getByRole('tab',{name:view,exact:true}).click()
  const sliceRow=page.locator(`.timeline-row-label[data-record-id="saved-space-work-${view.toLowerCase()}"]`)
  await sliceRow.waitFor()
  await undatedRows().waitFor()
  assert.equal(await hideRows().isChecked(),false,`A named Space has an independent default on ${view}`)
  await hideRows().check()
  await undatedRows().waitFor({state:'detached'})
  await sliceRow.waitFor({state:'detached'})
  assert.ok(await tray().getByRole('button',{name:/Collect reference material/}).isVisible())
  await hideRows().uncheck()
  await undatedRows().waitFor()
 }
 await selectScope(page,'My overview')
 for(const view of ['Overview','Timeline']){
  await page.getByRole('tab',{name:view,exact:true}).click()
  assert.ok(await hideRows().isChecked(),`Switching Space preserves the original ${view} row choice`)
  await hideRows().uncheck()
  await undatedRows().waitFor()
  await page.locator(`.timeline-row-label[data-record-id="saved-all-${view.toLowerCase()}"]`).waitFor()
 }
 checks.push('Scoped date-window replies admit undated rows in both work timelines in My overview and a named Space')
 assert.deepEqual(errors,[])
 console.log(JSON.stringify({result:'PASS',checks},null,2))
}catch(error){await page?.screenshot({path:path.join(artifacts,'failure.png')}).catch(()=>{});throw error}
finally{await browser?.close();await server.close()}
