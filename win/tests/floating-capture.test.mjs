import test from 'node:test'
import assert from 'node:assert/strict'
import {plannerFixture} from '../../tests/fixtures.mjs'
import {floatingWindowConfig} from '@nextspace/core/floating-windows.mjs'
import {captureOptions,checkedCapture,saveFloatingCapture} from '../electron/floating-capture.mjs'

const options={accountKey:'fixture',now:Date.UTC(2026,6,6),locale:'en-GB',timeZone:'UTC'}
const configFor=(page,selected,kinds)=>floatingWindowConfig({title:'Fixture',scopeId:'all',page,
  options:{sourceMode:'selected',collectionIds:selected,kinds}},options.accountKey)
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
