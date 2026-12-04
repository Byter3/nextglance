import test from 'node:test'
import assert from 'node:assert/strict'
import {SourceHistorySession,calendarHistoryCovers} from '../electron/calendar-history.mjs'
import {refreshNativeSources,refreshTimelineSources} from '../electron/source-refresh.mjs'
const sources=['tasks','calendar','deck','notes','collectives'],clone=structuredClone
const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return {promise,resolve}}
const record=(id,source='calendar',title=id)=>({id,source,title,collectionId:source,identity:{key:id}})
function fixture(){
  let cache={records:[record('event'),record('task','tasks')],collections:[{id:'calendar',source:'calendar'},{id:'tasks',source:'tasks'}],statuses:sources.map(source=>({source,state:'connected',count:1,lastSyncedAt:'2026-11-23T08:00:00Z'})),davCheckpoint:{old:true}}
  const store={cacheSnapshot:()=>clone(cache),updateCache:async fn=>{cache=clone(fn(clone(cache)))}}
  const verified=[],client={primeFileMetadata:()=>{},readAll:async()=>({records:[record('event')],collections:[{id:'calendar',source:'calendar'}],statuses:[{source:'calendar',state:'connected'}],davCheckpoint:{current:true}})}
  const options={store,client,session:new SourceHistorySession(),current:()=>true,selected:['calendar'],sources,onVerified:(successful,selected)=>verified.push({successful:[...successful],selected})}
  return {options,verified,cache:()=>cache}
}
test('history refresh changes only Calendar and persists private checkpoint without resetting unrelated successes',async()=>{
  const {options,verified,cache}=fixture();let input,flush=0,commitOptions
  const read=options.client.readAll;options.client.readAll=async value=>{input=value;return read()};options.resourceCache={flush:async()=>{flush++}}
  const update=options.store.updateCache;options.store.updateCache=(work,settings)=>{commitOptions=settings;return update(work)}
  assert.equal(await refreshNativeSources(options),true)
  assert.equal(input.calendarHistoryDays,null);assert.deepEqual(input.sources,['calendar']);assert.equal(input.isActive(),true)
  assert.equal(cache().records.some(item=>item.id==='task'),true);assert.equal(cache().statuses.length,5);assert.equal(cache().statuses[0].lastSyncedAt,'2026-11-23T08:00:00Z');assert.deepEqual(cache().davCheckpoint,{current:true})
  assert.deepEqual(verified,[{successful:['calendar'],selected:['calendar']}]);assert.equal(flush,1);assert.equal(commitOptions.returnSnapshot,false)
})
test('obsolete slow history result cannot publish after a newer persisted choice',async()=>{
  const {options,cache,verified}=fixture(),started=deferred(),release=deferred();let input
  options.client.readAll=async value=>{input=value;started.resolve();return release.promise}
  const reading=refreshNativeSources(options);await started.promise
  await options.session.set(7,async days=>days);assert.equal(input.isActive(),false)
  release.resolve({records:[record('obsolete')],collections:[],statuses:[{source:'calendar',state:'connected'}]})
  assert.equal(await reading,false);assert.equal(cache().records[0].id,'event');assert.deepEqual(verified,[])
})

test('metadata-only Notes retain previously opened text only while identity and revision agree',async()=>{
  const {options,cache}=fixture()
  options.selected=['notes']
  const saved=['unchanged','changed','replaced'].map((id,i)=>({...record(id,'notes'),etag:'"v1"',remote:{nativeId:i+1},body:'Private '+id}))
  await options.store.updateCache(value=>({...value,records:[...value.records,...saved]}))
  options.client.readAll=async()=>({records:saved.map(({body,...row},i)=>({...row,...(i===1?{etag:'"v2"'}:i===2?{remote:{nativeId:9}}:{})})),
    collections:[{id:'notes',source:'notes'}],statuses:[{source:'notes',state:'connected'}]})
  await refreshNativeSources(options)
  assert.deepEqual(cache().records.filter(row=>row.source==='notes').map(row=>row.body),['Private unchanged',undefined,undefined])
})
test('acknowledged edits and deletions during slow reproject win over its older source rows',async()=>{
  const {options,cache}=fixture(),started=deferred(),release=deferred()
  options.client.readAll=async()=>{started.resolve();return release.promise}
  const reading=refreshNativeSources(options);await started.promise
  await options.store.updateCache(value=>({...value,records:[record('created'),record('task','tasks','Edited task')]}))
  release.resolve({records:[record('event'),record('stale-task','tasks')],collections:[],statuses:[{source:'calendar',state:'connected'}]})
  await reading;assert.deepEqual(cache().records.map(item=>item.id).sort(),['created','task']);assert.equal(cache().records.find(item=>item.id==='task').title,'Edited task')
})
test('refresh does not mistake reordered JSON properties for a concurrent local edit',async()=>{
  const {options,cache}=fixture(),started=deferred(),release=deferred()
  options.client.readAll=async()=>{started.resolve();return release.promise}
  const reading=refreshNativeSources(options);await started.promise
  await options.store.updateCache(value=>({...value,records:value.records.map(item=>Object.fromEntries(Object.entries(item).reverse()))}))
  release.resolve({records:[record('event','calendar','Source updated')],collections:[{id:'calendar',source:'calendar'}],statuses:[{source:'calendar',state:'connected'}]})
  await reading;assert.equal(cache().records.find(item=>item.id==='event').title,'Source updated')
})
test('failed projections retain saved data and prior success time while removing write verification',async()=>{
  const {options,cache,verified}=fixture();options.client.readAll=async()=>{throw Object.assign(Error('network'),{code:'NETWORK'})}
  await refreshNativeSources(options)
  assert.equal(cache().records[0].id,'event');const status=cache().statuses.find(item=>item.source==='calendar');assert.equal(status.state,'error');assert.equal(status.lastSyncedAt,'2026-11-23T08:00:00Z');assert.deepEqual(cache().davCheckpoint,{old:true});assert.deepEqual(verified,[{successful:[],selected:['calendar']}])
})
test('permission revocation wins over concurrent edits and purges denied data only',async()=>{
  const {options,cache}=fixture();let purge
  const update=options.store.updateCache;options.store.updateCache=async(fn,settings)=>{purge=settings.purgeBackup;return update(fn)}
  options.client.readAll=async()=>{throw Object.assign(Error('denied'),{code:'AUTH'})}
  await refreshNativeSources(options);assert.equal(purge,true);assert.deepEqual(cache().records.map(item=>item.id),['task']);assert.equal(cache().statuses.find(item=>item.source==='calendar').permissionDenied,true)
})
test('cache index failure is visible without discarding a complete source read',async()=>{
  const {options,cache}=fixture();options.resourceCache={flush:async()=>{throw Error('disk')}}
  await refreshNativeSources(options);const status=cache().statuses.find(item=>item.source==='calendar');assert.equal(status.state,'connected');assert.match(status.message,/cache could not be saved/)
})
test('portable resource-cache warnings stay visible after successful source projection',async()=>{
  const {options,cache}=fixture(),read=options.client.readAll
  options.client.readAll=async()=>({...await read(),cacheWarning:{message:'The device resource cache could not be saved.'}})
  await refreshNativeSources(options);assert.match(cache().statuses.find(item=>item.source==='calendar').message,/resource cache could not be saved/)
})

const timelineScope={from:Date.parse('2026-11-22'),to:Date.parse('2026-11-24'),collectionIds:['calendar']}
test('bounded Calendar navigation reuses only a completed local horizon',()=>{
  const status={source:'calendar',state:'connected',lastSyncedAt:'2026-11-23T08:00:00Z'}
  assert.equal(calendarHistoryCovers(status,14,timelineScope),true)
  assert.equal(calendarHistoryCovers(status,0,timelineScope),false)
  assert.equal(calendarHistoryCovers(status,null,{from:Date.parse('2000-01-01'),to:timelineScope.to}),true)
  assert.equal(calendarHistoryCovers({...status,metadataStale:true},14,timelineScope),false)
  assert.equal(calendarHistoryCovers({...status,state:'error'},14,timelineScope),false)
})
function timelineFixture(){
  const result=fixture(), {options}=result
  const oldRecord={...record('outside'),kind:'event',start:'2026-11-14T09:00:00Z',end:'2026-11-14T10:00:00Z'}
  const visibleRecord={...record('event'),kind:'event',start:'2026-11-23T09:00:00Z',end:'2026-11-23T10:00:00Z'}
  options.scope=timelineScope
  return {...result,oldRecord,visibleRecord}
}

test('scoped refresh keeps unrelated Calendar history, Tasks and full refresh checkpoint',async()=>{
  const {options,cache,oldRecord,visibleRecord}=timelineFixture();let input
  const indexWrite=deferred();options.resourceCache={flush:()=>indexWrite.promise}
  await options.store.updateCache(value=>({...value,records:[oldRecord,visibleRecord,...value.records.filter(item=>item.source==='tasks')]}))
  options.client.readTimeline=async(scope,settings)=>{input={scope,active:settings.isActive()};return {records:[],collections:[{id:'calendar',source:'calendar'}],statuses:[{source:'calendar',state:'connected'}],davCheckpoint:{scoped:true}}}
  assert.deepEqual(await refreshTimelineSources(options),{applied:true,complete:true})
  assert.deepEqual(input,{scope:timelineScope,active:true})
  assert.deepEqual(cache().records.map(item=>item.id).sort(),['outside','task'])
  assert.deepEqual(cache().davCheckpoint,{old:true})
  assert.equal(cache().statuses.find(item=>item.source==='calendar').lastSyncedAt,'2026-11-23T08:00:00Z')
  indexWrite.resolve()
})

test('scoped read cannot roll back a concurrent edit or a newer access revocation',async()=>{
  for(const revoked of [false,true]){
    const {options,cache,visibleRecord}=timelineFixture(),started=deferred(),release=deferred()
    await options.store.updateCache(value=>({...value,records:[visibleRecord,...value.records.filter(item=>item.source==='tasks')]}))
    options.client.readTimeline=async()=>{started.resolve();return release.promise}
    const attempt=refreshTimelineSources(options);await started.promise
    await options.store.updateCache(value=>({...value,
      records:revoked?value.records.filter(item=>item.source!=='calendar'):value.records.map(item=>item.source==='calendar'?{...item,title:'Saved while reading'}:item),
      collections:revoked?value.collections.filter(item=>item.source!=='calendar'):value.collections,
      statuses:value.statuses.map(item=>revoked&&item.source==='calendar'?{...item,revokedCollectionIds:['calendar']}:item),
    }))
    release.resolve({records:[visibleRecord,{...visibleRecord,id:'stale',identity:{key:'stale'}}],collections:[{id:'calendar',source:'calendar'}],statuses:[{source:'calendar',state:'connected'}]})
    await attempt
    if(revoked){
      assert.equal(cache().records.some(item=>item.source==='calendar'),false)
      assert.equal(cache().collections.some(item=>item.source==='calendar'),false)
      assert.deepEqual(cache().statuses.find(item=>item.source==='calendar').revokedCollectionIds,['calendar'])
    }else assert.equal(cache().records.find(item=>item.id==='event').title,'Saved while reading')
  }
})

test('unchanged scoped refresh leaves the archive on disk alone',async()=>{
  const {options,visibleRecord}=timelineFixture()
  await options.store.updateCache(value=>({...value,records:[visibleRecord,...value.records.filter(item=>item.source==='tasks')],statuses:value.statuses.map(item=>['calendar','tasks'].includes(item.source)?item:{...item,count:0})}))
  options.client.readTimeline=async()=>({records:[visibleRecord],collections:[{id:'calendar',source:'calendar'}],statuses:[{source:'calendar',state:'connected'}]})
  options.store.updateCache=()=>{throw Error('Unchanged archive was written')}
  assert.deepEqual(await refreshTimelineSources(options),{applied:false,complete:true})
})
