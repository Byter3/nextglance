import assert from 'node:assert/strict'
import test from 'node:test'
import {floatingChanges,floatingFreshness,floatingNeedsContent} from '../electron/floating-changes.mjs'
import {floatingItems} from '../electron/floating-items.mjs'
import {FloatingWorker} from '../electron/floating-worker.mjs'
import {plannerFixture} from '../../tests/fixtures.mjs'
import {createFloatingProjector,projectFloatingWindows} from '@nextspace/core/widgets.mjs'

test('publications cache only immutable ranges and rebuild selections after an account, time zone or generation change',()=>{
  const state=plannerFixture(),project=createFloatingProjector()
  const options={accountKey:'fixture',now:Date.parse('2026-03-16T08:00:00Z'),timeZone:'UTC'}
  const configs=['calendar','timeline','list','board','notes'].map((page,i)=>({widgetId:i+1,page,accountKey:'fixture'}))
  const verify=(snapshot,settings)=>assert.deepEqual(project(snapshot,configs,settings),projectFloatingWindows(snapshot,configs,settings))
  verify(state,options)
  verify(state,{...options,now:options.now+86400000})
  verify(state,{...options,timeZone:'Pacific/Auckland'})
  verify({...state,workspace:{...state.workspace,relations:[]}},options)
  verify({...state,records:state.records.filter(record=>record.kind!=='event')},options)
  verify(state,{...options,accountKey:'other'})
})

test('sparse worker updates preserve full projection and never cross access, account or generation boundaries',async()=>{
  const before=plannerFixture(),worker=new FloatingWorker()
  const post=worker.worker.postMessage.bind(worker.worker),messages=[]
  worker.worker.postMessage=message=>{messages.push(message);post(message)}
  const options={accountKey:'fixture',now:Date.parse('2026-03-16T08:00:00Z'),timeZone:'UTC'}
  const configs=[{widgetId:1,page:'list',accountKey:'fixture',dateRange:'all'}]
  const after=structuredClone(before)
  after.records.find(row=>row.kind==='task').title='Changed at the source'
  const delta={...floatingChanges(before,after).delta,baseVersion:1}
  try{
    await worker.run(before,configs,options,undefined,'project',1)
    const result=await worker.run(after,configs,options,undefined,'project',2,delta)
    assert.deepEqual(result,projectFloatingWindows(after,configs,options))
    assert.equal(messages[1].snapshot.records,undefined)
    assert.equal(messages[1].patch.rows.length,1)
    await worker.run(before,configs,options,undefined,'project',3,delta)
    assert.equal(messages[2].snapshot.records,before.records)
    await worker.run(after,configs,{...options,accountKey:'other'},undefined,'project',3)
    assert.equal(messages[3].snapshot.records,after.records)
    const denied=structuredClone(before)
    denied.statuses[0].permissionDenied=true
    assert.equal(floatingChanges(before,denied),null)
    assert.equal(floatingChanges(denied,structuredClone(denied)).delta,undefined)
    assert.equal(floatingChanges(before,{...after,records:after.records.slice(1)}).delta,undefined)
  }finally{worker.close()}
})

test('an unrelated event and a progress-only update leave work-only pages idle while linked bookings still invalidate them',()=>{
  const before=plannerFixture()
  const after=structuredClone(before)
  const booking=after.records.find(row=>row.id==='event-other')
  booking.title='Changed booking'
  const child={data:{config:{kinds:['task','card']}}}
  assert.equal(floatingNeedsContent(floatingChanges(before,after),child,'board'),false)
  const edge={type:'scheduled_during',fromId:'task-today',toId:booking.id}
  before.workspace.relations.push(edge);after.workspace.relations.push(edge)
  assert.equal(floatingNeedsContent(floatingChanges(before,after),child,'board'),true)
  const progress={...after,pendingNativeEdits:[{id:'queue',status:'sending'}]}
  assert.equal(floatingNeedsContent(floatingChanges(after,progress),child,'board'),false)
  assert.equal(floatingChanges(after,{...progress,pendingNativeEdits:[{id:'queue',checklistCardId:'card'}]}),null)
})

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
