import test from 'node:test'
import assert from 'node:assert/strict'
import {validateNoteFolder} from '@nextspace/nextcloud-client'
import {createNativeActions} from '../electron/native-actions.cjs'
import {createCalendarDeleteHandler} from '../electron/calendar-delete.cjs'

const expectedAccount={serverUrl:'https://cloud.example.test',username:'alex'}
const note={id:'n',kind:'note',source:'notes',collectionId:'notes',etag:'n1',remote:{nativeId:10}}
const card={id:'c',kind:'card',source:'deck',collectionId:'deck',etag:'c1',updatedAt:'2026-03-16T08:00:00Z',stackId:'1',remote:{nativeId:11}}
const event={id:'e',kind:'event',source:'calendar',collectionId:'calendar',eventSeries:{},etag:'e1',remote:{href:'/series',uid:'plan',raw:'before'}}
function fixture(){
  const cache=structuredClone({
    records:[note,card,event,{...event,id:'sibling'},{...event,id:'other',remote:{...event.remote,uid:'different'}}],
    statuses:['notes','deck','calendar'].map(source=>({source,state:'connected'})),
    collections:['notes','deck','calendar'].map(source=>({id:source,source,remote:{href:'/'+source}})),
    davCheckpoint:{collections:[{href:'/calendar'},{href:'/other'}]},
  })
  const calls=[]
  const session={account:{connected:true,...expectedAccount}}
  const folder={id:'category:Studio/Review',source:'notes',title:'Studio/Review',remote:{category:'Studio/Review'}}
  const client={
    id:(_,key)=>key,
    createNoteFolder:async input=>{calls.push(input);return folder},
    listNoteFolders:async input=>{calls.push(input);return [folder]},
    archiveCard:async input=>{calls.push(input);return {archived:true}},
    deleteNote:async input=>{calls.push(input);return {deleted:true}},
    deleteEvent:async input=>{calls.push(input);return input.recurrenceScope==='occurrence'?{deleted:true,occurrence:true,raw:'after',etag:'e2'}:{deleted:true}},
  }
  const store={statusSnapshot:()=>cache.statuses,resolveRecordId:id=>id,collectionSnapshot:id=>cache.collections.find(row=>row.id===id),
    async updateCache(change,options){assert.equal(options.returnSnapshot,false);Object.assign(cache,change(cache))}}
  const ports={state:()=>cache,getAccount:()=>session.account,validateFolder:validateNoteFolder,
    getContext:(source,id)=>({store,client,record:cache.records.find(row=>row.id===id),collection:cache.collections.find(row=>row.id===source),checkActive:()=>{}}),
    notesChanged:()=>{session.invalidated=true},invalidated:()=>{session.invalidated=true}}
  const actions={...createNativeActions(ports),deleteEvent:createCalendarDeleteHandler({...ports,getContext:id=>ports.getContext('calendar',id)})}
  return {actions,cache,calls,session,client}
}
test('Windows native Notes folders use reviewed account and validated path, and never expose remote locators',async()=>{
  const {actions,cache,calls}=fixture()
  await assert.rejects(actions.createNoteFolder({category:'../Review',expectedAccount}))
  await assert.rejects(actions.createNoteFolder({category:'Studio/Review'}))
  assert.equal(calls.length,0)
  await actions.createNoteFolder({category:'Studio/Review',expectedAccount})
  assert.equal(cache.collections.at(-1).title,'Studio/Review')
  assert.equal(cache.records.length,5)
  const rows=await actions.listNoteFolders({category:'Studio'})
  assert.equal(rows[0].title,'Studio/Review')
  assert.equal('remote' in rows[0],false)
  cache.statuses[0].revokedCollectionIds=[rows[0].id]
  assert.deepEqual(await actions.listNoteFolders({category:'Studio'}),[])
})
for(const [method,input] of [['deleteNote',{id:'n',etag:'n1',expectedAccount}],['archiveCard',{id:'c',etag:'c1',updatedAt:card.updatedAt,stackId:'1',expectedAccount}]]){
  test('Windows '+method+' rejects uncertain, stale, and account-crossing changes and removes only the confirmed item',async()=>{
    const {actions,cache,calls,client,session}=fixture()
    const run=actions[method],request=client[method]
    await assert.rejects(run({...input,etag:'old'}),{code:'CONFLICT'})
    if(method==='archiveCard')await assert.rejects(run({...input,stackId:'2'}))
    await assert.rejects(run({...input,expectedAccount:undefined}))
    await assert.rejects(run({...input,href:'untrusted'}))
    assert.equal(calls.length,0)
    client[method]=async()=>({})
    await assert.rejects(run(input),/confirm/)
    client[method]=async values=>{session.account.username='other';return request(values)}
    await assert.rejects(run(input),/account changed/)
    assert.equal(cache.records.length,5)
    session.account.username='alex'
    client[method]=request
    await run(input)
    assert.equal(cache.records.length,4)
    assert.ok(cache.records.every(row=>row.id!==input.id))
    assert.equal(cache.statuses.find(row=>row.source===(input.id==='n'?'notes':'deck')).count,0)
  })
}
test('Windows occurrence and series deletion require explicit scope and re-version siblings or drop the selected resource only',async()=>{
  for(const scope of ['occurrence','series']) {
    const {actions,cache,calls,session}=fixture()
    const input={id:'e',recurrenceScope:scope,etag:'e1',expectedAccount}
    for(const bad of [{etag:'stale'},{etag:undefined},{expectedAccount:undefined},{recurrenceScope:'future'},{recurrenceScope:undefined}])
      await assert.rejects(actions.deleteEvent({...input,...bad}))
    assert.equal(calls.length,0)
    await actions.deleteEvent(input)
    assert.equal(session.invalidated,true)
    assert.equal(cache.records.some(row=>row.id==='e'),false)
    const sibling=cache.records.find(row=>row.id==='sibling')
    if(scope==='series')assert.equal(sibling,undefined)
    else {assert.equal(sibling.etag,'e2');assert.equal(sibling.remote.raw,'after')}
    assert.equal(cache.records.at(-1).remote.raw,'before')
    assert.deepEqual(cache.davCheckpoint.collections,[{href:'/other'}])
  }
})
