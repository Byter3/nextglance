import test from 'node:test'
import assert from 'node:assert/strict'
import {allRelations,createPlannerWorkspace} from '@nextspace/core/planner.mjs'
import {boardTaskStacks} from '@nextspace/core/planning-order.mjs'
import {dependencyGroups} from '@nextspace/core/dependency-groups.mjs'
import {setSubtaskParent,subtaskCandidates,subtaskRelations,subtasksFor,timelineSubtasks} from '@nextspace/core/subtasks.mjs'
import {validateWorkspace} from '@nextspace/core/planner-schema.mjs'
import {checklistTaskCandidates,completeCardTaskReceipt,prepareCardTaskBatch,prepareCardTask} from '@nextspace/core/card-tasks.mjs'

const item = (id,source,kind,extra={}) => ({id,source,kind,title:id,identity:{source,key:source+':'+id},...extra})
const parent=item('film','deck','card',{body:'- [ ] Footage\n- [ ] Mix'}), sibling=item('release','deck','card')
const first=item('footage','tasks','task'), second=item('mix','tasks','task'), records=[parent,sibling,first,second]
const dependency=(fromId,toId,id='ordinary')=>({id,fromId,toId,type:'depends_on'})
function workspace(){return {...createPlannerWorkspace(),identities:records.map(r=>({id:r.id,...r.identity}))}}
const parents=w=>Object.fromEntries(subtaskRelations(w,records).map(e=>[e.fromId,e.toId]))
const claims=(id,taskIdentityKey)=>({version:1,requestId:id,taskIdentityKey,checklist:{text:'footage',occurrence:1}})

test('unmarked checklist receipts leave prerequisites and follow-ups in their own rows, including when the task is unavailable',()=>{
  const w=workspace(),receipt=claims('first',first.identity.key)
  w.properties[parent.id]={cardTasks:{old:receipt}}
  w.relations=[dependency(parent.id,first.id,'card-task-first'),dependency(second.id,parent.id)]
  const groups=[{records,children:[]}]
  for(const loaded of [records,[parent]]){
    const edges=allRelations(w,loaded)
    assert.deepEqual(edges,w.relations)
    assert.deepEqual(subtasksFor(parent.id,loaded,edges).children,[])
    assert.equal(timelineSubtasks(groups,edges).parentByTask.size,0)
    const {incoming,outgoing}=dependencyGroups(parent.id,loaded,edges)
    assert.deepEqual(incoming.map(edge=>edge.toId),[first.id])
    assert.deepEqual(outgoing.map(edge=>edge.fromId),[second.id])
  }
  const both=setSubtaskParent(w,records,first.id,parent.id)
  assert.deepEqual(parents(both),{footage:'film'})
  assert.equal(both.relations,w.relations)
  const detached=setSubtaskParent(both,records,first.id,null)
  assert.deepEqual(allRelations(detached,records),w.relations)
  const removedDependency={...both,relations:[w.relations[1]]}
  assert.deepEqual(parents(removedDependency),{footage:'film'})
  assert.equal(dependencyGroups(parent.id,records,allRelations(removedDependency,records)).incoming.length,0)
})

test('only marked completed receipts claim parents; conflicting claims require an explicit assignment',()=>{
  const w=workspace()
  w.properties[parent.id]={cardTasks:{old:claims('first',first.identity.key)}}
  w.properties[sibling.id]={cardTasks:{new:claims('second',first.identity.key)},checklistSubtasks:{new:true}}
  w.relations=[dependency(parent.id,first.id,'card-task-first')]
  assert.deepEqual(parents(w),{footage:'release'})
  w.properties[parent.id].checklistSubtasks={old:true}
  assert.deepEqual(parents(w),{})
  const chosen=setSubtaskParent(w,records,first.id,parent.id)
  assert.deepEqual(parents(chosen),{footage:'film'})
  assert.deepEqual(parents(setSubtaskParent(chosen,records,first.id,null)),{})
})

test('manual parent, detach and change affect only hierarchy, with unavailable endpoints preserved',()=>{
  const w=workspace();w.properties.footage={estimate:30};w.relations=[dependency(sibling.id,first.id)]
  const linked=setSubtaskParent(w,records,first.id,parent.id), edges=allRelations(linked,records)
  assert.equal(validateWorkspace(linked).properties.footage.subtaskParentKey,'deck:film')
  assert.deepEqual(subtasksFor(first.id,[first],edges).parent,{id:'film',record:null})
  assert.deepEqual(subtaskCandidates(first,records,edges).map(r=>r.id),['release'])
  assert.deepEqual(subtaskCandidates(sibling,records,edges).map(r=>r.id),['mix'])
  assert.strictEqual(setSubtaskParent(linked,records,first.id,parent.id),linked)
  const moved=setSubtaskParent(linked,records,first.id,sibling.id)
  const detached=setSubtaskParent(moved,records,first.id,null)
  assert.deepEqual(detached.properties.footage,{estimate:30, subtaskParentKey:null})
  assert.deepEqual(parents(detached),{})
  assert.equal(detached.relations,w.relations)
  assert.throws(()=>setSubtaskParent(w,records,parent.id,sibling.id),/available task/)
  assert.throws(()=>setSubtaskParent(w,records,first.id,second.id),/Deck card/)
  assert.throws(()=>validateWorkspace({...w,properties:{film:{checklistSubtasks:{missing:true}}}}),/checklist receipt/)
})

test('new checklist membership publishes with its receipt, respects checklist order, manual sibling order and visible endpoints',async()=>{
  let w=workspace()
  const tasks=await checklistTaskCandidates({workspace:w,records,card:parent})
  const entries=await Promise.all(tasks.map(candidate=>prepareCardTask({workspace:w,card:parent,collectionId:'tasks-list',candidate})))
  w=(await prepareCardTaskBatch({workspace:w,records},parent.id,[entries[1],entries[0]])).workspace
  for(const [index,task] of [first,second].entries())w=completeCardTaskReceipt(w,records,parent.id,entries[index],task).workspace
  w.relations.push(dependency(sibling.id,first.id))
  const edges=allRelations(w,records), groups=records.map(record=>({records:[record],children:[]}))
  assert.deepEqual(subtasksFor(parent.id,records,edges).children.map(p=>p.id),['footage','mix'])
  assert.deepEqual(timelineSubtasks(groups,edges,['mix']).childrenByCard.get('film').map(r=>r.id),['mix','footage'])
  assert.equal(timelineSubtasks(groups.slice(1),edges).parentByTask.size,0)
  const stacks=boardTaskStacks(records,edges)
  assert.deepEqual(stacks.byCard.film.subtasks.map(r=>r.id),['footage','mix'])
  assert.equal(stacks.byCard.release,undefined)
  assert.equal(boardTaskStacks(records.slice(1),edges).parentByTask.footage,undefined)
  assert.deepEqual(edges.filter(e=>e.type==='depends_on'),w.relations)
})

test('pending checklist requests authored by older builds retain dependency intent and replay deliberate removal',async()=>{
  let w=workspace()
  const [candidate]=await checklistTaskCandidates({card:parent,workspace:w,records})
  const {subtask,...legacy}=await prepareCardTask({workspace:w,card:parent,candidate,collectionId:'tasks-list'})
  assert.equal(subtask,true)
  w=(await prepareCardTaskBatch({workspace:w,records},parent.id,[legacy])).workspace
  const resumed=await prepareCardTask({workspace:w,card:parent,candidate,collectionId:'tasks-list'})
  assert.equal(resumed.subtask,undefined)
  w=completeCardTaskReceipt(w,records,parent.id,resumed,first).workspace
  assert.equal(w.relations[0].type,'depends_on')
  assert.deepEqual(parents(w),{})
  assert.strictEqual(completeCardTaskReceipt(w,records,parent.id,resumed,first).workspace,w)
  w.relations=[]
  assert.deepEqual(parents(completeCardTaskReceipt(w,records,parent.id,legacy,first).workspace),{})
})
