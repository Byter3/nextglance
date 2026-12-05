import assert from 'node:assert/strict'
import test from 'node:test'
import {floatingChanges,floatingFreshness,floatingNeedsContent} from '../electron/floating-changes.mjs'
import {floatingItems} from '../electron/floating-items.mjs'
import {FloatingWorker} from '../electron/floating-worker.mjs'
import {plannerFixture} from '../../tests/fixtures.mjs'

test('one unrelated note edit leaves every work window idle, its sticky and Notes list update',()=>{
  const state=plannerFixture(), after=structuredClone(state)
  const note=after.records.find(r=>r.kind==='note'),card=after.records.find(r=>r.kind==='card')
  note.title+=' updated'
  const changes=floatingChanges(state,after)
  assert.deepEqual([...changes.ids],[note.id])
  for (const page of ['calendar','timeline','list','board']) assert.equal(floatingNeedsContent(changes,{data:{}},page),false)
  assert.equal(floatingNeedsContent(changes,{data:{}},'notes'),true)
  const child=record=>({item:true,recordId:record.id,data:{record}})
  assert.equal(floatingNeedsContent(changes,child(floatingItems(state,[card.id])[0])),false)
  assert.equal(floatingNeedsContent(changes,child(note)),true)
})

test('freshness has its own update, and losing access invalidates content',()=>{
  const state=plannerFixture(),fresh=structuredClone(state)
  const stamp='2026-12-03T10:00:00Z'
  fresh.statuses.find(row=>row.source==='calendar').lastSyncedAt=stamp
  assert.equal(floatingChanges(state,fresh).ids.size,0)
  assert.equal(floatingFreshness(fresh,{verifiedSources:['calendar']}).sourceVerifiedAt,stamp)
  fresh.statuses.find(row=>row.source==='calendar').permissionDenied=true
  assert.equal(floatingChanges(state,fresh),null)
})

test('the production worker carries current note edit access and pending checklist receipts into child windows',async()=>{
  const state=plannerFixture(), worker=new FloatingWorker()
  const card=state.records.find(r=>r.kind==='card'),note=state.records.find(r=>r.kind==='note')
  state.connection.connected=true
  state.pendingNativeEdits=[{title:'Queued child',status:'pending',checklistCardId:card.id,checklistKey:'fixture'}]
  note.readonly=false
  try {
    const result=await worker.run(state,[],{accountKey:'fixture',itemIds:[note.id,card.id]},undefined,'project',1)
    assert.equal(result.items[0].editable,true)
    assert.deepEqual(result.items[1].pending,[{title:'Queued child',key:'fixture'}])
    state.connection.connected=false
    const disconnected=await worker.run(state,[],{accountKey:'fixture',itemIds:[note.id]},undefined,'project',2)
    assert.equal(disconnected.items[0].editable,false)
  }finally{worker.close()}
})

test('the card window follows explicit children, shows dependencies independently and parses native checklists',()=>{
  const state=plannerFixture()
  const card=state.records.find(r=>r.id==='card-mine'),child=state.records.find(r=>r.id==='task-today')
  const approval=state.records.find(r=>r.id==='task-personal')
  card.body='- [x] Deliver\n- [ ] Review'
  card.identity={source:'deck',key:'card-key'}
  state.workspace.properties[child.id]={subtaskParentKey:'card-key'}
  state.workspace.relations.push({id:'approval',type:'depends_on',fromId:card.id,toId:approval.id})
  const record=floatingItems(state,[card.id])[0]
  assert.deepEqual(record.subtasks.map(r=>r.id),[child.id])
  assert.ok(record.dependencies.some(r=>r.incoming&&r.id===approval.id))
  assert.deepEqual(record.checklist.map(r=>r.checked),[true,false])
  const after=structuredClone(state);after.records.find(r=>r.id===child.id).completed=true
  assert.equal(floatingNeedsContent(floatingChanges(state,after),{item:true,recordId:card.id,data:{record}}),true)
})

test('renaming an attached task updates only Notes windows showing its label',()=>{
  const state=plannerFixture(), after=structuredClone(state)
  after.records.find(r=>r.id==='task-today').title='Renamed review'
  const change=floatingChanges(state,after)
  const windowFor=id=>({data:{config:{},view:{rows:[{kind:'note',attachmentIds:[id]}]}}})
  assert.equal(floatingNeedsContent(change,windowFor('task-today'),'notes'),true)
  assert.equal(floatingNeedsContent(change,windowFor('task-personal'),'notes'),false)
})
