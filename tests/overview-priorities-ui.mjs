/** Run production Vue entry points and host CSS, substituting only the account data ports. */
import assert from 'node:assert/strict'
import path from 'node:path'
import {chromium} from 'playwright'
import {createServer} from 'vite'
import vue from '@vitejs/plugin-vue'
import {plannerFixture} from './fixtures.mjs'
import {openNavigation} from './ui-navigation.mjs'

const root=path.resolve(import.meta.dirname,'..')
const now=new Date('2026-03-10T09:00:00Z')
const fixture=plannerFixture(now)
const get=id=>fixture.records.find(row=>row.id===id)
const task=get('task-today'),card=get('card-mine'),event=get('event-review')
task.etag='"fixture-v1"'
const work=Array.from({length:27},(_,index)=>({...task,id:'review-'+index,title:'Review batch '+(index+1),
  priority:3,due:'2026-03-10T15:00:00Z'}))
const target=work[18]
const approval={...task,id:'approval',title:'Approve storyboard',due:undefined,readonly:true}
const future={...card,title:'Prepare next stage',tags:['High Priority'],tagDetails:[{id:'42',title:'High Priority',color:'#0082c9'}],due:'2026-03-11T21:00:00Z'}
const boundary={...task,id:'boundary',title:'Deadline approaching',due:'2026-03-11T09:05:00Z'}
const readOnlyList={...task,id:'readonly-list-task',title:'Shared deliverable',collectionId:'tasks-personal',due:undefined}
fixture.collections.find(collection=>collection.id==='tasks-personal').readonly=true
Object.assign(event,{title:'Pencil review',tags:['High Priority'],start:'2026-03-10T14:00:00Z',end:'2026-03-10T15:00:00Z'})
fixture.records=[...work,approval,readOnlyList,boundary,future,event,{...event,id:'later-booking',title:'Later booking',start:'2026-03-11T11:00:00Z',end:'2026-03-11T12:00:00Z'},
  {...task,id:'closed-review',title:'Finished batch',priority:1,completed:true}]
fixture.workspace.planner.scopeId='all'
fixture.nativeOperations=['updateRecordAppearance','createLinkedEvent']
fixture.nativeWriteSources=['tasks','deck','calendar']
fixture.workspace.plans=[]
fixture.workspace.relations=[
  {id:'child',type:'subtask_of',fromId:boundary.id,toId:future.id},
  {id:'approval-first',type:'depends_on',fromId:target.id,toId:approval.id},
  {id:'next-stage',type:'depends_on',fromId:future.id,toId:target.id},
  {id:'shared-approval',type:'depends_on',fromId:readOnlyList.id,toId:approval.id},
  {id:'shared-work',type:'depends_on',fromId:readOnlyList.id,toId:target.id},
  {id:'booking-later',type:'scheduled_during',fromId:target.id,toId:'later-booking'},
  {id:'booking-next',type:'scheduled_during',fromId:event.id,toId:target.id},
]

async function serve(host){
  const directory=path.join(root,host)
  const stub='\0priority-fixture-port'
  const fixturePort={name:'isolated-overview-priorities',enforce:'pre',
    resolveId(id,importer){
      if(importer?.endsWith('/src/main.ts')&&((host==='android'&&id==='./adapter')||(host==='web'&&id==='./session-controller.mjs')))return stub
    },
    load(id){
      if(id===stub)return host==='android'?'export const createAndroidApi=()=>window.workspaceApi':
        "export {WEB_NATIVE_OPERATIONS} from '/src/session-controller.mjs'; export const createWebController=()=>window.workspaceApi"
    },
    configureServer(server){
      if(host==='web')server.middlewares.use('/fixture',(_,res)=>{
        res.setHeader('content-type','text/html')
        res.end('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>html,body{height:100%;margin:0}</style><main id="nextglance-root"></main><script type="module" src="/src/main.ts"></script>')
      })
    }}
  // The Android development bridge is for signing in to real accounts. This
  // fixture only needs Vue and the production Android entry, styles and capabilities.
  const server=await createServer({root:directory,configFile:host==='android'?false:path.join(directory,'vite.config.ts'),
    resolve:{dedupe:['vue']},plugins:host==='android'?[fixturePort,vue()]:[fixturePort],
    server:{host:'127.0.0.1',port:0,strictPort:false},logLevel:'error'})
  await server.listen()
  return {server,url:'http://127.0.0.1:'+server.httpServer.address().port+(host==='web'?'/fixture':'/')}
}

function installFixture(initial){
  let state=structuredClone(initial)
  const read=async()=>structuredClone(state)
  window.priorityNativeWrites=[]
  const noop=()=>{}
  window.workspaceApi={getState:read,refresh:read,subscribe:()=>noop,subscribeHost:()=>noop,
    isNative:false,getHostState:()=>({phase:'ready',plannerReady:true}),dispose:noop,setOnline:noop,
    saveWorkspace:async workspace=>{state.workspace=structuredClone(workspace);state.revision++;return {workspace,revision:state.revision,storage:state.storage}},
    setPriorityUrgencyHours:async hours=>{state.priorityUrgencyHours=hours;sessionStorage.setItem('test-hours',String(hours))},
    updateRecordAppearance:async input=>{
      window.priorityNativeWrites.push(structuredClone(input))
      const record=state.records.find(row=>row.id==='boundary')
      if(input.id!==record.id||input.etag!==record.etag)throw Error('Unexpected item or stale fixture version')
      const response=input.highPriority?{priority:1,tags:['High Priority'],etag:'"fixture-v2"'}:{priority:0,tags:[],etag:'"fixture-v3"'}
      Object.assign(record,response)
      return read()
    },
    createLinkedEvent:async()=>{throw Error('This fixture opens the composer only')},
  }
  const hours=sessionStorage.getItem('test-hours')
  if(hours!==null)state.priorityUrgencyHours=Number(hours)
}

async function exerciseTimelineColumns(page,context,host){
  const split=page.locator('.overview-split')
  const header=split.locator('.timeline-head-name')
  const columns=host==='android'?['Tasks & cards']:['Tasks & cards','Status','Due']
  const separators=header.getByRole('separator')
  const visibleWidths=()=>header.locator(':scope > span:visible').evaluateAll(cells=>cells.map(cell=>cell.getBoundingClientRect().width))
  const rowIds=()=>split.locator('.timeline-row-label').evaluateAll(rows=>rows.map(row=>row.dataset.recordId))
  const hideTray=split.getByRole('button',{name:'Hide unscheduled sidebar'})
  if(host==='android'&&await hideTray.isVisible())await hideTray.click()
  await split.locator('.timeline-row-label').first().waitFor()
  const initialIds=await rowIds()
  assert.ok(initialIds.length>0)
  await separators.first().waitFor()
  assert.equal(await separators.count(),columns.length)

  for(const [index,column] of columns.entries()){
    const handle=header.getByRole('separator',{name:'Resize '+column+' column',exact:true})
    assert.equal(await handle.getAttribute('aria-orientation'),'vertical')
    const before=await visibleWidths()
    const {x,y,width,height}=await handle.boundingBox()
    const start={x:x+width/2,y:y+height/2}
    if(host==='android'){
      assert.ok(await handle.evaluate((el,p)=>el.contains(document.elementFromPoint(p.x,p.y)),start),'The touch target is exposed')
      const session=await context.newCDPSession(page)
      try{
        await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[start]})
        await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:start.x+24,y:start.y}]})
        await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
      }finally{await session.detach()}
    }else{
      await page.mouse.move(start.x,start.y)
      await page.mouse.down()
      await page.mouse.move(start.x+24,start.y,{steps:4})
      await page.mouse.up()
    }
    const dragged=await visibleWidths()
    for(let i=0;i<columns.length;i++){
      assert.ok(Math.abs(dragged[i]-before[i]-(i===index?24:0))<2,host+' drag '+column+' — '+before+' to '+dragged)
    }
    await handle.press('ArrowLeft')
    const keyed=await visibleWidths()
    assert.ok(keyed[index]<dragged[index],column+' can be narrowed with the keyboard')
    await handle.press('ArrowRight')
    assert.deepEqual(await visibleWidths(),dragged)
    const edges=await split.evaluate(el=>{
      const rightEdges=container=>Array.from(container.children).filter(cell=>cell.getBoundingClientRect().width>0).map(cell=>cell.getBoundingClientRect().right)
      const headings=Array.from(el.querySelectorAll('.timeline-days>div'))
      const days=Array.from(el.querySelectorAll('.calendar-day-track'))
      return {
        columns:rightEdges(el.querySelector('.timeline-head-name')),
        row:rightEdges(el.querySelector('.timeline-row-label')),
        dates:headings.map((heading,i)=>{
          const a=heading.getBoundingClientRect(),b=days[i].getBoundingClientRect()
          return Math.max(Math.abs(a.left-b.left),Math.abs(a.right-b.right))
        }),
      }
    })
    assert.equal(edges.row.length,edges.columns.length)
    assert.ok(edges.row.every((edge,i)=>Math.abs(edge-edges.columns[i])<2),'Header and row boundaries match after resizing '+column)
    assert.ok(edges.dates.length&&edges.dates.every(delta=>delta<2),'Calendar and Timeline dates align after resizing '+column)
  }
  assert.deepEqual(await rowIds(),initialIds)
  const expanded=await visibleWidths()
  await header.getByRole('button',{name:'Collapse work list'}).click()
  assert.equal(await separators.count(),0)
  await header.getByRole('button',{name:'Expand work list'}).click()
  assert.deepEqual(await visibleWidths(),expanded)
  if(host==='win'){
    await page.reload()
    await header.getByRole('separator',{name:'Resize Due column'}).waitFor()
    assert.deepEqual(await visibleWidths(),expanded,'The saved layout survives reopening')
    await page.getByRole('tab',{name:'Timeline',exact:true}).click()
    const standalone=page.getByRole('separator',{name:'Resize Status column',exact:true})
    await standalone.waitFor()
    const oldWidth=Number(await standalone.getAttribute('aria-valuenow'))
    assert.ok(oldWidth>0)
    await standalone.press('ArrowRight')
    assert.ok(Number(await standalone.getAttribute('aria-valuenow'))>oldWidth)
    await page.getByRole('tab',{name:'Overview',exact:true}).click()
    await header.getByRole('separator',{name:'Resize Due column'}).waitFor()
  }
}

async function exercise(browser,host,width,height){
  const {server,url}=await serve(host)
  const context=await browser.newContext({viewport:{width,height},hasTouch:host==='android',timezoneId:'UTC',locale:'en-GB'})
  try{
    await context.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort())
    const page=await context.newPage()
    page.setDefaultTimeout(7500)
    page.setDefaultNavigationTimeout(45000)
    const errors=[]
    page.on('pageerror',err=>{errors.push(err.message);console.error(host,err.message)})
    await page.clock.install({time:now})
    await page.addInitScript(installFixture,fixture)
    await page.goto(url)
    const button=(name,within=page)=>within.getByRole('button',{name,exact:true})
    const matrix=page.getByRole('region',{name:'Priorities',exact:true})
    const group=name=>matrix.getByRole('region',{name,exact:true})
    const tile=id=>matrix.locator('.priority-tile[data-record-id="'+id+'"]')
    const inspect=page.getByRole('complementary',{name:'Item details',exact:true})
    const open=()=>button('Priorities').click()
    const close=()=>button('Close item details').click()
    const hoursField={name:'Urgency window in hours',exact:true}
    async function readHours(){
      const drawer=await openNavigation(page)
      const value=await drawer.getByRole('spinbutton',hoursField).inputValue()
      await button('Close navigation',drawer).click()
      return value
    }
    async function changeHours(value){
      const drawer=await openNavigation(page)
      const input=drawer.getByRole('spinbutton',hoursField)
      await input.fill(String(value))
      await input.press('Enter')
      await page.waitForFunction(v=>window.workspaceApi.getState().then(s=>s.priorityUrgencyHours===v),value)
      await button('Close navigation',drawer).click()
    }
    async function selectScope(name){
      const drawer=await openNavigation(page)
      const destination=name==='My overview'?drawer.locator('.sidebar-main'):drawer.locator('.space-nav').filter({has:page.getByText(name,{exact:true})})
      await destination.click()
      // Narrow layouts show the current Space in the page selector instead of the desktop heading.
      await page.waitForFunction(expected=>document.querySelector('.topbar-scope')?.textContent.trim()===expected,name)
    }
    // The Android fixture compiles its production entry on demand before the first screen.
    await page.locator('.overview-split').waitFor({timeout:45000})
    assert.equal(await button('Timeline / Calendar').getAttribute('aria-pressed'),'true',host)
    await exerciseTimelineColumns(page,context,host)
    await open()
    await matrix.waitFor()
    assert.equal(await matrix.getByRole('spinbutton',hoursField).count(),0)
    assert.equal(await readHours(),'48')
    assert.equal(await group('Focus now').locator('.group-count').textContent(),'28')
    assert.equal(await group('Focus now').locator('.priority-tile').count(),12)
    const material=await matrix.evaluate(el=>{
      const root=document.querySelector('#nextglance-root')||document.documentElement
      const board=document.createElement('section')
      board.className='board-column'
      board.hidden=true
      el.append(board)
      const color=element=>getComputedStyle(element).backgroundColor
      const sample=()=>({
        board:color(board),groups:[...el.querySelectorAll('.priority-group')].map(color),
        card:color(el.querySelector('.priority-tile'))
      })
      const previous=root.getAttribute('data-high-contrast')
      const web=root.id==='nextglance-root'
      // The installed app inherits its transparency from Nextcloud's theme.
      if(web)root.style.setProperty('--color-main-background-translucent','rgba(255,255,255,0.38)')
      const normal=sample()
      root.dataset.highContrast='true'
      if(web)root.style.removeProperty('--color-main-background-translucent')
      const contrast=sample()
      if(previous===null)root.removeAttribute('data-high-contrast')
      else root.dataset.highContrast=previous
      board.remove()
      return {normal,contrast}
    })
    for(const mode of Object.values(material)){
      assert.deepEqual(mode.groups,Array(4).fill(mode.board))
      assert.doesNotMatch(mode.card,/rgba\(|\//)
    }
    assert.match(material.normal.board,/rgba\(|\//)
    assert.doesNotMatch(material.contrast.board,/rgba\(|\//)
    assert.equal(await tile('closed-review').count(),0)
    assert.equal(await matrix.locator('.priority-tile .priority-marker').count(),0)
    const position=async locator=>locator.evaluate(el=>({left:el.getBoundingClientRect().left,top:el.getBoundingClientRect().top}))
    const focusPos=await position(group('Focus now')),laterPos=await position(group('Important'))
    if(width>850)assert.ok((await position(matrix.locator('.matrix-agenda'))).left>laterPos.left)
    if(width>540)assert.ok(laterPos.left>focusPos.left)
    else assert.ok(laterPos.top>focusPos.top)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))

    const priorityDot=inspect.locator('.appearance-tag').filter({hasText:'High Priority'}).locator('i')
    const assertRed=async dot=>assert.equal(await dot.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(215, 74, 74)')
    await changeHours(24)
    await group('Important').getByText(future.title,{exact:true}).waitFor()
    await tile(future.id).locator('.board-card-main').click()
    await assertRed(priorityDot)
    await close()
    assert.equal(await group('Focus now').locator('.group-count').textContent(),'27')
    await changeHours(48)
    assert.equal(await group('Important').locator('.priority-tile').count(),0)
    const search=page.getByRole('textbox',{name:'Search this view'})
    if(host==='win'){
      await search.fill('Review batch')
      await page.waitForFunction(()=>document.querySelector('.priority-group .group-count').textContent==='27')
    }
    await button('Next Focus now page').click()
    const scroller=group('Focus now').locator('.priority-tiles')
    const action=button('Waiting for '+approval.title,tile(target.id))
    await action.scrollIntoViewIfNeeded()
    const before=await scroller.evaluate(el=>el.scrollTop)
    assert.ok(before>0,'The selected item is below the first screen')
    assert.equal(await tile(target.id).getByText(event.title,{exact:false}).count(),1)
    assert.equal(await tile(target.id).getByText('Later booking',{exact:false}).count(),0)
    for (const [label,direction,peer] of [
      ['Waiting for '+approval.title,'incoming',approval],
      ['Unblocks '+future.title,'outgoing',future],
      ['Needed by '+readOnlyList.title,'outgoing',readOnlyList],
    ]) {
      const link=button(label,tile(target.id))
      assert.equal(await link.getAttribute('title'),label)
      assert.equal((await link.innerText()).trim(),peer.title)
      assert.equal(await link.locator('svg.dependency-icon[data-direction="'+direction+'"]').count(),1)
    }
    await action.click()
    await inspect.getByRole('heading',{name:approval.title,exact:true}).waitFor()
    assert.ok(await button('High priority',inspect).isDisabled(),'Read-only task')
    await button('Back to previous item').click()
    await inspect.getByRole('heading',{name:target.title,exact:true}).waitFor()
    const appearance=inspect.getByRole('region',{name:'Item color and tags'})
    assert.equal(await button('High priority',appearance).getAttribute('aria-pressed'),'true')
    await button('Choose tags',appearance).waitFor()
    await button('Change item color',appearance).waitFor()
    const headerQuadrant=inspect.locator('.inspector-identity').getByRole('img',{name:'Focus now',exact:true})
    await headerQuadrant.waitFor()
    assert.equal(await headerQuadrant.locator('rect:not([fill="none"])').count(),1)
    assert.equal(await headerQuadrant.locator('path').getAttribute('stroke-width'),'.75')
    await inspect.getByRole('tab',{name:'Schedule',exact:true}).click()
    assert.ok(await headerQuadrant.isVisible())
    assert.equal(await button('High priority',inspect).count(),0)
    await inspect.getByRole('tab',{name:'Details',exact:true}).click()
    await close()
    assert.equal(await group('Focus now').locator('nav small').textContent(),'2 / 3')
    assert.ok(Math.abs((await scroller.evaluate(el=>el.scrollTop))-before)<3,'Closing restores the scrolled quadrant')
    for(const [label,peer] of [['Unblocks',future],['Needed by',readOnlyList]]){
      await button(label+' '+peer.title,tile(target.id)).click()
      await inspect.getByRole('heading',{name:peer.title,exact:true}).waitFor()
      await close()
      assert.equal(await group('Focus now').locator('nav small').textContent(),'2 / 3')
    }
    if(host==='win'){
      assert.equal(await search.inputValue(),'Review batch')
      await button('Open in Calendar',tile(target.id)).click()
      await page.waitForFunction(()=>document.querySelector('[role=tab][aria-selected=true]')?.textContent.trim()==='Calendar')
      await inspect.getByRole('heading',{name:event.title,exact:true}).waitFor()
      await close()
      await page.getByRole('tab',{name:'Overview',exact:true}).click()
      await matrix.waitFor()
      await search.fill('')
    }
    await matrix.locator('.agenda-booking').filter({hasText:event.title}).click()
    await inspect.getByRole('heading',{name:event.title}).waitFor()
    assert.equal(await inspect.getByText('Jump to Board',{exact:true}).count(),0)
    await assertRed(priorityDot)
    await close()
    await selectScope('Freelance')
    await page.locator('.overview-split').waitFor()
    await selectScope('My overview')
    await matrix.waitFor()
    await changeHours(24)
    assert.deepEqual(await page.evaluate(()=>window.priorityNativeWrites),[])
    await page.reload()
    await matrix.waitFor()
    assert.equal(await readHours(),'24')
    await group('Revisit later').getByText(boundary.title,{exact:true}).waitFor()
    await page.clock.fastForward(5*60*1000)
    await group('Handle soon').getByText(boundary.title,{exact:true}).waitFor()
    await tile(readOnlyList.id).locator('.board-card-main').click()
    await inspect.getByRole('heading',{name:readOnlyList.title,exact:true}).waitFor()
    assert.ok(await button('High priority',inspect).isDisabled(),'The source task list is read-only')
    await close()
    if(host==='win'){
      await page.getByRole('tab',{name:'List',exact:true}).click()
      assert.equal(await matrix.count(),0)
      assert.equal(await readHours(),'24')
      const important=page.getByRole('img',{name:'High Priority',exact:true})
      await important.first().waitFor()
      assert.equal(await important.first().locator('svg.priority-flag').count(),1)
      await button('Filters').click()
      const show=page.getByRole('checkbox',{name:'Show priority quadrant'})
      assert.equal(await show.isChecked(),false)
      await show.check()
      await button('Filters').click()
      await page.getByRole('img',{name:'Focus now',exact:true}).first().waitFor()
      assert.equal(await important.count(),0)
      await page.getByRole('tab',{name:'Overview',exact:true}).click()
      await matrix.waitFor()
      assert.equal(await matrix.locator('.priority-tile .priority-marker').count(),0)
    }
    assert.deepEqual(await page.evaluate(()=>window.priorityNativeWrites),[])
    const count=async label=>Number(await group(label).locator('.group-count').textContent())
    const focusCount=await count('Focus now'),soonCount=await count('Handle soon')
    await tile(boundary.id).locator('.board-card-main').click()
    const toggle=button('High priority',inspect)
    await toggle.click()
    await inspect.getByRole('img',{name:'Focus now',exact:true}).waitFor()
    await assertRed(priorityDot)
    await button('Choose tags',appearance).click()
    await assertRed(appearance.locator('.tag-option').filter({hasText:'High Priority'}).locator('i'))
    assert.equal(await appearance.getByLabel('Color for High Priority').count(),0)
    await button('Choose tags',appearance).click()
    assert.equal(await count('Focus now'),focusCount+1)
    assert.equal(await count('Handle soon'),soonCount-1)
    await toggle.click()
    await inspect.getByRole('img',{name:'Handle soon',exact:true}).waitFor()
    assert.equal(await count('Focus now'),focusCount)
    assert.equal(await count('Handle soon'),soonCount)
    assert.deepEqual(await page.evaluate(()=>window.priorityNativeWrites),[
      {id:boundary.id,highPriority:true,etag:'"fixture-v1"'},{id:boundary.id,highPriority:false,etag:'"fixture-v2"'}])
    const board=page.getByRole('region',{name:'Kanban board'})
    const jumpBoard=record=>button('Jump to '+record.title+' in Board',inspect)
    const boardItem=id=>board.locator('[data-record-id="'+id+'"] .board-card-main,[data-task-id="'+id+'"]')
    async function checkBoardJump(record,grouped=false){
      await jumpBoard(record).click()
      await board.waitFor()
      await page.waitForFunction(id=>document.activeElement?.closest('[data-record-id],[data-task-id]')?.getAttribute('data-record-id')===id||document.activeElement?.getAttribute('data-task-id')===id,record.id)
      const geometry=await boardItem(record.id).evaluate(el=>{
        const {top,bottom,left,right}=el.getBoundingClientRect()
        const cover=document.elementFromPoint((left+right)/2,(top+bottom)/2)
        return {top,bottom,left,right,visible:top>=0&&bottom<=innerHeight+1&&right>0&&left<innerWidth&&el.contains(cover),cover:cover?.className}
      })
      assert.ok(geometry.visible,'The work item is in view and uncovered '+JSON.stringify(geometry))
      if(grouped)assert.equal(await board.locator('.board-task-layers.expanded [data-task-id="boundary"]').count(),1)
      if(width<=1100)assert.equal(await inspect.count(),0)
      else{
        assert.equal(await jumpBoard(record).count(),0)
        await close()
      }
    }
    await checkBoardJump(boundary)
    if(host==='win'){
      const grouping=page.getByRole('checkbox',{name:'Group linked tasks'})
      await grouping.check()
      await page.getByRole('tab',{name:'Overview',exact:true}).click()
      await tile(boundary.id).locator('.board-card-main').click()
      await checkBoardJump(boundary,true)
      await search.fill('no matching board item')
      await page.getByRole('tab',{name:'Overview',exact:true}).click()
      await tile(future.id).locator('.board-card-main').click()
      await jumpBoard(future).click()
      await page.getByText(/This item is hidden by the Board/).first().waitFor()
      assert.ok(await matrix.isVisible())
      await close()
      await page.getByRole('tab',{name:'Board',exact:true}).click()
      assert.equal(await search.inputValue(),'no matching board item')
      await search.fill('')
    }
    if(width<=540){
      await page.getByRole('button',{name:/Switch page/}).click()
      await page.locator('.workspace-body').dispatchEvent('scroll')
      await page.getByRole('menuitemradio',{name:'Overview'}).click()
    }else await page.getByRole('tab',{name:'Overview',exact:true}).click()
    await tile(future.id).locator('.board-card-main').click()
    await checkBoardJump(future)
    assert.deepEqual(errors,[])
    console.log(host+' '+width+'×'+height+' passed Timeline column resizing and alignment, crowded matrix, agenda, scope, urgency, access, dependency names and Board navigation')
  }finally{await context.close();await server.close()}
}
const browser=await chromium.launch({channel:'msedge',headless:true})
try{
  const viewports={win:[1580,920],web:[1150,760],android:[390,820]}
  for(const host of process.argv.length>2?process.argv.slice(2):Object.keys(viewports)){
    assert.ok(Object.hasOwn(viewports,host),'Unknown renderer '+host)
    await exercise(browser,host,...viewports[host])
  }
}finally{await browser.close()}
