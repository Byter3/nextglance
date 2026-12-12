import assert from 'node:assert/strict'
import test from 'node:test'
import {createNoteWindowPreviews} from '../electron/note-previews.mjs'

function fixture(){
  const record={id:'fixture-note',kind:'note',source:'notes',collectionId:'notes-root',title:'Private fixture',etag:'v1',favorite:true,remote:{nativeId:7}}
  const status={source:'notes',state:'connected',count:1,lastSyncedAt:'2026-12-03T10:00:00Z'}
  const owner={value:{cache:{records:[record],statuses:[status]}},writeCount:0,async updateCache(merge){this.value={cache:merge(this.value.cache)};this.writeCount++}}
  const tag={id:'8',title:'Review'},members=[{id:'8',title:'Review',fileIds:['7']}],calls=[],client={}
  let published=0,slow=null
  const loader=createNoteWindowPreviews({getClient:()=>client,getStore:()=>owner,changed:()=>published++,
    hydrate:async input=>{calls.push(input);if(slow)await slow;return {tagMembership:members,patches:[{id:record.id,etag:'v1',fileId:'7',noteExcerpt:'Preview',noteExcerptFormat:'markdown',fileTags:[tag]}]}}})
  const prepare=()=>loader.prepare(owner,{connection:{connected:true},statuses:owner.value.cache.statuses},[{tagNames:['Review']}],{},['fixture-note'],()=>true)
  return {owner,loader,prepare,client,calls,members,hold:promise=>slow=promise,published:()=>published}
}
test('Windows commits verified snippets and chosen memberships together and skips identical writes',async()=>{
  const f=fixture()
  f.owner.value.cache.records[0].noteExcerpt='Preview'
  await f.prepare()
  assert.equal(f.owner.value.cache.records[0].noteExcerpt,'Preview')
  assert.equal(f.owner.value.cache.records[0].noteExcerptFormat,'markdown')
  assert.deepEqual(f.owner.value.cache.records[0].tags,['Favorite','Review'])
  assert.deepEqual(f.calls[0].visibleIds,['fixture-note'])
  await f.prepare()
  assert.deepEqual(f.calls[1].tagMembership,f.members)
  assert.equal(f.owner.writeCount,1)
  assert.equal(f.published(),1)
  f.loader.invalidate(f.client)
  await f.prepare()
  assert.equal(f.calls[2].tagMembership,undefined)
})
test('an in-flight Notes preview cannot publish after permission loss or overwrite a concurrent tag edit',async()=>{
  const f=fixture(),gate=Promise.withResolvers()
  f.hold(gate.promise)
  const reading=f.prepare()
  const [status]=f.owner.value.cache.statuses
  f.owner.value.cache.statuses=[{...status,permissionDenied:true}]
  gate.resolve()
  await assert.rejects(reading,/Notes view changed/)
  assert.equal(f.owner.writeCount,0)
  f.owner.value.cache.statuses=[status]
  const second=Promise.withResolvers()
  f.hold(second.promise)
  const publishing=f.prepare()
  const other=[{id:'6',title:'Concurrent'}]
  f.owner.value.cache.records=[{...f.owner.value.cache.records[0],fileTags:other}]
  second.resolve()
  await publishing
  assert.deepEqual(f.owner.value.cache.records[0].fileTags,other)
  assert.equal(f.owner.value.cache.records[0].noteExcerpt,'Preview')
})
