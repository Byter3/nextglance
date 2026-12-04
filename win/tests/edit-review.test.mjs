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
    updateCache:async apply => {cache = apply(cache)},
  }
  const fresh = {...structuredClone(record),etag:'after',remote:{...record.remote,stackId:4}}
  const verifiedCollection = {...collection,stacks:[...collection.stacks,{id:'4',title:'After'}]}
  const client = {refreshRecordForEdit:async () => ({record:fresh,verifiedCollection})}
  let active = true
  const context = {client,store,record,collection,checkActive:()=>{if (!active) throw new Error('Account changed')}}
  return {context,fresh,cache:()=>cache,closeAccount:()=>{active=false}}
}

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
