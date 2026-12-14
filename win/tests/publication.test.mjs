import test from 'node:test'
import assert from 'node:assert/strict'
import {createPublicationReader} from '../electron/publication.cjs'
import {OperationLanes} from '../electron/operation-lanes.cjs'
import {actionHandlers} from '../electron/ipc-feedback.cjs'

test('immutable IPC publication reuses the public generation only while queue and edit permissions match',()=>{
  const read=createPublicationReader()
  let entries=[],canEdit=true,reads=0
  const queue={ready:()=>canEdit,entries:()=>entries}
  const store={value:{denied:false},resolveRecordId:id=>id,publicProjectionForIpc(){
    ++reads
    return {cache:{statuses:[{source:'deck',permissionDenied:this.value.denied}],
      records:[{id:'one',source:'deck',kind:'card',body:'Original',collectionId:'board'}],
      collections:[{id:'board',source:'deck'}]}}
  }}
  const first=read(store,queue)
  assert.equal(first,read(store,queue))
  assert.equal(first.queued.records[0].localEdit,true)
  const rendererCopy=structuredClone(first)
  rendererCopy.queued.records[0].body='Changed in renderer'
  assert.equal(read(store,queue).queued.records[0].body,'Original')
  entries=[{operation:'updateDescription',source:'deck',collectionId:'board',recordId:'one',description:'Revised',id:'local'}]
  assert.equal(read(store,queue).queued.records[0].body,'Revised')
  canEdit=false
  assert.equal(read(store,queue).queued.records[0].localEdit,undefined)
  assert.equal(reads,1)
  store.value={denied:true}
  assert.equal(read(store,queue).queued.records[0].body,'Original')
  assert.equal(reads,2)
})
test('account and mutation barriers wait for completion without retaining resolved workspace payloads',async()=>{
  const operations=new OperationLanes(),snapshot={records:[{id:'t'}]}
  assert.equal(await operations.run(()=>snapshot,{contextChange:true}),snapshot)
  assert.equal(await operations.context,undefined)
  assert.equal(await operations.run(()=>snapshot),snapshot)
  assert.equal(await operations.mutations,undefined)
  await assert.rejects(operations.run(()=>{throw Error('Conflict')}),/Conflict/)
  assert.equal(await operations.run(()=>42),42)
})
test('IPC keeps actionable errors and withholds bridge, file, and credential details',async()=>{
  let handle
  const handlers=actionHandlers({handle:(_,reply)=>{handle=reply}})
  handlers.handle('edit',error=>{throw error})
  const failure=await handle(Error('Refresh this card first.'))
  assert.equal(failure.nextglanceActionFailure,'Refresh this card first.')
  const conflict=await handle(Object.assign(Error('Changed'),{code:'CONFLICT',headers:{secret:'private'},response:{body:'private'}}))
  assert.deepEqual(conflict,{nextglanceActionFailure:'Changed',conflict:true})
  for(const sample of ['Authorization: Bearer secret','nextspace:read','C:\\profile\\file.json','https://cloud.example.test/secret']){
    const result=await handle(Error(sample))
    assert.ok(!result.nextglanceActionFailure.includes(sample))
  }
})
