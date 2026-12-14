import test from 'node:test'
import assert from 'node:assert/strict'
import {refreshEditRecord} from '../electron/edit-review.cjs'

function fixture() {
  const record = {id:'card',source:'deck',kind:'card',collectionId:'board',etag:'before',remote:{nativeId:7,boardId:2,stackId:3}}
  const collection = {id:'board',source:'deck',stacks:[{id:'3',title:'Before'}]}
  let cache = structuredClone({statuses:[],records:[record],collections:[collection]})
  const store = {
    resolveRecordId:() => cache.records[0].id,
    statusSnapshot:() => cache.statuses,
    recordSnapshot:() => structuredClone(cache.records[0]),
    collectionSnapshot:() => structuredClone(cache.collections[0]),
    updateCache:async apply => {cache = apply(cache)},
  }
  const fresh = {...structuredClone(record),etag:'after',remote:{...record.remote,stackId:4}}
  const verifiedCollection = {...collection,stacks:[...collection.stacks,{id:'4',title:'After'}]}
  const client = {refreshRecordForEdit:async () => ({record:fresh,verifiedCollection})}
  let active = true
  const context = {client,store,record,collection,checkActive:()=>{if (!active) throw new Error('Account changed')}}
  return {context,fresh,cache:()=>cache,closeAccount:()=>{active=false}}
}

test('Windows publishes a confirmed Deck dependency without another request and retains freshly loaded attachments',async()=>{
  const {context,cache}=fixture()
  context.confirmedDependency={dependentCards:[22]}
  context.client.savedRecord=async record=>{
    cache().records[0].attachmentFileIds=['file-1']
    return {...record,etag:'saved',nativeDependencies:['prerequisite']}
  }
  context.client.refreshRecordForEdit=async()=>assert.fail('Unnecessary read')
  await refreshEditRecord(context)
  assert.deepEqual(cache().records[0].nativeDependencies,['prerequisite'])
  assert.deepEqual(cache().records[0].attachmentFileIds,['file-1'])
})

test('a late GET after a racing refresh cannot replace a confirmed dependency with an older list',async()=>{
  for(const settles of [true,false]) {
    const {context,cache}=fixture()
    context.expectedDependency={nativeId:22,remove:false}
    context.confirmedDependency={dependentCards:[22]}
    const save=(record,links)=>({...record,etag:'new',remote:{...record.remote,snapshot:{dependentCards:links}}})
    context.client.savedRecord=async record=>{cache().records[0].etag='concurrent';return save(record,[22])}
    let checks=0
    context.client.refreshRecordForEdit=async record=>({record:save(record,++checks===2 && settles?[22]:[])})
    if(settles) {
      await refreshEditRecord(context)
      assert.deepEqual(cache().records[0].remote.snapshot.dependentCards,[22])
    } else {
      await assert.rejects(refreshEditRecord(context),/dependency changed/)
      assert.equal(cache().records[0].etag,'concurrent')
    }
    assert.equal(checks,2)
  }
})

test('malformed native IDs cannot confirm either adding or removing a Deck prerequisite',async()=>{
  for(const [remove,links] of [[false,[[22]]],[true,[Number.MAX_SAFE_INTEGER+1]]]) {
    const {context,cache}=fixture()
    context.expectedDependency={nativeId:22,remove}
    context.client.refreshRecordForEdit=async record=>({record:{...record,etag:'new',remote:{...record.remote,snapshot:{dependentCards:links}}}})
    await assert.rejects(refreshEditRecord(context),/dependency changed/)
    assert.equal(cache().records[0].etag,'before')
  }
})

test('Windows does not overwrite a second concurrent change while rechecking a Deck dependency',async()=>{
  const {context,cache}=fixture()
  context.confirmedDependency={dependentCards:[22]}
  context.client.savedRecord=async record=>{
    cache().records[0].etag='concurrent'
    return {...record,etag:'saved',nativeDependencies:['prerequisite']}
  }
  let checks=0
  context.client.refreshRecordForEdit=async record=>{
    checks++
    assert.equal(record.etag,'concurrent')
    cache().records[0].etag='newest'
    return {record:{...record,etag:'rechecked'}}
  }
  await assert.rejects(refreshEditRecord(context),/changed during review/)
  assert.equal(checks,1)
  assert.equal(cache().records[0].etag,'newest')
})

test('Windows commits a verified card and its stacks while keeping the current local identity and attachments',async () => {
  const {context,cache} = fixture()
  cache().records[0].id = 'canonical'
  cache().records[0].attachmentFileIds = ['11']
  await refreshEditRecord(context)
  assert.equal(cache().records[0].id,'canonical')
  assert.equal(cache().records[0].etag,'after')
  assert.deepEqual(cache().records[0].attachmentFileIds,['11'])
  assert.deepEqual(cache().collections[0].stacks.map(s=>s.id),['3','4'])
})

test('Windows review cannot adopt another board, a revoked card, a newer cached revision or another account',async () => {
  for (const change of [
    ({fresh})=>{fresh.remote.boardId=8},
    ({cache})=>{cache().statuses.push({source:'deck',revokedCollectionIds:['board']})},
    ({cache})=>{cache().records[0].etag='concurrent'},
    ({cache})=>{cache().collections[0].readonly=true},
    ({cache})=>{cache().collections[0].stacks=[]},
    ({closeAccount})=>{closeAccount()},
  ]) {
    const f = fixture()
    const read = f.context.client.refreshRecordForEdit
    f.context.client.refreshRecordForEdit = async () => {
      change(f)
      return read()
    }
    await assert.rejects(refreshEditRecord(f.context))
    assert.notEqual(f.cache().records[0].etag,'after')
  }
})
