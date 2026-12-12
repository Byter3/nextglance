/** Actual shared UI screenshots for the practical guide. Fictional records only.
 * Uses Vite development transforms; never builds an app or opens an account.
 * Run from the repository root: node tests/guide-screenshots.mjs
 * Uses installed Edge on Windows by default, bundled Chromium elsewhere.
 * PLAYWRIGHT_CHANNEL overrides the browser channel. Pass a number to recapture one scene.
 */
import assert from 'node:assert/strict'
import path from 'node:path'
import {mkdir} from 'node:fs/promises'
import {chromium} from 'playwright'
import {createServer} from 'vite'
import {createEmptyState} from '@nextspace/core/planner.mjs'
import {defaultStatusMapping,statusSourceKey} from '@nextspace/core/status-mapping.mjs'

const root=path.resolve(import.meta.dirname,'..'),output=path.join(root,'docs/images/guide')
const today='2026-12-07',now=new Date(`${today}T09:00:00Z`)
function fixture(stage){
 const state=createEmptyState(),date=day=>`2026-12-${String(7+day).padStart(2,'0')}`
 state.mode='live';state.connection={connected:true,username:'sample-user',serverUrl:'https://cloud.example.test'}
 state.theme={name:'Example Cloud',color:'#0082c9',textColor:'#ffffff'}
 state.collections=[
  {id:'work-calendar',source:'calendar',title:'Work calendar',color:'#3975ce',readonly:false},
  {id:'work-tasks',source:'tasks',title:'Work tasks',color:'#a46abd',readonly:false},
  {id:'work-deck',source:'deck',title:'Work Deck',color:'#268ba3',readonly:false,stacks:[{id:'todo',title:'To do'},{id:'progress',title:'In progress'},{id:'review',title:'Review'}]},
  {id:'home-tasks',source:'tasks',title:'Home tasks',color:'#3d966f',readonly:false},
  ...['Design','Release'].map(folder=>({id:'notes-'+folder,source:'notes',title:'Delivery/'+folder,remote:{category:'Delivery/'+folder},readonly:false})),
 ]
 const tag=name=>({id:name==='Project A'?'tag-a':'tag-b',title:name,color:name==='Project A'?'#228c76':'#b76d21'})
 const card=(id,title,status,start,due,project,body)=>({id,title,status,stackId:{'To do':'todo','In progress':'progress',Review:'review'}[status],start:date(start),due:date(due),source:'deck',kind:'card',collectionId:'work-deck',collectionTitle:'Work Deck',assigneeIds:['sample-user'],assignmentCount:1,assignmentKnown:true,completed:false,readonly:false,tags:[project],tagDetails:[tag(project)],body})
 const task=(id,title,day,{home=false,completed=false}={})=>({id,title,start:date(day),due:date(day),source:'tasks',kind:'task',collectionId:home?'home-tasks':'work-tasks',collectionTitle:home?'Home tasks':'Work tasks',status:completed?'COMPLETED':'NEEDS-ACTION',completed,readonly:false,etag:'fictional-task-v1'})
 const note=(id,title,category,body)=>({id,title,body,kind:'note',source:'notes',collectionId:'notes-'+category.split('/')[1],collectionTitle:category,remote:{category},readonly:false,etag:'fictional-note-v1',updatedAt:now.toISOString()})
 state.records=[
  card('card-a-design','Design landing page','To do',0,2,'Project A','- [ ] Sketch the layout\n- [ ] Choose typography\n- [ ] Prepare mobile version'),
  card('card-a-form','Build sign-up form','In progress',1,3,'Project A','- [x] Add form fields\n- [ ] Validate input\n- [ ] Show success message'),
  card('card-a-review','Review accessibility','Review',3,4,'Project A','- [x] Check contrast\n- [x] Test keyboard navigation\n- [ ] Review labels'),
  card('card-b-help','Update help center','To do',0,3,'Project B','- [ ] Draft help articles\n- [ ] Review examples'),
  card('card-b-release','Prepare release notes','In progress',2,5,'Project B','- [x] Collect changes\n- [ ] Write release summary'),
  task('task-references','Gather reference images',0),task('task-summary','Share design summary',3),
  task('task-colors','Confirm brand colors',0,{completed:true}),task('task-requirements','Check form requirements',1),
  task('task-home','Book bicycle service',1,{home:true}),
  task('task-layout','Sketch the layout',1),
  {id:'event-design',kind:'event',source:'calendar',title:'Design review',collectionId:'work-calendar',collectionTitle:'Work calendar',start:date(0)+'T09:00:00Z',end:date(0)+'T10:00:00Z',location:'Studio 2',reminders:[15],busy:true,eventSeries:{repeat:'weekly',start:'2026-11-30T09:00:00Z',end:'2026-11-30T10:00:00Z',allDay:false,occurrenceId:date(0)+'T09:00:00Z',masterDetails:{title:'Design review',location:'Studio 2',reminders:[15],busy:true}},readonly:false,etag:'fictional-event-v1'},
  {id:'event-release',kind:'event',source:'calendar',title:'Release planning',collectionId:'work-calendar',collectionTitle:'Work calendar',start:date(4)+'T10:00:00Z',end:date(4)+'T11:00:00Z',readonly:false,etag:'fictional-event-v1'},
  {...note('note-brief','Homepage brief','Delivery/Design','## The first screen\n\nGive visitors one clear next step: **request an invitation**.\n\n### For the next review\n\n- [x] Choose the headline\n- [ ] Compare the two navigation layouts\n- [ ] Check the form at phone width'),favorite:true},
  note('note-type','Typography','Delivery/Design','Use **sentence case** for navigation. Keep the form label above each field.'),
  note('note-mobile','Mobile checks','Delivery/Design','- [x] Read the page at 320 pixels\n- [ ] Tab through the sign-up form'),
  note('note-handoff','Handoff checklist','Delivery/Release','Review the final copy and send the handoff notes.'),
 ]
 // depends_on is stored dependent -> prerequisite. Inputs precede the card;
 // outputs follow it. A calendar association is separate from dependencies.
 state.workspace.relations=[
  {id:'dependency-design-reference',type:'depends_on',fromId:'card-a-design',toId:'task-references'},
  {id:'dependency-design-colors',type:'depends_on',fromId:'card-a-design',toId:'task-colors'},
  {id:'dependency-design-summary',type:'depends_on',fromId:'task-summary',toId:'card-a-design'},
  {id:'dependency-form-requirements',type:'depends_on',fromId:'card-a-form',toId:'task-requirements'},
  {id:'association-design-review',type:'for_event',fromId:'card-a-design',toId:'event-design',role:'during'},
  {id:'reference-design-brief',type:'reference',fromId:'task-layout',toId:'note-brief'},
 ]
 state.workspace.identities=[{id:'card-a-design',source:'deck',key:'0000000000000001:deck:card:101',aliases:[]}]
 state.workspace.properties={'task-layout':{subtaskParentKey:state.workspace.identities[0].key},'note-brief':{noteColor:'#428a82'},'note-type':{noteColor:'#bc8250'},'note-mobile':{noteColor:'#806da4'}}
 for(const record of state.records.filter(record=>record.kind==='task'))assert.equal(record.start,record.due,'Guide tasks occupy a single date')
 state.workspace.name='Example planner';state.workspace.updatedAt=now.toISOString();state.workspace.appearance.mode='light'
 const workSources=['work-calendar','work-tasks','work-deck']
 if(stage!==1)workSources.push('notes-Design','notes-Release')
 state.workspace.spaces=[{id:'space-work',name:'Work',color:'#3975ce',collectionIds:workSources,defaultCalendarId:'work-calendar',defaultTaskListId:'work-tasks',defaultBoardId:'work-deck'},{id:'space-home',name:'Home',color:'#3d966f',collectionIds:['home-tasks']}]
 const mapping=defaultStatusMapping(state.collections);mapping.columns.splice(2,0,{id:'review',title:'Review',color:'#b18231'})
 for(const [stack,column] of [['todo','todo'],['progress','doing'],['review','review']])mapping.assignments[statusSourceKey('deck','work-deck',stack)]=column
 state.workspace.spaces[0].statusMapping=mapping
 state.workspace.categories=stage===1?[]:[{id:'group-delivery',spaceId:'space-work',name:'Delivery',color:'#3975ce',collectionIds:['work-calendar','work-tasks','work-deck']}]
 state.workspace.projects=stage===3?['A','B'].map(letter=>({id:`project-${letter.toLowerCase()}`,spaceId:'space-work',categoryId:'group-delivery',name:`Project ${letter}`,color:'#3975ce',collectionIds:['work-deck'],recordIds:[],tagNames:[`Project ${letter}`]})):[]
 state.workspace.planner={...state.workspace.planner,scopeId:stage===3?'project-a':'space-work',view:stage===2?'timeline':'board',assignment:'all',scopeAssignments:{'space-work':'all','project-a':'all'}}
 state.statuses=['tasks','calendar','deck','notes','collectives'].map(source=>({source,state:'connected',count:state.records.filter(record=>record.source===source).length,lastSyncedAt:now.toISOString()}))
 state.storage={syncStatus:'synced',lastSyncedAt:now.toISOString(),message:'Planner files are up to date.'}
 return state
}
await mkdir(output,{recursive:true})
const server=await createServer({configFile:path.join(root,'win/vite.config.ts'),cacheDir:path.join(root,'.runtime/guide-vite'),server:{host:'127.0.0.1',port:0,strictPort:false,watch:null,hmr:false},logLevel:'error'})
await server.listen();const origin=`http://127.0.0.1:${server.httpServer.address().port}`
let browser
try{
 const channel=process.env.PLAYWRIGHT_CHANNEL||(process.platform==='win32'?'msedge':undefined)
 browser=await chromium.launch({headless:true,channel,args:['--lang=en-GB']})
 const pages=['Board','Timeline','Board','Overview','Board','Notes','List','Calendar']
 const requested=process.argv[2]&&Number(process.argv[2])
 if(process.argv.length>3||requested!==undefined&&(!Number.isInteger(requested)||requested<1||requested>pages.length))throw Error('Choose a scene from 1 to '+pages.length)
 for(const [index,tab] of pages.entries()){
  const stage=index+1
  if(requested&&stage!==requested)continue
  const context=await browser.newContext({viewport:{width:1400,height:[870,770,565,910,940,840,850,900][index]},deviceScaleFactor:1,locale:'en-GB',timezoneId:'UTC',colorScheme:'light',serviceWorkers:'block'})
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort())
  await context.addInitScript(initial=>{
   let state=structuredClone(initial),preferences={format:'nextspace-view-preferences',version:1,scopes:{}}
   const snapshot=async()=>structuredClone(state)
   window.workspaceApi={getState:snapshot,refresh:snapshot,syncWorkspace:snapshot,readDeckAttachments:async()=>({attachments:[]}),readRelatedResources:async()=>({resources:[]}),
    readDeckComments:async({id})=>{
     if(id!=='card-a-design')throw Error('Unknown fictional discussion')
     return {comments:[
      {id:'3',author:'Alex Reed',actorId:'alex-reed',createdAt:'2026-12-07T08:40:00Z',message:'Yes. The narrow layout keeps the sign-up button visible.',replyTo:{id:'2',author:'Sam Park',actorId:'sam-park',createdAt:'2026-12-07T08:15:00Z',message:'Can we review the phone layout first?'}},
      {id:'1',author:'Mira Cole',actorId:'mira-cole',createdAt:'2026-12-07T08:00:00Z',message:'I attached the homepage brief for the design review.'},
     ],nextOffset:null}
    },
    readNote:async({id})=>{
     const note=state.records.find(record=>record.kind==='note'&&record.id===id)
     return {id,title:note.title,content:note.body,category:note.remote.category,etag:note.etag,readonly:false}
    },readNoteTags:async()=>({tags:[],availableTags:[]}),
    // Expose the desktop controls. Unexpected native mutations must fail the capture.
    ...Object.fromEntries(['createDeckComment','createNote','updateNote','updateEvent','createTask','createCard','createEvent'].map(name=>[name,async()=>{throw Error('Unexpected guide mutation: '+name)}])),
    getViewPreferences:async()=>({preferences:structuredClone(preferences),etag:null}),saveViewPreferences:async input=>{preferences=structuredClone(input.preferences);return{preferences,etag:null}},
    saveWorkspace:async(workspace,revision)=>{assertRevision(revision);state.workspace=structuredClone(workspace);state.revision++;return{workspace:structuredClone(workspace),revision:state.revision,storage:state.storage}}}
   function assertRevision(revision){if(revision!==state.revision)throw new Error('Stale fictional fixture revision')}
  },fixture(stage))
  const page=await context.newPage(),errors=[];page.setDefaultTimeout(15000);page.on('pageerror',error=>{errors.push(error.message);console.error(error.message)})
  await page.clock.setFixedTime(now)
  // A fresh checkout needs time for Vite's first development transform before the UI mounts.
  await page.goto(origin,{waitUntil:'domcontentloaded',timeout:90000})
  await page.locator('.topbar-scope').waitFor({timeout:90000})
  await page.getByRole('tab',{name:tab,exact:true}).click()
  await page.evaluate(()=>document.fonts.ready)
  if([1,3,5].includes(stage))await page.getByRole('combobox',{name:'Board source',exact:true}).selectOption(stage===1?'':'work-deck')
  if(stage===1){
   await page.getByRole('button',{name:'Open navigation',exact:true}).click()
   await page.getByRole('button',{name:'Space actions for Work',exact:true}).click()
   await page.getByRole('menuitem',{name:/Manage Space/}).click()
   const dialog=page.getByRole('dialog');await dialog.getByRole('heading',{name:'Manage Space',exact:true}).waitFor()
   for(const name of ['Include Calendar: Work calendar','Include Task list: Work tasks','Include Deck board: Work Deck'])assert.equal(await dialog.getByRole('checkbox',{name,exact:true}).isChecked(),true)
   await dialog.getByText('3 selected',{exact:true}).waitFor()
   assert.equal(await dialog.getByRole('checkbox',{name:'Include Task list: Home tasks',exact:true}).isChecked(),false)
   await dialog.getByRole('checkbox',{name:'Include Task list: Work tasks',exact:true}).scrollIntoViewIfNeeded()
   await page.screenshot({path:path.join(output,'01-space-view.png'),animations:'disabled'})
  }else if(stage===2){
   await page.locator('.timeline-scroll').waitFor();await page.getByRole('combobox',{name:'Timeline range',exact:true}).selectOption('7')
   await page.getByText('Delivery',{exact:true}).filter({visible:true}).first().waitFor()
   assert.equal(await page.locator('.timeline-row-label[data-record-id="task-home"]').count(),0)
   await page.getByRole('button',{name:'Collapse 1 subtask of Design landing page'}).waitFor()
   assert.equal(await page.locator('.is-subtask [data-record-id="task-layout"]').count(),1)
   assert.equal(await page.locator('.is-subtask [data-record-id="task-references"]').count(),0)
   for(const id of ['dependency-design-reference','dependency-design-summary','dependency-form-requirements'])assert.equal(await page.locator(`.dependency-path[data-relation-id="${id}"]`).count(),1)
   assert.equal(await page.getByText('Unmapped',{exact:true}).count(),0)
   await page.screenshot({path:path.join(output,'02-source-group-view.png'),animations:'disabled'})
  }else if(stage===3){
   await page.locator('.board-card[data-record-id="card-a-design"]').waitFor()
   for(const id of ['card-a-design','card-a-form','card-a-review'])assert.equal(await page.locator(`.board-card[data-record-id="${id}"]`).count(),1)
   for(const id of ['card-b-help','card-b-release','task-home','task-references'])assert.equal(await page.locator(`.board-card[data-record-id="${id}"]`).count(),0)
   assert.match(await page.locator('.topbar-scope').innerText(),/Project A/)
   assert.equal(await page.getByRole('combobox',{name:'Board source',exact:true}).inputValue(),'work-deck')
   await page.screenshot({path:path.join(output,'03-project-view.png'),animations:'disabled'})
  }else if(stage===4){
   await page.locator('#overview-work-pane .timeline-scroll').waitFor()
   await page.locator('#overview-calendar-pane .calendar-event[data-record-id="event-design"]').waitFor()
   await page.locator('.calendar-times-scroll').evaluate(element=>{element.scrollTop=8*48})
   await page.locator('#overview-work-pane .timeline-row-label[data-record-id="card-a-design"]').hover()
   assert.equal(await page.locator('#overview-work-pane .dependency-path[data-relation-id="dependency-design-reference"]').count(),1)
   assert.equal(await page.locator('#overview-calendar-pane .calendar-event[data-record-id="event-design"].hover-linked').count(),1)
   assert.equal(await page.getByRole('separator',{name:'Resize timeline and calendar',exact:true}).isVisible(),true)
   await page.screenshot({path:path.join(output,'04-overview.png'),animations:'disabled'})
  }else if(stage===5){
   const grouping=page.getByRole('checkbox',{name:'Group linked tasks',exact:true});await grouping.check();assert.equal(await grouping.isChecked(),true)
   const design=page.locator('.board-stack[data-order-id="card-a-design"]'),form=page.locator('.board-stack[data-order-id="card-a-form"]')
   await design.locator('.board-card-main').hover()
   await page.locator('.board-columns').evaluate(element=>{for(let parent=element;parent;parent=parent.parentElement)parent.scrollTop=0})
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
   const parentBox=await design.locator('.board-card-main').boundingBox()
   await page.mouse.move(parentBox.x+parentBox.width/2,parentBox.y+24)
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
   assert.equal(await design.locator('.incoming [data-task-id]').count(),2)
   assert.equal(await design.locator('.outgoing [data-task-id="task-summary"]').count(),1)
   assert.equal(await design.locator('.board-task-layer.completed[data-task-id="task-colors"] strong').evaluate(element=>getComputedStyle(element).textDecorationLine),'line-through')
   assert.match(await design.getAttribute('class'),/expanded/)
   assert.doesNotMatch(await form.getAttribute('class'),/expanded/)
   assert.equal(await form.locator('.incoming [data-task-id="task-requirements"]').count(),1)
   const [inputBox,cardBox,outputBox]=await Promise.all([design.locator('[data-task-id="task-references"]').boundingBox(),design.locator('.board-card').boundingBox(),design.locator('[data-task-id="task-summary"]').boundingBox()])
   assert.ok(inputBox.y<cardBox.y&&cardBox.y<outputBox.y,'Input task above the Deck card; output task below')
   assert.ok(inputBox.y>110&&outputBox.y+outputBox.height<page.viewportSize().height,`Entire expanded stack fits in the screenshot: ${JSON.stringify({inputBox,cardBox,outputBox})}`)
   for(const locator of [design.locator('[data-task-id="task-colors"]'),...['To do','In progress','Review'].map(name=>page.getByRole('heading',{name,exact:true}))]){
    const box=await locator.boundingBox();assert.ok(box.y>110&&box.y+box.height<790,'Completion and status headings are visibly inside the capture')
   }
   assert.equal(await design.locator('.board-card.primary').count(),1)
   await page.screenshot({path:path.join(output,'05-board-linked-tasks.png'),animations:'disabled'})
  }else if(stage===6){
   const notes=page.getByRole('region',{name:'Notes',exact:true})
   await notes.getByRole('button',{name:'Delivery/Design',exact:true}).click()
   assert.equal(await notes.locator('.note-tile').count(),3)
   await notes.locator('.note-attachments').getByText('Sketch the layout').waitFor()
   await notes.getByRole('button',{name:/Homepage brief/}).click()
   const inspector=page.getByRole('complementary',{name:'Item details'})
   await inspector.getByRole('heading',{name:'The first screen',exact:true}).waitFor()
   assert.equal(await inspector.locator('.description-section strong').filter({hasText:'request an invitation'}).isVisible(),true)
   await page.screenshot({path:path.join(output,'06-notes-folders.png'),animations:'disabled'})
  }else if(stage===7){
   await page.locator('.list-table-row').filter({hasText:'Design landing page'}).first().click()
   const inspector=page.getByRole('complementary',{name:'Item details'})
   await inspector.getByRole('heading',{name:'Design landing page',exact:true}).waitFor()
   await inspector.getByRole('tab',{name:'Comments',exact:true}).click()
   const comments=inspector.getByRole('region',{name:'Deck card comments'})
   await comments.getByText('Reply to Sam Park',{exact:true}).waitFor()
   await comments.getByLabel('Add a comment').fill('I’ll bring the updated layout to our review.')
   assert.equal(await comments.getByRole('button',{name:'Post comment'}).isEnabled(),true)
   await page.screenshot({path:path.join(output,'07-deck-comments.png'),animations:'disabled'})
  }else if(stage===8){
   const review=page.locator('.calendar-event[data-record-id="event-design"]')
   await review.press('Enter')
   const inspector=page.getByRole('complementary',{name:'Item details'})
   await inspector.getByRole('tab',{name:'Schedule',exact:true}).click()
   const details=page.getByRole('region',{name:'Event details',exact:true})
   await details.getByText('weekly',{exact:true}).waitFor()
   await details.getByRole('button',{name:'Edit event'}).click()
   const event=page.getByRole('dialog',{name:'Edit event',exact:true})
   assert.equal(await event.getByRole('radio',{name:'This occurrence',exact:true}).isChecked(),true)
   assert.equal(await event.getByRole('radio',{name:'Entire series',exact:true}).isChecked(),false)
   await page.screenshot({path:path.join(output,'08-recurring-event.png'),animations:'disabled'})
  }
  assert.deepEqual(errors,[]);await context.close();console.log(`Captured ${stage}/${pages.length} (${tab})`)
 }
 console.log(`PASS: ${requested?1:pages.length} screenshots from the production Windows renderer, browser ${browser.version()}, fictional in-memory data.`)
}finally{await browser?.close();await server.close()}
