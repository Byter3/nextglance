import test from 'node:test'
import assert from 'node:assert/strict'
import {plannerFixture} from '../../tests/fixtures.mjs'
import {floatingWindowConfig} from '@nextspace/core/floating-windows.mjs'
import {widgetCaptureContext,widgetPlannerContext,validateWidgetIntent,widgetNavigation} from '@nextspace/core/widgets.mjs'
import {captureOptions,checkedCapture,saveFloatingCapture} from '../electron/floating-capture.mjs'

const options={accountKey:'fixture',now:Date.UTC(2026,6,6),locale:'en-GB',timeZone:'UTC'}
const configFor=(page,selected,kinds)=>floatingWindowConfig({title:'Fixture',scopeId:'all',page,
  options:{sourceMode:'selected',collectionIds:selected,kinds}},options.accountKey)
test('opening a global widget and creating from it require no record access, even during startup',()=>{
  const state=plannerFixture(), config=configFor('calendar',['calendar-work'],['event'])
  const {widgetId,accountKey,generation}=config
  Object.defineProperty(state,'records',{get(){throw Error('must not enumerate the calendar')}})
  const validate=action=>validateWidgetIntent({widgetId,accountKey,generation,action},config,state,options)
  assert.deepEqual(widgetCaptureContext(state,config,options).collections.map(c=>c.id),['calendar-work'])
  assert.deepEqual(widgetNavigation(validate('open')),{page:'calendar',scopeId:'all'})
  assert.equal(validate('create').collectionId,'calendar-work')
  state.collections.find(c=>c.id==='calendar-work').readonly=true
  assert.equal(validate('open').ok,true)
  assert.equal(validate('create').ok,false)
  state.collections=state.collections.filter(c=>c.id!=='calendar-work')
  assert.equal(validate('open').ok,false)
  assert.equal(validate('create').ok,false)
})
test('launch source checks match full projection for Spaces, associations, projects and pinned notes',()=>{
  const state=plannerFixture()
  const check=(config,expected)=>{
    const full=widgetPlannerContext(state,config,options), fast=widgetCaptureContext(state,config,options)
    assert.equal(fast.ok,expected)
    assert.equal(fast.ok,full.ok)
    assert.equal(fast.message,full.message)
    assert.deepEqual(fast.collections,full.collections)
  }
  const work={...configFor('list',['tasks-personal'],['task']),scopeId:'space-work'}
  check(work,false)
  state.workspace.projects[0].recordIds=['task-personal']
  check(work,true)
  check({...work,scopeId:'space-missing'},false)
  check({...work,projectIds:['project-gig']},true)
  check({...work,scopeId:'space-personal',projectIds:['project-gig']},false)
  check({...work,accountKey:'former'},false)
  state.workspace.projects[0].archived=true
  check({...work,projectIds:['project-gig']},false)
  const note={...configFor('notes',['notes'],['note']),noteId:'note-brief'}
  check(note,true)
  check({...note,query:'will not match'},false)
  check({...note,noteId:'gone'},false)
})
test('floating card capture forwards High priority and keeps a confirmed creation when the label needs attention',async()=>{
  const state=plannerFixture(),board=state.collections.find(row=>row.source==='deck')
  board.stacks=[{id:'one',title:'Planning'}]
  const current=()=>captureOptions(state,{options})
  const outcome=await saveFloatingCapture({type:'card',title:'New card',content:'',collectionId:board.id,stackId:'one',highPriority:true},{
    current,getState:()=>state,handlers:{createCard:async request=>{
      assert.equal(request.highPriority,true)
      return {createdRecordId:'confirmed',creationWarning:'Label missing.'}
    }}
  })
  assert.equal(outcome.createdRecordId,'confirmed')
  assert.equal(outcome.warning,'Label missing.')
})
test('restricted note folders cannot be redirected; picker data excludes native bodies and URLs',()=>{
  const state=plannerFixture(),folder=state.collections.find(row=>row.source==='notes')
  folder.remote={category:'Studio',href:'https://example.invalid/private-source'}
  const config=configFor('notes',[folder.id],['note'])
  const context=captureOptions(state,{config,options})
  assert.deepEqual(context.records,[])
  assert.deepEqual(context.collections[0].remote,{category:'Studio'})
  const draft={type:'note',title:'Fixture entry',content:'**Description**',category:'Studio',collectionId:folder.id,newTags:['Review']}
  assert.equal(checkedCapture(draft,context).method,'createNote')
  assert.throws(()=>checkedCapture({...draft,category:'Other'},context),/folder in this window/)
  assert.throws(()=>checkedCapture({...draft,type:'task'},context),/available item type/)
})
test('a saved floating task can use its local queue; linked work requires verified access',()=>{
  const state=plannerFixture(),collection=state.collections.find(row=>row.source==='tasks')
  state.queuedNativeOperations=['createTask']
  state.statuses=state.statuses.map(s=>s.source==='tasks'?{...s,state:'unavailable'}:s)
  const cfg=configFor('list',[collection.id],['task']),context=captureOptions(state,{config:cfg,options})
  const draft={type:'task',title:'Queue fixture',content:'- [ ] Review',collectionId:collection.id,tags:['Today'],due:'2026-07-07'}
  assert.equal(checkedCapture(draft,context).fields.requireRemote,false)
  assert.throws(()=>checkedCapture({...draft,dependencies:[{targetId:context.records[0].id,direction:'incoming'}]},context),/verify this source/)
  assert.throws(()=>checkedCapture({...draft,collectionId:'another-list'},context),/writable destination/)
})
test('an accepted native create retains its identity when tag or dependency work remains',async()=>{
  const state=plannerFixture(),context=()=>captureOptions(state,{options})
  const note=await saveFloatingCapture({type:'note',title:'A note',content:'**Text**',category:'Studio',newTags:['Today']},{
    current:context,getState:()=>state,handlers:{createNote:async()=>({createdRecordId:'confirmed-note',creationWarning:'Tagging failed.',pendingNoteTags:{newTags:['Today']}})}})
  assert.equal(note.createdRecordId,'confirmed-note')
  assert.deepEqual(note.pendingNoteTags,{newTags:['Today']})
  const target=state.records.find(r=>r.kind==='task')
  const outcome=await saveFloatingCapture({type:'task',title:'Review',content:'',collectionId:target.collectionId,dependencies:[{targetId:target.id,direction:'incoming'}]},{
    current:context,getState:()=>state,handlers:{createTask:async()=>({createdRecordId:'a-confirmed-task'})}})
  assert.equal(outcome.createdRecordId,'a-confirmed-task')
  assert.match(outcome.warning,/item was created/)
})

test('an item window keeps its original group; native acceptance precedes adding group membership',async()=>{
  const state=plannerFixture(),parent=state.records.find(r=>r.id==='card-mine'),collection=state.collections.find(r=>r.source==='tasks')
  state.workspace.projects.push({id:'group-fixture',name:'Review group',spaceId:'space-work',collectionIds:[],recordIds:[parent.id],categoryIds:[]})
  state.queuedNativeOperations=['createTask']
  const context=()=>captureOptions(state,{item:parent,scopeId:'group-fixture',options})
  const draft={type:'task',title:'Review',content:'',collectionId:collection.id}
  const writes=[]
  const result=await saveFloatingCapture(draft,{current:context,getState:()=>state,handlers:{
    createTask:async request=>{writes.push('native');assert.equal(request.requireRemote,true);state.records.push({id:'new-task',source:'tasks',kind:'task',title:'Review',collectionId:collection.id});return {createdRecordId:'new-task'}},
    saveWorkspace:async workspace=>{writes.push('membership');assert.deepEqual(workspace.projects.at(-1).recordIds,[parent.id,'new-task'])}
  }})
  assert.deepEqual(writes,['native','membership'])
  assert.equal(result.warning,'')
  state.workspace.projects.pop()
  assert.throws(context,/unavailable/)
})
