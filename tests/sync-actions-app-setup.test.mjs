import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {readFile} from 'node:fs/promises'
import {createServer} from 'vite'
import vue from '@vitejs/plugin-vue'
import {createEmptyState} from '@nextspace/core/planner.mjs'
const {createRenderer,nextTick,effect,stop,ssrContextKey}=createRequire(new URL('../packages/ui/package.json',import.meta.url))('vue')

test('actual App guards native deletes and planner conflict choices, and presents quiet sync details',async()=>{
  const originals=new Map(),frames=new Map(),scrolls=[];let frameId=0,app
  const set=(name,value)=>{originals.set(name,Object.getOwnPropertyDescriptor(globalThis,name));Object.defineProperty(globalThis,name,{value,writable:true,configurable:true})}
  const noop=()=>{},media={matches:false,addEventListener:noop,removeEventListener:noop}
  set('window',{innerWidth:900,matchMedia:()=>media,addEventListener:noop,removeEventListener:noop,confirm:()=>false})
  set('document',{hidden:false,visibilityState:'visible',addEventListener:noop,removeEventListener:noop,querySelector:selector=>selector.startsWith('.settings-')||selector==='.planner-storage-settings'?{scrollIntoView:()=>scrolls.push(selector)}:null,getElementById:()=>null,documentElement:{dataset:{},style:{setProperty:noop,removeProperty:noop}}})
  const storage=new Map([['nextspace-board-completed-days','0']])
  set('navigator',{onLine:true});set('localStorage',{getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value)});set('getComputedStyle',()=>({getPropertyValue:()=>'#171717'}));set('ResizeObserver',class{observe(){}disconnect(){}})
  set('HTMLElement',class{})
  set('requestAnimationFrame',fn=>{frames.set(++frameId,fn);return frameId});set('cancelAnimationFrame',id=>frames.delete(id))
  const server=await createServer({root:fileURLToPath(new URL('../packages/ui',import.meta.url)),configFile:false,plugins:[vue()],server:{middlewareMode:true,ws:false},logLevel:'error',optimizeDeps:{noDiscovery:true}})
  try{
    const host=createEmptyState();host.connection={connected:true,serverUrl:'https://cloud.example.test',username:'fixture',authorizationMethod:'files'};host.metadata={ready:true}
    host.statuses=['calendar','deck','notes','tasks'].map(source=>({source,state:'connected',count:1}))
    host.collections=[{id:'calendar',source:'calendar',title:'Work calendar'},{id:'deck',source:'deck',title:'Work board',stacks:[{id:'1',title:'To do'}]},{id:'notes',source:'notes',title:'Notes'},{id:'tasks',source:'tasks',title:'Tasks'}]
    host.records=[{id:'event',source:'calendar',kind:'event',collectionId:'calendar',title:'Project review',start:'2026-11-13T10:00:00Z',end:'2026-11-13T11:00:00Z',etag:'"v1"'},{id:'card',source:'deck',kind:'card',collectionId:'deck',title:'Prepare review'},{id:'note',source:'notes',kind:'note',collectionId:'notes',title:'Review brief',fileId:'42'}]
    host.workspace.relations=[{id:'booking',type:'scheduled_during',fromId:'card',toId:'event'}]
    host.nativeOperations=['attachDeckFile','removeDeckAttachment','uploadDeckAttachment','listFiles','readDeckAttachments','deleteEvent','updateEvent','respondToEvent','createEvent','createTask','deleteTask','createCard','updateDescription','setCardCompleted']
    const calls=[];let failDelete=false,failAttach=false
    const api={getState:async()=>structuredClone(host),resumeSync:async()=>{},listFiles:async()=>({path:'/',files:[]}),readDeckAttachments:async()=>({attachments:[]}),removeDeckAttachment:async()=>({attachments:[]}),uploadDeckAttachment:async()=>({attachments:[],cancelled:true}),attachDeckFile:async input=>{calls.push(['attach',input]);if(failAttach)throw new Error('Permission changed');host.records.find(item=>item.id==='card').attachmentFileIds=['42'];return {attachments:[{id:'a',fileId:'42'}]}},deleteEvent:async input=>{calls.push(['delete',input]);if(failDelete)throw new Error('This event changed on Nextcloud');host.records=host.records.filter(item=>item.id!==input.id);return structuredClone(host)}}
    let failEventEdit=false
    api.updateEvent=async input=>{calls.push(['edit',input]);if(failEventEdit)throw new Error('Event version changed');const record=host.records.find(item=>item.id===input.id);for(const key of ['title','location','reminders'])if(key in input)record[key]=input[key];if('description' in input)record.body=input.description;return structuredClone(host)}
    api.respondToEvent=async input=>{calls.push(['respond',input]);const record=host.records.find(item=>item.id===input.id);record.eventScheduling.attendees[0].participation=input.participation;return structuredClone(host)}
    api.createTask=async input=>{calls.push(['createTask',input]);host.records.push({id:'new-task',kind:'task',source:'tasks',collectionId:'tasks',title:input.title,body:input.description,etag:'"task-revision"'});return structuredClone(host)}
    api.createEvent=async input=>{calls.push(['createEvent',input]);return {...structuredClone(host),createdRecordId:'new-event',records:[...structuredClone(host.records),{id:'new-event',source:'calendar',kind:'event',collectionId:input.collectionId,title:input.title,start:input.start,end:input.end}]}}
    let calendarReadError
    api.readCalendarWindow=async input=>{
      calls.push(['readCalendarWindow',input]);if(calendarReadError)throw calendarReadError
      const value=structuredClone(host);value.records[0].title='Verified calendar title';return value
    }
    api.checkTimeline=async()=>{calls.push(['checkTimeline']);return 'fixture-version'}
    api.refreshTimeline=async()=>{calls.push(['refreshTimeline']);return structuredClone(host)}
    api.deleteTask=async input=>{calls.push(['deleteTask',input]);host.records=host.records.filter(item=>item.id!==input.id);return structuredClone(host)}
    api.syncWorkspace=async()=>structuredClone(host)
    api.refresh=async()=>{calls.push(['refresh']);return structuredClone(host)}
    let failCardEdit=false,cardCompletionWait
    api.setCardCompleted=async({completed})=>{
      calls.push(['completeCard',completed])
      if(failCardEdit)throw Object.assign(Error('Deck card changed'),{code:'CONFLICT'})
      if(cardCompletionWait)await cardCompletionWait
      host.records.find(item=>item.id==='card').completed=completed
      return structuredClone(host)
    }
    api.refreshRecordForEdit=async({id})=>{calls.push(['reviewEdit',id]);return structuredClone(host)}
    api.beginLogin=async (...args)=>{calls.push(['beginLogin',...args]);return {flowId:'fixture-flow',loginUrl:'https://cloud.example.test/login'}}
    let pollError, pollWait
    api.pollLogin=async flowId=>{
      calls.push(['pollLogin',flowId])
      if(pollError)throw pollError
      if(pollWait)await pollWait
      return {pending:false,state:{...structuredClone(host),connection:{...host.connection,reconnectRequired:false,authorizationMethod:'direct'}}}
    }
    api.resolveWorkspaceConflict=async (...args)=>{calls.push(['resolveWorkspaceConflict',...args]);return {...structuredClone(host),revision:4,storage:{syncStatus:'synced'}}}
    api.createCard=async input=>{calls.push(['createCard',input]);host.records.push({id:'new-card',kind:'card',source:'deck',collectionId:input.collectionId,title:input.title,body:input.description});return {...structuredClone(host),createdRecordId:'new-card'}}
    api.updateDescription=async input=>{calls.push(['description',input]);host.records.find(item=>item.id===input.id).body=input.description;return structuredClone(host)}
    api.setAppActive=async active=>{calls.push(['activity',active])}
    api.resumeSync=async reason=>{calls.push(['resume',reason])}
    const {default:App}=await server.ssrLoadModule('/src/App.vue')
    const renderer=createRenderer({createElement:type=>({type,children:[]}),createText:text=>({text}),createComment:text=>({text}),setText:noop,setElementText:noop,parentNode:()=>null,nextSibling:()=>null,patchProp:noop,insert:noop,remove:noop})
    app=renderer.createApp({...App,render:()=>null,ssrRender:undefined},{api,mobileHost:true,nativeActivityLifecycle:true,selectAccount:api.getState,canMutateNative:false,nativeOperations:host.nativeOperations,deckDescriptionBaseline:true})
    app.provide(ssrContextKey,{modules:new Set()});const setup=app.mount({}).$.setupState
    await new Promise(resolve=>setTimeout(resolve,0));await nextTick()
    const card=()=>setup.state.records.find(record=>record.id==='card'),event=()=>setup.state.records.find(record=>record.id==='event')
    // A manual Android refresh still streams verified item capabilities while
    // Calendar history is held open. Its final result must also be adopted.
    const refresh=api.refresh
    let finishRefresh
    api.refresh=()=>new Promise(resolve=>{finishRefresh=resolve})
    const checking=setup.refresh(false)
    const discovered=structuredClone(host)
    discovered.records.find(row=>row.id==='card').localEdit=true
    discovered.queuedNativeOperations=['setCardCompleted']
    setup.hostStateChanged(discovered)
    await new Promise(resolve=>setTimeout(resolve,15));await nextTick()
    assert.equal(setup.refreshing,true)
    assert.equal(setup.canQueueNative('setCardCompleted',card()),true)
    finishRefresh(structuredClone(host));await checking;await nextTick()
    assert.equal(setup.canQueueNative('setCardCompleted',card()),false)
    api.refresh=refresh
    document.visibilityState='hidden'
    setup.regainFocus(new Event('visibilitychange'))
    assert.equal(calls.some(([kind])=>kind==='activity'),false,'WebView visibility cannot deactivate the Android session')
    setup.regainFocus(new Event('nextspace:resume'))
    assert.deepEqual(calls.find(([kind,reason])=>kind==='resume'&&reason==='resume'),['resume','resume'])
    document.visibilityState='visible'
    const firstView=setup.settings.view
    setup.setView('timeline');await nextTick()
    assert.equal(setup.timelineScope,null,'Android relies on its normal source refresh instead of running the extra Timeline probe')
    setup.checkTimelineUpdates();await setup.refreshThisTimeline()
    assert.equal(calls.some(([kind])=>kind==='checkTimeline'||kind==='refreshTimeline'),false)
    const initialAnchor=setup.anchor,localReads=[]
    const networkReads=calls.filter(([kind])=>kind==='readCalendarWindow').length
    api.readSavedCalendarWindow=window=>new Promise(resolve=>localReads.push({window,resolve}))
    setup.networkOnline=false
    setup.anchor=new Date(2026,9,2);await nextTick()
    setup.anchor=new Date(2026,9,19);await nextTick()
    assert.equal(localReads.length,2,'offline date navigation requests the saved range')
    const withSavedEvent=(id,from)=>({...structuredClone(host),records:[...structuredClone(host.records),{id,source:'calendar',kind:'event',collectionId:'calendar',title:'Saved history',start:new Date(from).toISOString()}]})
    localReads[1].resolve(withSavedEvent('saved-current',localReads[1].window.from));await Promise.resolve();await nextTick()
    localReads[0].resolve(withSavedEvent('obsolete-range',localReads[0].window.from));await Promise.resolve();await nextTick()
    assert.ok(setup.state.records.some(record=>record.id==='saved-current'))
    assert.ok(!setup.state.records.some(record=>record.id==='obsolete-range'))
    assert.equal(calls.filter(([kind])=>kind==='readCalendarWindow').length,networkReads)
    setup.setView('board');await nextTick()
    assert.equal(localReads.at(-1).window.view,'board','switching to Board also reads its saved work')
    const boardRead=localReads.at(-1)
    setup.state.workspace.planner.scopeId='studio';await nextTick()
    const studioRead=localReads.at(-1)
    assert.notEqual(boardRead,studioRead)
    assert.equal(studioRead.window.scopeId,'studio','changing Space on Board requests its work without changing dates')
    boardRead.resolve(withSavedEvent('obsolete-board',boardRead.window.from));await Promise.resolve();await nextTick()
    assert.ok(!setup.state.records.some(record=>record.id==='obsolete-board'))
    studioRead.resolve(null)
    setup.state.workspace.planner.scopeId='all';setup.setView('timeline');await nextTick()
    const itemReads=[]
    api.readSavedRecordDetails=({id})=>new Promise(resolve=>itemReads.push({id,resolve}))
    await setup.openRecord(card());await nextTick()
    assert.equal(setup.selectedId,'card','the inspector opens before the archive responds')
    await setup.openRecord(event());await nextTick()
    assert.deepEqual(itemReads.map(read=>read.id),['card','event'])
    itemReads[0].resolve(withSavedEvent('obsolete-detail',boardRead.window.from));await Promise.resolve();await nextTick()
    assert.equal(setup.selectedId,'event')
    assert.ok(!setup.state.records.some(record=>record.id==='obsolete-detail'))
    itemReads[1].resolve(null)
    delete api.readSavedRecordDetails;setup.selectedId=null;await nextTick()
    setup.state.connection.connected=false;setup.networkOnline=true
    assert.equal(setup.calendarBrowse,null,'a remembered account alone does not start the Android network read')
    setup.state.connection.connected=true
    assert.ok(setup.calendarBrowse,'live source discovery enables the visible-range request without changing dates')
    delete api.readSavedCalendarWindow
    setup.anchor=initialAnchor;setup.networkOnline=true
    const bounds={from:Date.parse('2026-11-13T00:00:00Z'),to:Date.parse('2026-11-14T00:00:00Z')}
    setup.nativeQueueChanged({expectedAccount:{serverUrl:host.connection.serverUrl,username:host.connection.username},pendingNativeEdits:[]})
    await setup.readBrowsingCalendar(bounds,()=>true)
    assert.equal(event().title,'Verified calendar title','scoped read adopts a result after the reactive queue notification')
    assert.equal(setup.calendarRangeError,'')
    calendarReadError=Object.assign(new Error('An old range finished late'),{code:'CANCELLED'})
    await setup.readBrowsingCalendar(bounds,()=>true)
    assert.equal(setup.calendarRangeError,'','cancelled reads do not show an error')
    calendarReadError=new Error('Raw storage exception')
    await setup.readBrowsingCalendar(bounds,()=>true)
    assert.match(setup.calendarRangeError,/Could not load this calendar period/)
    assert.doesNotMatch(setup.calendarRangeError,/Raw storage exception/)
    calendarReadError=undefined
    setup.setView(firstView)
    setup.hostSync={restoring:true}
    assert.equal(setup.metadataLocked,true)
    setup.state.nativeWriteSources=[]
    assert.equal(setup.canCapture,true)
    assert.equal(await setup.openCapture('task'),true)
    assert.equal(setup.modal,'capture')
    assert.equal(setup.captureAccess('task','tasks').canSubmit,false)
    await setup.capture({type:'task',title:'Draft during restore',collectionId:'tasks',content:''})
    assert.equal(calls.some(([kind])=>kind==='createTask'),false)
    setup.modal=null;delete setup.state.nativeWriteSources
    setup.setView('list');assert.equal(setup.settings.view,'list');assert.equal(setup.metadataLocked,true)
    await setup.adoptBackground(structuredClone(host),structuredClone(host),0,false)
    assert.equal(setup.settings.view,'list','full restoration retains the chosen cached view')
    setup.setView(firstView)
    setup.applyState({...structuredClone(host),metadata:{ready:false},nativeWriteSources:['calendar']})
    setup.hostSync={restoring:true}
    assert.equal(await setup.openCapture('event'),true)
    assert.equal(setup.captureSubmitReady('event','calendar','',false),true,'verified standard event can submit during unrelated restore')
    assert.equal(setup.captureSubmitReady('event','calendar','',true),false,'metadata-dependent event still waits for planner readiness')
    setup.state.collections[0].readonly=true
    assert.equal(setup.captureSubmitReady('event','calendar','',false),false)
    setup.state.collections[0].readonly=false
    await setup.capture({type:'event',title:'Independent booking',collectionId:'calendar',content:'',start:'2026-11-13T10:00:00Z',end:'2026-11-13T11:00:00Z'})
    assert.equal(calls.filter(([kind])=>kind==='createEvent').length,1)
    assert.equal(setup.modal,null)
    setup.hostSync=undefined
    setup.applyState(structuredClone(host))
    for(const operation of ['attachDeckFile','removeDeckAttachment','uploadDeckAttachment'])assert.equal(setup.canAttachDeck(card(),operation),true)
    assert.equal(setup.sourceWritable('deck'),false,'unsupported broad native writes stay disabled')
    setup.state.nativeOperations=['deleteEvent'];assert.equal(setup.canAttachDeck(card()),false)
    setup.state.nativeOperations=host.nativeOperations;setup.state.collections[1].readonly=true;assert.equal(setup.canAttachDeck(card()),false);setup.state.collections[1].readonly=false
    setup.panelRecordId='card';failAttach=true;await setup.addNotes(['note']);assert.match(setup.error,/Permission changed/);assert.equal(setup.state.workspace.relations.length,1,'failed attachment never creates a custom fallback')
    failAttach=false;await setup.addNotes(['note']);assert.deepEqual(card().attachmentFileIds,['42']);assert.equal(setup.saveError,'','native attachment with no obsolete custom relation does not schedule a planner write')
    assert.equal(setup.canEditEvent(event()),true);setup.selectedId='event';await setup.openEventEditor();assert.equal(setup.modal,'edit-event');failEventEdit=true
    await setup.saveEvent({id:'event',etag:'"v1"',location:'Studio'});assert.equal(setup.modal,'edit-event');assert.match(setup.error,/version changed/);assert.equal(event().location,undefined)
    setup.discardSourceEdit('event');failEventEdit=false;await setup.saveEvent({id:'event',etag:'"v1"',location:'Studio',reminders:[]});assert.equal(event().location,'Studio');assert.deepEqual(event().reminders,[]);assert.equal(event().start,'2026-11-13T10:00:00Z');assert.equal(calls.filter(([kind])=>kind==='edit')[1][1].etag,'"v1"');assert.equal(setup.modal,null)
    setup.state.nativeOperations=[];assert.match(setup.eventActionReason(event(),'updateEvent'),/temporarily unavailable/);setup.state.nativeOperations=host.nativeOperations
    setup.state.connection.connected=false;assert.match(setup.eventActionReason(event(),'deleteEvent'),/Connect/);setup.state.connection.connected=true
    failCardEdit=true
    await setup.complete(card())
    assert.equal(setup.sourceFailures[0].conflict,true)
    assert.ok(setup.captureKinds.includes('task'));assert.ok(setup.captureKinds.includes('card'));assert.equal(await setup.openCapture('task'),true);await setup.capture({type:'task',title:'Checklist task',collectionId:'tasks',content:'## Checklist\n- [ ] First\n- [x] Second'});assert.equal(calls.find(([kind])=>kind==='createTask')[1].description,'## Checklist\n- [ ] First\n- [x] Second');assert.equal(setup.canEditContent,true)
    assert.equal(setup.sourceFailures[0].id,'card','creation leaves the unrelated failed draft available')
    failCardEdit=false
    host.records.find(item=>item.id==='card').title='Updated from Deck'
    await setup.retrySourceEdit('card')
    assert.deepEqual(calls.filter(([kind])=>kind==='reviewEdit'),[['reviewEdit','card']])
    assert.equal(card().completed,true)
    assert.equal(card().title,'Updated from Deck')
    await setup.complete(card())
    assert.equal(card().completed,false)
    setup.state.statuses.find(status=>status.source==='deck').state='error';assert.equal(setup.sourceWritable('deck','createCard'),false)
    setup.state.nativeWriteSources=['deck'];assert.equal(setup.sourceWritable('deck','createCard'),true);assert.equal(setup.sourceAvailable('deck'),false,'read status remains partial')
    setup.state.nativeWriteSources=[];assert.equal(setup.sourceWritable('deck','createCard'),false)
    delete setup.state.nativeWriteSources;setup.state.statuses.find(status=>status.source==='deck').state='connected'
    await setup.openBoardCapture('deck');await nextTick();assert.equal(setup.captureType,'card');assert.equal(setup.captureDestinations.card,'deck');assert.equal(setup.modal,'capture');setup.modal=null
    setup.selectedId='card';assert.equal(setup.canEditContent,true,'exact description capability enables native Deck editing')
    const hostCard=host.records.find(item=>item.id==='card')
    Object.assign(hostCard,{body:'Opening Markdown',etag:'"deck-1"'});Object.assign(card(),hostCard)
    setup.editContent()
    const beforeMetadataChange=structuredClone(host)
    Object.assign(hostCard,{title:'Renamed on Deck',etag:'"deck-2"'})
    await setup.adoptBackground(structuredClone(host),beforeMetadataChange,0,false)
    assert.equal(setup.selected.etag,'"deck-2"')
    setup.noteDraft.content='Edited Markdown'
    setup.openExpandedContent()
    assert.equal(setup.modal,'note-editor','Deck descriptions use the expanded writing dialog')
    assert.equal(setup.noteDraft.content,'Edited Markdown','expanding keeps the inline draft')
    setup.closeModal()
    assert.equal(setup.editingNote,true,'closing the expanded dialog returns to the draft')
    assert.equal(setup.noteDraft.content,'Edited Markdown')
    assert.equal(calls.filter(([operation])=>operation==='description').length,0,'expand and collapse do not save')
    setup.openExpandedContent()
    await setup.saveContent()
    assert.deepEqual(calls.filter(([operation])=>operation==='description'),[['description',{id:'card',description:'Edited Markdown',etag:'"deck-2"',baseDescription:'Opening Markdown'}]])
    assert.equal(card().title,'Renamed on Deck');assert.equal(card().body,'Edited Markdown');assert.equal(setup.editingNote,false);assert.equal(setup.modal,null)

    setup.editContent()
    const beforeDescriptionChange=structuredClone(host)
    Object.assign(hostCard,{body:'Concurrent Markdown',etag:'"deck-3"'})
    await setup.adoptBackground(structuredClone(host),beforeDescriptionChange,0,false)
    setup.noteDraft.content='Still my Markdown'
    await setup.saveContent()
    assert.equal(calls.filter(([operation])=>operation==='description').length,1,'a visible overlapping edit never reaches IPC')
    assert.match(setup.contentError,/changed while you were editing/);assert.equal(setup.noteDraft.content,'Still my Markdown');assert.equal(setup.editingNote,true)

    setup.editingNote=false;setup.editContent();setup.noteDraft.content='Queued Markdown'
    setup.openExpandedContent()
    let releaseCompletion
    cardCompletionWait=new Promise(resolve=>{releaseCompletion=resolve})
    const completed=card().completed
    const completion=setup.saveSourceEdit('card',{completed},()=>api.setCardCompleted({id:'card',completed}))
    const queued=setup.saveContent()
    Object.assign(hostCard,{body:'A later description',etag:'"deck-4"'})
    releaseCompletion();await Promise.all([completion,queued]);cardCompletionWait=undefined
    assert.equal(calls.filter(([operation])=>operation==='description').length,1,'the queued save also compares its acknowledged description')
    assert.match(setup.contentError,/changed while you were editing/);assert.equal(setup.noteDraft.content,'Queued Markdown');assert.equal(card().body,'A later description')
    assert.equal(setup.modal,'note-editor','a rejected expanded save restores the dialog and its draft')
    setup.closeModal()
    setup.discardSourceEdit('card');setup.editingNote=false;setup.selectedId='event'
    const invitation={readonly:true,eventAccess:{editDetails:false,editReminders:true,editAttendees:false,respond:true,delete:false,reason:'not-organizer'},eventScheduling:{role:'attendee',organizer:{uri:'mailto:owner@example.test'},ownAttendeeUri:'mailto:guest@example.test',attendees:[{uri:'mailto:guest@example.test',participation:'NEEDS-ACTION'}]}}
    Object.assign(host.records.find(item=>item.id==='event'),structuredClone(invitation));Object.assign(event(),structuredClone(invitation));assert.equal(setup.canEditEvent(event()),true);assert.equal(setup.canDeleteEvent(event()),false);assert.match(setup.eventActionReason(event(),'deleteEvent'),/organizer/)
    setup.editContent();await new Promise(resolve=>setTimeout(resolve,0));assert.equal(setup.modal,'edit-event','event description edit uses unified event editor');setup.modal=null
    assert.equal(setup.selectedId,'event');assert.equal(setup.canRespondEvent(event()),true);await setup.respondEvent('TENTATIVE');assert.equal(setup.error,'');assert.deepEqual(calls.find(([kind])=>kind==='respond')[1],{id:'event',etag:'"v1"',participation:'TENTATIVE'});assert.equal(event().eventScheduling.attendees[0].participation,'TENTATIVE')
    for(const row of [event(),host.records.find(item=>item.id==='event')]){delete row.eventAccess;delete row.eventScheduling;row.readonly=false}
    assert.equal(setup.canDeleteEvent(event()),true);setup.state.statuses[0].state='error';assert.equal(setup.canDeleteEvent(event()),false);assert.equal(setup.canEditEvent(event()),false);assert.match(setup.eventActionReason(event(),'deleteEvent'),/Refresh Calendar/);setup.state.statuses[0].state='connected'
    await setup.requestDeleteEvent(event());assert.equal(setup.modal,'delete-event');assert.equal(calls.filter(([kind])=>kind==='delete').length,0,'request only opens confirmation')
    setup.closeModal();assert.ok(event(),'cancel preserves the event')
    await setup.requestDeleteEvent(event());event().title='Updated review';assert.equal(setup.deleteEventChanged,true);await setup.confirmDeleteEvent();assert.equal(calls.filter(([kind])=>kind==='delete').length,0,'changed confirmation cannot delete hidden new details')
    await setup.requestDeleteEvent(event());failDelete=true;await setup.confirmDeleteEvent();assert.ok(event());assert.equal(setup.modal,'delete-event');assert.match(setup.error,/changed on Nextcloud/)
    failDelete=false
    const deleteEvent=api.deleteEvent
    let releaseDelete
    api.deleteEvent=input=>new Promise(resolve=>{releaseDelete=()=>resolve(deleteEvent(input))})
    const confirmedDelete=setup.confirmDeleteEvent()
    while(!releaseDelete)await new Promise(resolve=>setImmediate(resolve))
    assert.equal(setup.modal,'delete-event','deletion waits for confirmation from the native host')
    assert.ok(event())
    releaseDelete()
    await confirmedDelete
    assert.equal(setup.modal,null)
    assert.equal(event(),undefined);assert.ok(card());assert.equal(setup.state.workspace.relations[0].toId,'event','linked work and unresolved metadata stay intact')
    const task=()=>setup.state.records.find(record=>record.id==='new-task')
    setup.selectedId=task().id
    await setup.requestDeleteTask(task());assert.equal(setup.modal,'delete-task');assert.equal(setup.deleteTaskDraft.source,'Tasks')
    assert.equal(calls.some(([operation])=>operation==='deleteTask'),false,'opening the dialog does not delete the task')
    task().etag='"newer-version"';await setup.confirmDeleteTask();assert.equal(setup.deleteTaskChanged,true)
    assert.equal(calls.some(([operation])=>operation==='deleteTask'),false,'a changed revision requires another confirmation')
    setup.closeModal();task().etag='"task-revision"';await setup.requestDeleteTask(task())
    setup.state.connection.username='other';await setup.confirmDeleteTask();assert.equal(setup.deleteTaskChanged,true)
    assert.equal(calls.some(([operation])=>operation==='deleteTask'),false,'switching accounts invalidates the confirmation')
    setup.state.connection.username='fixture';assert.equal(setup.deleteTaskChanged,true)
    setup.closeModal();await setup.requestDeleteTask(task());await setup.confirmDeleteTask();assert.equal(task(),undefined)
    assert.deepEqual(calls.find(([operation])=>operation==='deleteTask')[1],{id:'new-task',etag:'"task-revision"',expectedAccount:{serverUrl:'https://cloud.example.test',username:'fixture'}})
    setup.state.storage={...setup.state.storage,syncStatus:'error',errorCode:'TIMEOUT'}
    assert.equal(setup.connectionNoticePresentation,'indicator');setup.syncing=true;await setup.openSyncDetails();assert.equal(setup.modal,'settings');assert.equal(setup.settingsContentReady,false);assert.deepEqual(scrolls,[])
    await nextTick();const callbacks=[...frames.values()];frames.clear();callbacks.forEach(fn=>fn(0));await new Promise(resolve=>setTimeout(resolve,0));await nextTick()
    assert.equal(setup.settingsContentReady,true);assert.equal(setup.calendarColorsOpen,false);assert.deepEqual(scrolls,['.planner-storage-settings'])
    setup.state.storage.errorCode='CACHE_WRITE';assert.equal(setup.connectionNoticePresentation,'banner');setup.syncing=false;setup.closeModal()
    await setup.openSyncDetails();setup.closeModal();await nextTick();const obsolete=[...frames.values()];frames.clear();obsolete.forEach(fn=>fn(0));await new Promise(resolve=>setTimeout(resolve,0));assert.equal(setup.settingsContentReady,false,'closing cancels deferred settings mount')
    setup.modal='settings';setup.state.storage={syncStatus:'conflict',errorCode:'PLANNER_OVERLAP'};setup.state.revision=3
    setup.state.plannerConflict={revision:3,paths:['spaces[fictional].name']}
    await setup.resolvePlannerConflict('local',2);assert.equal(calls.some(([operation])=>operation==='resolveWorkspaceConflict'),false)
    await setup.resolvePlannerConflict('remote',3)
    assert.deepEqual(calls.find(([operation])=>operation==='resolveWorkspaceConflict'),['resolveWorkspaceConflict','remote',3,{serverUrl:'https://cloud.example.test',username:'fixture'}])
    assert.equal(setup.state.plannerConflict,undefined);setup.closeModal()
    let projections=0;const observing=effect(()=>{setup.model;projections++})
    const stableMapping=setup.effectiveMapping, stableTasks=setup.cardTaskLookup
    for(let i=0;i<5;i++)setup.state={...setup.state,statuses:setup.state.statuses.map(status=>({...status,count:i}))}
    assert.equal(projections,1,'fresh host containers with only status changes reuse the projection')
    assert.equal(setup.effectiveMapping,stableMapping)
    assert.equal(setup.cardTaskLookup,stableTasks)
    for(let i=0;i<30;i++)setup.state.connection={...setup.state.connection,restoreError:`Progress ${i}`}
    assert.equal(projections,1,'connection-only progress does not rebuild the planner projection')
    setup.state.collections=[...setup.state.collections,{id:'new',source:'deck',title:'New source'}];assert.equal(projections,2,'source collection changes still invalidate mapping projections');stop(observing)
    const template=await readFile(new URL('../packages/ui/src/App.vue',import.meta.url),'utf8')
    assert.match(template,/v-if="selected.kind==='event'" class="button danger" :disabled="!canDeleteEvent/);assert.match(template,/event-delete-reason/);assert.match(template,/<EventSummary/);
    assert.match(template,/@click="requestDeleteTask\(selected\)"/)
    assert.match(template,/<PlannerConflictReview v-if="api.resolveWorkspaceConflict&&state.plannerConflict"/)
    assert.match(template,/<SyncNotice v-if="connectionNotice&&connectionNoticePresentation==='banner'"/)
    assert.match(template,/class="icon-button sync-button"[^>]*@click="openSyncDetails"/)
    assert.doesNotMatch(template.match(/<button class="icon-button sync-button"[^>]+>/)[0],/:disabled=/)
    assert.match(template,/<template v-if="calendarColorsOpen">/)

    setup.now=new Date('2026-11-23T12:00:00Z')
    setup.state.records.push(
      {id:'earlier-task',kind:'task',source:'tasks',collectionId:'tasks',title:'Completed earlier',completed:true,completedAt:'2026-11-09T11:59:59Z'},
      {id:'cutoff-task',kind:'task',source:'tasks',collectionId:'tasks',title:'Completed at cutoff',completed:true,completedAt:'2026-11-09T12:00:00Z'},
    )
    const visible=id=>setup.model.records.some(record=>record.id===id)
    setup.setView('timeline')
    assert.equal(setup.completedDays,14)
    assert.equal(visible('earlier-task'),false)
    assert.equal(visible('cutoff-task'),true)
    setup.now=new Date('2026-11-23T12:00:00.001Z')
    assert.equal(visible('cutoff-task'),false,'elapsed retention ends after the inclusive instant')
    setup.now=new Date('2026-11-23T12:00:00Z')
    assert.equal(visible('cutoff-task'),true,'clock rollback restores eligible work')
    setup.setView('board')
    assert.equal(setup.completedDays,0,'Board keeps its own persisted preference')
    assert.equal(visible('cutoff-task'),false)
    await setup.jumpLinked({id:'earlier-task',view:'timeline'})
    assert.equal(setup.settings.view,'board','jump preflight respects the Timeline cutoff')
    assert.match(setup.toast,/hidden by its filters/)
    setup.setView('timeline')
    setup.changeCompletionHistory(null)
    assert.equal(visible('earlier-task'),true)
    assert.equal(storage.get('nextspace-timeline-completed-days'),'null')
    assert.equal(storage.get('nextspace-board-completed-days'),'0')
    assert.equal(setup.authEntry.canSwitchDirect,true)
    setup.state.connection={...setup.state.connection,connected:false,reconnectRequired:true}
    assert.equal(setup.authEntry.canSwitchDirect,true)
    setup.modal='settings';setup.login.serverUrl='https://other.example.test'
    await setup.beginLogin(true)
    assert.deepEqual(calls.find(([operation])=>operation==='beginLogin'),['beginLogin','https://cloud.example.test',{sameAccount:true}])
    assert.equal(setup.loginWaiting,true)
    pollError=Object.assign(new Error('Direct HTTPS did not respond.'),{code:'TIMEOUT'})
    await setup.pollLogin()
    assert.equal(setup.loginWaiting,true)
    assert.match(setup.loginCheckError,/Check sign-in/)
    assert.equal(setup.authEntry.methodLabel,'Nextcloud Files connection')
    pollError=undefined
    let releasePoll
    pollWait=new Promise(resolve=>{releasePoll=resolve})
    setup.regainFocus(new Event('nextspace:resume'))
    await setup.pollLogin()
    assert.deepEqual(calls.filter(([operation])=>operation==='pollLogin'),[['pollLogin','fixture-flow'],['pollLogin','fixture-flow']])
    releasePoll()
    await nextTick();await nextTick()
    assert.equal(setup.loginWaiting,false)
    assert.equal(setup.modal,'settings')
    assert.equal(setup.authEntry.methodLabel,'Direct connection to Nextcloud')
    assert.equal(setup.authEntry.canSwitchDirect,undefined)
    assert.equal(calls.some(([operation])=>operation==='refresh'),false,'the Android host owns the post-sign-in refresh')

    setup.closeModal()
    const space={id:'navigation-during-sync',name:'During sync',color:'#0077aa',collectionIds:['tasks']}
    setup.state.workspace.spaces.push(space)
    setup.busy=true
    setup.setScope(space.id)
    assert.equal(setup.settings.scopeId,space.id,'selection stays local when a save is busy')
    setup.setView('calendar')
    assert.equal(setup.settings.view,'calendar','page selection does not wait for a save')
    setup.openSettings()
    assert.equal(setup.modal,'settings')
    setup.setView('timeline')
    assert.equal(setup.settings.view,'calendar','navigation preserves an open dialog')
    setup.closeModal()
    assert.equal(setup.modal,null,'settings can close while another operation is busy')
    setup.setScope('all')
    setup.state.workspace.spaces.pop()
    setup.busy=false

    setup.setView('overview')
    setup.now=new Date(2026,10,24,9,15)
    const morning=setup.model
    setup.now=new Date(2026,10,24,9,16)
    assert.equal(setup.model,morning,'minute ticks do not reselect the overview')
    setup.now=new Date(2026,10,25,0,1)
    assert.notEqual(setup.model,morning,'crossing midnight updates the overview')
    setup.setView('timeline');setup.changeCompletionHistory(14)
    const timeline=setup.model
    setup.now=new Date(2026,10,25,0,2)
    assert.equal(setup.model,timeline,'a finite cutoff reuses selection until a completion expires')
    setup.now=new Date(2026,10,26,0,2)
    assert.notEqual(setup.model,timeline,'a new civil day refreshes the buckets even with a finite cutoff')

    let finishUnlink
    api.removeDeckAttachment=async input=>{calls.push(['unlink',input]);return new Promise(resolve=>{finishUnlink=resolve})}
    setup.modal=null;setup.selectedId='card'
    const knownAttachments=[{id:'file-share',name:'Review brief',type:'file'}]
    const unlink=setup.removeDeckAttachment('card','file-share',knownAttachments)
    assert.equal(setup.selectedAttachmentPending,true)
    await setup.removeDeckAttachment('card','file-share')
    assert.equal(calls.filter(([operation])=>operation==='unlink').length,1,'a card does not start a duplicate detach')
    assert.equal(setup.canComplete(card()),true)
    await setup.complete(card())
    assert.deepEqual(calls.find(([operation])=>operation==='completeCard'),['completeCard',true])
    await setup.closeInspector()
    assert.equal(setup.selectedId,null,'closing does not wait for detach confirmation')
    setup.selectedId='card'
    assert.deepEqual(setup.selectedConfirmedAttachments,knownAttachments,'reopening while pending retains the last confirmed list')
    setup.selectedId='event'
    finishUnlink({attachments:[]})
    await unlink
    assert.equal(setup.selectedId,'event')
    assert.equal(setup.selectedConfirmedAttachments,undefined)
    assert.match(setup.toast,/Attachment removed/)
    setup.selectedId='card'
    assert.deepEqual(setup.selectedConfirmedAttachments,[])
    assert.equal(setup.selectedAttachmentPending,false)
    let failUnlink
    api.removeDeckAttachment=async()=>new Promise((_,reject)=>{failUnlink=reject})
    const failed=setup.removeDeckAttachment('card','file-share',knownAttachments)
    await setup.closeInspector()
    failUnlink(new Error('Deck did not confirm the attachment removal.'))
    await failed
    assert.match(setup.error,/Deck did not confirm/,'the error stays visible after closing the inspector')
    assert.equal(setup.attachmentRemovals.length,0)

    host.queuedNativeOperations=['setCardCompleted','createTask']
    setup.state.queuedNativeOperations=host.queuedNativeOperations
    host.connection.connected=false;setup.state.connection.connected=false
    host.records.find(item=>item.id==='card').localEdit=true
    card().localEdit=true;card().readonly=true
    assert.equal(setup.canComplete(card()),true,'a known card can be saved on the device while offline')
    api.setCardCompleted=async({completed})=>{
      host.records.find(item=>item.id==='card').completed=completed
      host.pendingNativeEdits=[{id:'saved-card-edit',recordId:'card',operation:'setCardCompleted',status:'waiting'}]
      return {...structuredClone(host),queuedNativeEditId:'saved-card-edit'}
    }
    await setup.complete(card())
    assert.equal(setup.pendingNativeEdits[0].status,'waiting')
    assert.equal(setup.toast,'Saved on this device. Nextcloud sync will follow.')
    setup.dismissToast()
    assert.equal(setup.toast,'','dismissing save feedback does not discard the queued edit')
    assert.equal(setup.pendingNativeEdits[0].status,'waiting')
    assert.equal(card().completed,false)
    const tasks=setup.state.collections.find(item=>item.id==='tasks')
    tasks.localEdit=true;tasks.readonly=true
    host.collections.find(item=>item.id==='tasks').localEdit=true
    api.createTask=async input=>{
      assert.equal(input.requireRemote,false,'an eligible task explicitly requests local admission')
      assert.deepEqual(input.expectedAccount,{serverUrl:host.connection.serverUrl,username:host.connection.username})
      host.records.push({id:'provisional',kind:'task',source:'tasks',collectionId:'tasks',readonly:true,title:input.title})
      host.pendingNativeEdits.push({id:'saved-new-task',recordId:'provisional',operation:'createTask',status:'waiting'})
      return {...structuredClone(host),createdRecordId:'provisional',queuedNativeEditId:'saved-new-task'}
    }
    assert.equal(await setup.openCapture('task'),true)
    assert.equal(setup.captureAccess('task','tasks').canSubmit,true)
    assert.equal(setup.captureAccess('task','tasks',undefined,true).canSubmit,false,'a create that needs linked follow-up still requires a live source')
    const queuedCreate=api.createTask
    api.createTask=async()=>{throw new Error('Could not commit the local change')}
    const draft={type:'task',title:'Queued task',collectionId:'tasks',content:''}
    await setup.capture(draft)
    assert.equal(setup.modal,'capture','a failed local commit keeps the form')
    let releaseCreate
    api.createTask=input=>new Promise(resolve=>{releaseCreate=()=>resolve(queuedCreate(input))})
    const submitted=setup.capture(draft)
    while(!releaseCreate)await new Promise(resolve=>setImmediate(resolve))
    assert.equal(setup.modal,'capture','an outstanding request does not dismiss the form')
    releaseCreate()
    await submitted
    assert.equal(setup.modal,null,'durable local acceptance dismisses before network confirmation')
    const provisional=setup.state.records.find(item=>item.id==='provisional')
    assert.ok(provisional)
    assert.equal(await setup.openRecord(provisional),false,'a provisional item cannot start native or shared follow-up operations')

    let finishBatch, batch
    api.queueCardTasks=input=>{batch=input;return new Promise(resolve=>{finishBatch=resolve})}
    host.connection.authorizationMethod='direct'
    const checklistEntry={key:'checklist-'+ '0'.repeat(64),receipt:{version:1,collectionId:'tasks',requestId:'12345678-abcd-8123-8123-123456789abc',title:'Prepare schedule',description:'',completed:false,checklist:{text:'prepare schedule',occurrence:1}}}
    const priorTask={id:'prior-checklist-task',kind:'task',source:'tasks',collectionId:'tasks',title:'Confirm schedule',identity:{source:'tasks',key:'tasks:prior-checklist-task'}}
    const priorEntry={key:'checklist-'+ '1'.repeat(64),receipt:{...checklistEntry.receipt,requestId:'22345678-abcd-8123-8123-123456789abc',title:priorTask.title,checklist:{text:'confirm schedule',occurrence:1},taskIdentityKey:priorTask.identity.key}}
    host.records.push(priorTask)
    host.workspace.properties.card={...host.workspace.properties.card,cardTasks:{[priorEntry.key]:priorEntry.receipt}}
    setup.applyState(structuredClone(host))
    setup.hostSync={restoring:true};setup.selectedId='card';setup.dismissToast()
    assert.equal(setup.metadataLocked,true)
    await setup.openCardTasks('checklist')
    assert.equal(setup.modal,'card-tasks','the local checklist remains available during independent history work')
    const pendingBatch=setup.submitCardTasks([priorEntry,checklistEntry])
    assert.deepEqual(batch,{cardId:'card',entries:[checklistEntry],expectedAccount:{serverUrl:host.connection.serverUrl,username:host.connection.username}})
    assert.equal(setup.modal,'card-tasks')
    assert.equal(setup.toast,'','a local save is acknowledged only after the journal transaction commits')
    const receipt={id:'queued-checklist',operation:'createTask',status:'waiting',checklistKey:checklistEntry.key,checklistCardId:'card',title:checklistEntry.receipt.title}
    host.pendingNativeEdits.push(receipt)
    finishBatch(structuredClone(host))
    await pendingBatch
    assert.equal(setup.modal,null)
    assert.match(setup.toast,/sync in the background/)
    assert.deepEqual([...setup.pendingCardTasks.get('card')],[{key:checklistEntry.key,title:checklistEntry.receipt.title}])
    // A move can still be entering local storage when the inspector's delete
    // action is pressed. Hold it and an unrelated item independently.
    setup.hostSync={}
    host.nativeOperations=['deleteTask','deleteEvent','updateRecordDates']
    host.queuedNativeOperations=[...host.nativeOperations]
    host.statuses.forEach(row=>row.state='cached')
    host.pendingNativeEdits=[]
    host.records.push({id:'local-event',kind:'event',source:'calendar',collectionId:'calendar',title:'Review',localEdit:true,etag:'"event-1"',start:'2026-11-03T11:00:00Z',end:'2026-11-03T11:30:00Z'},
      {id:'local-task',kind:'task',source:'tasks',collectionId:'tasks',title:'Report',localEdit:true,etag:'"task-1"'})
    setup.applyState(structuredClone(host))
    setup.selectedId='local-event'
    const getLocal=id=>setup.state.records.find(row=>row.id===id)
    const hold=Promise.withResolvers(),unrelated=Promise.withResolvers(),persist=Promise.withResolvers()
    const other=setup.saveSourceEdit('local-task',{title:'Weekly report'},()=>unrelated.promise)
    const move=setup.saveSourceEdit('local-event',{start:'2026-11-03T11:15:00Z'},()=>hold.promise)
    const request=setup.requestDeleteEvent(getLocal('local-event'))
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(setup.modal,null)
    Object.assign(host.records.find(r=>r.id==='local-event'),{start:'2026-11-03T11:15:00Z',etag:'"event-2"'})
    host.pendingNativeEdits=[{id:'one',operation:'updateRecordDates',recordId:'local-event',status:'sending'}]
    hold.resolve({...structuredClone(host),queuedNativeEditId:'one'})
    await move
    await request
    assert.equal(setup.modal,'delete-event')
    assert.equal(setup.deleteEventChanged,false)
    const deleteInputs=[]
    api.deleteEvent=input=>{deleteInputs.push(input);return persist.promise}
    const deleting=setup.confirmDeleteEvent()
    await setup.confirmDeleteEvent()
    assert.equal(setup.modal,'delete-event')
    assert.deepEqual(deleteInputs,[{id:'local-event',etag:'"event-2"',expectedAccount:{serverUrl:host.connection.serverUrl,username:host.connection.username},requireRemote:false}])
    host.pendingNativeEdits.push({id:'two',operation:'deleteEvent',recordId:'local-event',status:'pending'})
    host.records=host.records.filter(r=>r.id!=='local-event')
    persist.resolve({...structuredClone(host),queuedNativeEditId:'two'})
    await deleting
    assert.equal(setup.modal,null)
    assert.equal(getLocal('local-event'),undefined)
    assert.equal(getLocal('local-task').title,'Weekly report')
    assert.match(setup.toast,/Waiting for Nextcloud/)
    host.records.find(r=>r.id==='local-task').title='Weekly report'
    unrelated.resolve(structuredClone(host))
    await other
    setup.selectedId='local-task'
    await setup.requestDeleteTask(getLocal('local-task'))
    assert.equal(setup.modal,'delete-task')
    api.deleteTask=async()=>{throw new Error('Storage unavailable')}
    await setup.confirmDeleteTask()
    assert.match(setup.error,/Storage unavailable/)
    assert.equal(setup.modal,'delete-task')
    assert.ok(getLocal('local-task'))
  }finally{app?.unmount();await server.close();for(const [name,descriptor] of originals){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name]}}
})
