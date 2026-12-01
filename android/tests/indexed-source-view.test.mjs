import test from 'node:test'
import assert from 'node:assert/strict'
import {performance} from 'node:perf_hooks'
import {DatabaseSync} from 'node:sqlite'
import {createEmptyState,scopeRecordIds} from '@nextspace/core/planner.mjs'
import {checklistTaskCandidates,prepareCardTask} from '@nextspace/core/card-tasks.mjs'
import {NextcloudClient} from '@nextspace/nextcloud-client'
import {checkedDavCheckpoint,DAV_PROJECTION_VERSION,davProjectionWindow} from '@nextspace/nextcloud-client/dav-checkpoint-policy.mjs'
import {createMobileController, cacheKey, launchKey, metadataKey} from '../src/controller.mjs'
import {createIndexedSourceView} from '../src/indexed-source-view.mjs'
import {runHeadlessNativeEdit} from '../src/headless-native-edit.mjs'

const account = {name:'fixture',serverUrl:'https://cloud.example.test/nextcloud',username:'fixture'}
const taskUrl = account.serverUrl + '/remote.php/dav/calendars/fixture/work/'
const now = Date.parse('2026-11-29T12:00:00Z')
const day = 86_400_000
const calendar = {id:'calendar',source:'calendar',title:'Example Calendar'}
const tasks = {id:'tasks',source:'tasks',title:'Example Tasks',remote:{href:taskUrl}}
const archivedRows = Array.from({length:9998},(_,position)=>{
  const at = now-(position+210)*day
  return {id:`history-${position}`,source:'calendar',kind:'event',title:`Past fixture ${position}`,collectionId:calendar.id,
    start:new Date(at).toISOString(),end:new Date(at+60_000).toISOString(),body:'Native fixture details'}
})
const task = {id:'task-start',source:'tasks',kind:'task',title:'Saved example task',collectionId:tasks.id}
const today = {id:'today',source:'calendar',kind:'event',title:'Example today',collectionId:calendar.id,
  start:new Date(now).toISOString(),end:new Date(now+60_000).toISOString()}
const state = {...createEmptyState(),records:[task,...archivedRows,today],collections:[tasks,calendar],deviceState:{},storage:{syncStatus:'synced'},
  statuses:[{source:'tasks',state:'connected',count:1,lastSyncedAt:new Date(now).toISOString()},{source:'calendar',state:'connected',count:9999,lastSyncedAt:new Date(now).toISOString()}]}
const clone = value=>structuredClone(value)
const deferred = () => {let resolve;const promise=new Promise(done=>{resolve=done});return {promise,resolve}}
const wait = ms => new Promise(resolve=>setTimeout(resolve,ms))
const measured = value => Number(value.toFixed(2))
async function until(asyncRead, matches) {
  for (let attempt=0;attempt<200;attempt++) {
    const value=await asyncRead()
    if(matches(value)) return value
    await wait(10)
  }
  assert.fail('The expected controller publication did not arrive.')
}

// An isolated implementation of the native storage port. Its fixture data is
// written by the production index adapter; no prebuilt Quick Launch is loaded.
function storagePort() {
  const rows = new Map(), outbox=new Map(), writes=[], operations=[]
  const headerParts=new Map()
  let header, revision, stage, afterCount=0, stamp=crypto.randomUUID(), publishedStamp
  const stale = () => Object.assign(new Error('The native launch generation changed.'),{code:'CANCELLED'})
  async function sourceView(input) {
    assert.equal(input.accountName,account.name)
    operations.push(input.operation)
    switch(input.operation) {
      case 'header': return clone({stamp,...(publishedStamp===stamp?{header,revision}:{})})
      case 'putHeaderPart':
        if(input.stamp!==stamp || input.revision!==revision)throw stale()
        assert.ok(input.text.length<=128000 && input.text.isWellFormed())
        headerParts.set(input.digest+':'+input.part,input.text)
        return {}
      case 'readHeaderPart':
        if(input.revision!==revision || input.stamp!==stamp)throw stale()
        assert.ok(Object.values(header.headerParts).some(ref=>ref.digest===input.digest))
        return {text:headerParts.get(input.digest+':'+input.part)}
      case 'rows': {
        if(publishedStamp!==stamp||input.revision!==revision)throw stale()
        const scope = input.collectionIds && new Set(input.collectionIds)
        const related = new Set(input.recordIds)
        const matching=[...rows.values()].filter(row=>row.position>input.after&&
          (!scope||scope.has(row.record.collectionId)||related.has(row.id)||input.linkedNotes&&row.record.source==='notes')&&
          (row.record.source==='calendar'?row.starts<input.to&&row.ends>input.from:input.includeWork&&(input.includeResources||['tasks','deck'].includes(row.record.source)))).sort((a,b)=>a.position-b.position)
        const page=matching.slice(0,256)
        afterCount+=page.length
        return clone({records:page.map(row=>row.record),...(matching.length>256?{after:page.at(-1).position}:{})})
      }
      case 'manifest': {
        if(publishedStamp!==stamp||input.revision!==revision)throw stale()
        const remaining=[...rows.values()].filter(row=>row.position>input.after).sort((a,b)=>a.position-b.position)
        return {entries:remaining.slice(0,256).map(row=>[row.id,row.position,row.digest]),more:remaining.length>256}
      }
      case 'detail':
        if(publishedStamp!==stamp||input.revision!==revision)throw stale()
        return clone({record:rows.get(input.id)?.detail})
      case 'updateHeader':
        if(input.stamp!==stamp||publishedStamp!==stamp||!revision||input.revision!==revision)throw stale()
        header=clone(input.header)
        revision=crypto.randomUUID()
        writes.push({kind:'generation',rows:0})
        return {revision}
      case 'begin':
        if(input.stamp!==stamp||input.revision&&(input.revision!==revision||publishedStamp!==stamp))throw stale()
        assert.ok(Buffer.byteLength(JSON.stringify(input.header))<768*1024)
        stage={header:clone(input.header),rows:new Map(),replace:!input.revision,stamp}
        return {token:'stage'}
      case 'append':
        for(const row of input.changes)stage.rows.set(row.id,clone(row))
        return {}
      case 'commit':
        if(stage.stamp!==stamp)throw stale()
        if(stage.replace)rows.clear()
        for(const [id,row] of stage.rows)if(row.record)rows.set(id,row);else rows.delete(id)
        header=stage.header
        revision=crypto.randomUUID()
        publishedStamp=stamp
        writes.push({kind:'generation',rows:stage.rows.size})
        return {revision}
      case 'patchRows':
        if(publishedStamp!==stamp)return {}
        for(const row of input.changes) {
          if(row.record)rows.set(row.id,clone({...row,position:rows.get(row.id)?.position??rows.size}))
          else rows.delete(row.id)
        }
        revision=crypto.randomUUID()
        delete header.rowDigest
        writes.push({kind:'patch',rows:input.changes.length})
        return {revision}
      default: assert.fail('Unexpected indexed operation')
    }
  }
  async function durableSync(input) {
    assert.equal(input.accountName,account.name)
    switch(input.operation) {
      case 'list': return clone({supported:true,entries:[...outbox.values()]})
      case 'enqueue': {
        const row={entry:clone(input.entry),status:'pending',attempts:0,nextAttemptAt:0}
        outbox.set(row.entry.id,row)
        return {supported:true,entry:clone(row)}
      }
      case 'enqueueChecklist': {
        const entries=clone(input.entries).map(entry=>({entry,status:'pending',attempts:0,mayHaveSent:false}))
        entries.forEach(row=>outbox.set(row.entry.id,row))
        return {entries:clone(entries)}
      }
      case 'kick': return {scheduled:true}
      case 'acknowledge': return {changed:outbox.delete(input.id)}
      default: assert.fail('Unexpected durable operation')
    }
  }
  return {sourceView,durableSync,outbox,writes,operations,count:()=>afterCount,headlessPublication:()=>{stamp=crypto.randomUUID()}}
}

function mobile(port, {denials, online=false, readTimeline,readAll,readSourceAccess,primeDavState,davCheckpoint,cache,confirmSourceReads,metadataReady,workspace=state.workspace}={}) {
  const archive=deferred(), history=deferred(), historyStarted=deferred(), counts={archiveReads:0,launchReads:0,launchWrites:0,archiveWrites:0,auth:0,history:0}
  const values = new Map()
  const metadata={workspace,revision:0,metadata:{ready:true},storage:{syncStatus:'synced'},deviceState:{}}
  const api = createMobileController({
    native:{sourceView:port.sourceView,durableSync:port.durableSync,confirmSourceReads,getSavedAccount:async()=>({account,authorizationMethod:'direct',readDenials:denials}),
      getAccount:async()=>{++counts.auth;return {account,authorizationMethod:'direct',capabilities:{davReadMode:'report',nativeEdits:'notes-dates-scheduling'}}}},
    cache:cache??{load:async key=>{
      if(key===cacheKey(account)) {++counts.archiveReads;return archive.promise}
      if(key===launchKey(account))++counts.launchReads
      if(key===metadataKey(account))return null
      return clone(values.get(key)??null)
    },save:async(key,value)=>{if(key===cacheKey(account))++counts.archiveWrites;if(key===launchKey(account))++counts.launchWrites;values.set(key,clone(value))},remove:async key=>values.delete(key)},
    makeMetadataStore:()=>({load:async()=>{await metadataReady;return metadata},getState:()=>metadata,sync:async()=>{},reconcileRecords:async records=>({...metadata,records,remap:new Map()})}),
    makeClient:()=>({readAll:readAll??(async()=>{++counts.history;historyStarted.resolve();return history.promise}),readTimeline,readSourceAccess,primeDavState,davCheckpoint}),
    networkStatus:async()=>({connected:online,connectionType:online?'wifi':'none'}),now:()=>now,openExternal:async()=>{},
  })
  const open = async () => api.getState()
  const close = () => {api.dispose();archive.resolve(null);history.resolve({records:[],collections:[],statuses:[]})}
  return {api,open,close,counts,historyStarted,archive,setOnline:value=>{online=value}}
}

test('direct foreground refresh passes its exact committed source and index to the background receipt bridge',async t=>{
  const port=storagePort(),index=port.sourceView,saved=new Map(),receipts=[],captures=[]
  const key=cacheKey(account),range=davProjectionWindow(now,{calendarHistoryDays:null}),discoveryStamp='17'.repeat(32)
  const checkpoint={version:1,projectionVersion:DAV_PROJECTION_VERSION,accountKey:key,collections:[
    {href:taskUrl,readonly:false,token:{kind:'sync-token',value:'fixture'},components:['VTODO','VEVENT'],resources:[],...range}]}
  const sourceRevision=crypto.randomUUID()
  let written=false
  port.sourceView=async input=>{
    if(input.operation==='archiveBegin')return {token:'archive-stage',reusable:false}
    if(input.operation==='archiveAppend')return {parts:input.after+input.parts.length}
    if(input.operation==='archiveCommit'){written=true;return {revision:sourceRevision}}
    return index(input)
  }
  const cache={segmentedWrites:true,load:async(key,_validate,options)=>options?.receipt?{value:null}:clone(saved.get(key)??null),
    save:async(key,value,options)=>{if(options?.writeParts)await options.writeParts({slot:0,generation:1,slots:[null,null],isCurrent:options.isCurrent});saved.set(key,clone(value))},
    remove:async key=>saved.delete(key)}
  const device=mobile(port,{cache,davCheckpoint:()=>clone(checkpoint),confirmSourceReads:async value=>receipts.push(value),
    readAll:async options=>{
      captures.push(options.captureDavDiscovery)
      const collections=[tasks,{...calendar,remote:{href:taskUrl}}]
      return {records:[],collections,statuses:options.sources.map(source=>({source,state:'connected',count:0,lastSyncedAt:new Date(now).toISOString()})),
        davCheckpoint:clone(checkpoint),davDiscoveryStamp:discoveryStamp}
    }})
  t.after(device.close)
  await device.open()
  await until(()=>device.api.getState(),current=>!current.deviceSync.restoring)
  await device.api.refresh()
  assert.deepEqual(captures,[true]);assert.ok(written)
  assert.equal((await index({accountName:account.name,operation:'header'})).header.sourceRevision,sourceRevision)
  assert.deepEqual(receipts[0].davReceipt,{version:1,sourceRevision,discoveryStamp,acknowledgedSequence:0,calendarHistoryDays:null,...range,collectionCount:1})
})

const propfind = `<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:href>${taskUrl}</d:href><d:propstat><d:prop><d:resourcetype><d:collection/><c:calendar/></d:resourcetype><d:supported-report-set/><d:current-user-privilege-set><d:privilege><d:write/></d:privilege></d:current-user-privilege-set><c:supported-calendar-component-set><c:comp name="VTODO"/></c:supported-calendar-component-set></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>`
function background() {
  let document, mayHaveSent=false, puts=0
  const requests=[]
  const request = async(kind,options) => {
    if(kind==='intent-to-send'){mayHaveSent=true;return {sent:true}}
    requests.push(options.method)
    if(options.method==='PROPFIND')return {status:207,body:propfind,headers:{}}
    if(options.method==='PUT'){
      assert.ok(mayHaveSent)
      assert.equal(options.headers['If-None-Match'],'*')
      document=options.body;puts++
      throw Object.assign(new Error('Fixture lost the server response.'),{code:'NETWORK'})
    }
    if(options.method==='GET'&&document)return {status:200,body:document,headers:{etag:'"created"'}}
    assert.fail('Unexpected native request')
  }
  return {run:entry=>runHeadlessNativeEdit({account,entry,mayHaveSent,now},request),puts:()=>puts,requests}
}

test('10,000 indexed rows open offline and an ordinary task survives a process restart and an uncertain write', {timeout:8_000}, async t=>{
  const port=storagePort()
  assert.equal(await createIndexedSourceView(port.sourceView).save(account,state),true)
  assert.deepEqual(port.writes,[{kind:'generation',rows:10000}])
  const scopePending=deferred(), scopeStarted=deferred()
  const first=mobile(port,{readTimeline:async()=>{
    scopeStarted.resolve()
    return scopePending.promise
  }})
  const endScope=()=>scopePending.resolve({records:[],collections:[],statuses:[]})
  t.after(()=>{first.close();endScope()})
  const openStarted=performance.now()
  const shown=await first.open()
  const openMs=measured(performance.now()-openStarted)
  assert.deepEqual(shown.records.map(row=>row.id),[task.id,today.id])
  assert.equal(port.count(),2)
  assert.equal(first.counts.launchReads,0)
  assert.equal(first.counts.auth,0)
  assert.equal(shown.deviceSync.restoring,true)
  const older=archivedRows[50]
  const olderView=await first.api.readSavedCalendarWindow({from:Date.parse(older.start),to:Date.parse(older.start)+1,collectionIds:[calendar.id]})
  assert.ok(olderView.records.some(row=>row.id===older.id&&row.readonly))
  const ready=await until(first.api.getState,value=>value.queuedNativeOperations?.includes('createTask'))
  assert.deepEqual(ready.queuedNativeOperations,['createTask'])
  assert.deepEqual(ready.nativeWriteSources,[])
  assert.equal(ready.collections.find(row=>row.id===tasks.id).localEdit,true)
  first.setOnline(true)
  const remoteScope=first.api.readCalendarWindow({from:Date.parse(older.start),to:Date.parse(older.start)+1}).catch(()=>{})
  await scopeStarted.promise
  const saveStarted=performance.now()
  const saved=await first.api.createTask({collectionId:tasks.id,title:'New example task',requireRemote:false})
  const localMs=measured(performance.now()-saveStarted)
  assert.ok(saved.queuedNativeEditId)
  assert.equal(saved.records.find(row=>row.id===saved.createdRecordId)?.title,'New example task')
  assert.equal(first.counts.archiveReads,0)
  assert.equal(first.counts.archiveWrites,0)
  assert.equal(port.outbox.size,1)
  assert.equal(first.counts.auth,1)
  first.close()
  endScope()
  await remoteScope

  const reopened=mobile(port,{online:true})
  t.after(()=>reopened.close())
  await reopened.open()
  const pending=await until(reopened.api.getState,value=>value.records.some(row=>row.id===saved.createdRecordId))
  assert.equal(pending.records.find(row=>row.id===saved.createdRecordId).title,'New example task')
  const server=background()
  const intent=clone(port.outbox.get(saved.queuedNativeEditId).entry)
  const uploadStarted=performance.now()
  assert.equal((await server.run(intent)).status,'waiting')
  const outcome=await server.run(clone(intent))
  assert.equal(outcome.status,'confirmed',JSON.stringify({outcome,requests:server.requests}))
  assert.equal(server.puts(),1)
  port.outbox.set(intent.id,{entry:intent,status:'confirmed',attempts:1,nextAttemptAt:0,outcome})
  const synced=await until(reopened.api.getState,value=>value.records.find(row=>row.title==='New example task'&&row.id===outcome.record.id)&&!port.outbox.size)
  const confirmedMs=measured(performance.now()-uploadStarted)
  assert.equal(synced.records.filter(row=>row.title==='New example task').length,1)
  assert.equal(reopened.counts.archiveReads,0)
  await until(()=>port.writes,values=>values.some(value=>value.kind==='patch'&&value.rows===1))
  assert.deepEqual(port.writes,[{kind:'generation',rows:10000},{kind:'patch',rows:1}])
  assert.equal(reopened.counts.archiveWrites,0)
  t.diagnostic(JSON.stringify({records:10000,firstViewRows:2,firstViewMs:openMs,locallyVisibleMs:localMs,fixtureConfirmationMs:confirmedMs,physicalDevice:false}))
  reopened.close()
})

test('saved revocations hide indexed rows and block the early local task destination',async t=>{
  const port=storagePort()
  assert.equal(await createIndexedSourceView(port.sourceView).save(account,{...state,records:[task,today]}),true)
  const f=mobile(port,{denials:[{source:'tasks',code:'PERMISSION',collection:taskUrl},{source:'calendar',code:'PERMISSION',collection:null}]})
  t.after(()=>f.close())
  assert.equal((await f.open()).records.length,0)
  assert.equal((await f.api.readSavedCalendarWindow({from:now-day,to:now+day})),null)
  await assert.rejects(f.api.createTask({collectionId:tasks.id,title:'Avoid a denied destination',requireRemote:false}),{code:'UNAVAILABLE'})
  assert.equal(port.outbox.size,0)
})

test('mixed 10,000-record reopen reads the saved Space, browses offline, and patches only changed rows across restarts',async t=>{
  const workspace=clone(state.workspace)
  const elsewhere={...tasks,id:'other',title:'Other list'}
  workspace.spaces=[
    {id:'active-space',name:'Active Space',color:'#123456',collectionIds:[tasks.id,calendar.id]},
    {id:'other-space',name:'Other Space',color:'#654321',collectionIds:[elsewhere.id]},
  ]
  Object.assign(workspace.planner,{view:'timeline',scopeId:'active-space',arrangements:{'active-space':{timelineRows:[task.id]}}})
  const others=Array.from({length:1999},(_,i)=>({...task,id:'other-task-'+i,collectionId:elsewhere.id}))
  const original={...state,workspace,collections:[tasks,elsewhere,calendar],records:[...others,task,today,...archivedRows.slice(0,7999)]}
  const port=storagePort()
  await createIndexedSourceView(port.sourceView).save(account,original)
  const app=mobile(port,{workspace})
  t.after(()=>app.close())
  const first=await app.open()
  assert.deepEqual(first.records.map(row=>row.id),[task.id,today.id])
  assert.equal(port.count(),2)
  assert.deepEqual(first.workspace.planner.arrangements['active-space'].timelineRows,[task.id])
  await until(app.api.getState,value=>!value.deviceSync.restoring)
  assert.equal(app.counts.archiveReads,0)
  const other=await app.api.readSavedCalendarWindow({from:now,to:now+day,scopeId:'other-space',view:'board'})
  assert.equal(other.records.filter(row=>row.collectionId===elsewhere.id).length,1999)
  assert.equal(port.count(),2001)
  await app.api.readSavedCalendarWindow({from:now+day,to:now+2*day,scopeId:'other-space',view:'board'})
  assert.equal(port.count(),2001)
  assert.equal(app.counts.archiveReads,0)
  app.close()

  const reopened=createIndexedSourceView(port.sourceView)
  await reopened.read(account,{from:now,to:now+day})
  const reordered=clone(original)
  reordered.records=reordered.records.map(row=>Object.fromEntries(Object.entries(row).reverse()))
  assert.equal(await reopened.save(account,reordered),true)
  assert.equal(port.writes.length,1)
  assert.equal(port.operations.filter(op=>op==='manifest').length,0)
  const edit={...task,title:'Updated native task'}
  const changed={...original,records:original.records.map(row=>row===task?edit:row)}
  assert.equal(await reopened.save(account,changed),true)
  assert.deepEqual(port.writes,[{kind:'generation',rows:10000},{kind:'generation',rows:1}])
  const fresh=createIndexedSourceView(port.sourceView)
  const current=await fresh.read(account,{from:now,to:now+day})
  assert.deepEqual(current.state.records.map(row=>row.title),[edit.title,today.title])
  await fresh.save(account,{...changed,records:changed.records.filter(row=>row!==edit)})
  assert.deepEqual(port.writes.at(-1),{kind:'generation',rows:1})
})

test('a fresh adapter can reuse an exact durable source revision without rehashing records',async()=>{
  const port=storagePort(), options={sourceRevision:'fixture-verified-slot'}
  await createIndexedSourceView(port.sourceView).save(account,state,options)
  let reads=0
  const records=new Proxy(state.records,{get(target,key,receiver){
    if(key===Symbol.iterator)reads++
    return Reflect.get(target,key,receiver)
  }})
  port.operations.length=0
  await createIndexedSourceView(port.sourceView).save(account,{...state,records},options)
  assert.equal(reads,0)
  assert.deepEqual(port.operations,['header'])
})

test('a header-only publication keeps the committed source generation without walking its rows',async()=>{
  const port=storagePort(), index=createIndexedSourceView(port.sourceView)
  let traversals=0
  const records=new Proxy([task,today],{get(target,key,receiver){
    if(key===Symbol.iterator)traversals++
    return Reflect.get(target,key,receiver)
  }})
  const initial={...state,records}
  await index.save(account,initial)
  const before=traversals
  port.operations.length=0
  await index.save(account,{...initial,revision:1})
  assert.equal(traversals,before)
  assert.deepEqual(port.operations,['updateHeader'])
  assert.deepEqual(port.writes.at(-1),{kind:'generation',rows:0})
  port.headlessPublication()
  await assert.rejects(index.save(account,{...initial,revision:2}),{code:'CANCELLED'})
})

test('a large saved Space and wallpaper reopen from indexed rows and change freshness without resending either field',async()=>{
  const port=storagePort(), index=createIndexedSourceView(port.sourceView)
  const identities=Array.from({length:9000},(_,i)=>({id:'example-'+i,source:'calendar',key:'event-'+i,
    aliases:['Example 🌊 '.repeat(15)+i],locator:'https://cloud.example.test/calendar/'+i+'.ics'}))
  const theme={mode:'system',backgroundDataUrl:'data:image/png;base64,'+Buffer.concat([
    Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(400_000,4),
  ]).toString('base64')}
  const original={...state,workspace:{...state.workspace,identities},theme}
  const options={sourceRevision:'source-generation'}
  assert.ok(Buffer.byteLength(JSON.stringify(original.workspace))>2_000_000)
  await index.save(account,original,options)
  assert.ok(port.operations.filter(op=>op==='putHeaderPart').length>10)
  assert.deepEqual(port.writes,[{kind:'generation',rows:10000}])
  const reopened=createIndexedSourceView(port.sourceView)
  const range={from:now-day,to:now+day}
  const saved=await reopened.read(account,range)
  assert.deepEqual(saved.state.workspace.identities,identities)
  assert.deepEqual(saved.state.theme,theme)
  assert.deepEqual(saved.state.records.map(row=>row.id),[task.id,today.id])
  const refreshed={...original,workspace:clone(original.workspace),theme:clone(theme),
    statuses:state.statuses.map(status=>({...status,lastSyncedAt:new Date(now+100_000).toISOString()}))}
  port.operations.length=0
  await reopened.save(account,refreshed,options)
  assert.deepEqual(port.operations,['updateHeader'])
  port.operations.length=0
  await reopened.read(account,range)
  assert.equal(port.operations.includes('readHeaderPart'),false)
  const changedWorkspace={...original.workspace,identities:identities.slice(1)}
  await reopened.saveNavigation(account,{...original,workspace:changedWorkspace,revision:1})
  const afterNavigation=await createIndexedSourceView(port.sourceView).read(account,range)
  assert.deepEqual(afterNavigation.state.workspace.identities,changedWorkspace.identities)
  assert.deepEqual(afterNavigation.state.theme,theme)
})

test('ordinary Calendar details are available individually at the displayed revision and recurring rows use the archive',async()=>{
  const port=storagePort(), index=createIndexedSourceView(port.sourceView)
  const href=taskUrl+'example.ics'
  const event={...today,etag:'"one"',body:'Saved draft details',readonly:false,eventScheduling:{role:'none',attendees:[]},
    remote:{uid:'example',href,raw:'BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n'},identity:{key:'example',source:'calendar',locator:href}}
  const recurring={...event,id:'instance',remote:{...event.remote,recurrenceId:'instance'}}
  await index.save(account,{...state,records:[event,recurring]})
  const view=await index.read(account,{from:now-day,to:now+day}),[preview,instance]=view.state.records
  assert.equal(preview.remote,undefined)
  assert.equal(preview.body,undefined)
  assert.deepEqual(await index.readDetail(account,preview,()=>true),event)
  assert.equal(await index.readDetail(account,{...preview,etag:'"older"'},()=>true),null)
  assert.equal(await index.readDetail(account,instance,()=>true),null)
})

test('a Deck checklist opens one private record offline and its body-only change survives another restart',async t=>{
  const port=storagePort()
  const board={id:'board',source:'deck',title:'Example board',remote:{nativeId:12}}
  const card={id:'card',source:'deck',kind:'card',title:'Example card',collectionId:board.id,body:'- [ ] Reserved task',
    remote:{boardId:12,stackId:3,nativeId:5},identity:{source:'deck',key:'0123456789abcdef:deck:12:5'}}
  const original={...state,records:[card,task,today],collections:[...state.collections,board]}
  await createIndexedSourceView(port.sourceView).save(account,original)
  const app=mobile(port)
  t.after(()=>app.close())
  const shown=await app.open()
  assert.equal(shown.records.find(row=>row.id===card.id).body,undefined)
  const detailed=await app.api.readSavedRecordDetails({id:card.id})
  assert.equal(detailed.records.find(row=>row.id===card.id).body,card.body)
  assert.equal(detailed.records.find(row=>row.id===card.id).remote,undefined)
  assert.equal(port.operations.filter(op=>op==='detail').length,1)
  assert.equal(app.counts.archiveReads,0)
  const current={...card,body:'- [x] Reserved task'}
  await createIndexedSourceView(port.sourceView).save(account,{...original,records:[current,task,today]})
  assert.deepEqual(port.writes.at(-1),{kind:'generation',rows:1})
  const second=mobile(port)
  t.after(()=>second.close())
  await second.open()
  assert.equal((await second.api.readSavedRecordDetails({id:card.id})).records.find(row=>row.id===card.id).body,current.body)
  assert.equal(second.counts.archiveReads,0)
})

test('stale task and Deck previews cannot claim a different private edit basis',async()=>{
  const port=storagePort(), index=createIndexedSourceView(port.sourceView)
  const href=taskUrl+'saved.ics'
  const savedTask={...task,etag:'"version"',body:'Task description',remote:{href,uid:'saved',raw:'fixture'},
    identity:{source:'tasks',key:'example',locator:taskUrl+'other.ics'}}
  const card={id:'card',source:'deck',kind:'card',collectionId:'board',title:'Fixture card',etag:'"revision"',stackId:'4',
    identity:{source:'deck',key:'example',locator:account.serverUrl+'/index.php/apps/deck/api/v1.0/boards/3/stacks/4/cards/5'},
    remote:{boardId:3,stackId:4,nativeId:5,snapshot:{id:6,stackId:4}},body:'Card description'}
  await index.save(account,{...state,records:[savedTask,card]})
  const visible=(await index.read(account,{from:now-day,to:now+day})).state.records
  for (const row of visible) {
    assert.equal(await index.readDetail(account,{...row,title:'Older title'},()=>true),null)
    const detail=await index.readDetail(account,row,()=>true)
    assert.ok(detail.readonly)
    assert.ok(detail.body)
  }
})

test('saved tag rules retain explicit project members and their cross-calendar bookings without loading unrelated dependencies',async()=>{
  const port=storagePort(), workspace=clone(state.workspace), outside={...tasks,id:'outside'}
  workspace.spaces=[{id:'space',name:'Example Space',color:'#123456',collectionIds:[tasks.id]}]
  workspace.categories=[{id:'category',name:'Example Category',color:'#123456',spaceId:'space',collectionIds:[],tagNames:['Fixture']}]
  const own={...task,tags:['Fixture']},extra={...task,id:'explicit',collectionId:'outside'},unrelated={...extra,id:'elsewhere'}
  workspace.projects=[{id:'project',spaceId:'space',categoryId:'category',name:'Fixture project',collectionIds:[],tagNames:['Fixture'],recordIds:[extra.id]}]
  const linked={...today,id:'linked'},irrelevant={...today,id:'irrelevant'}
  workspace.relations=[
    {id:'owned-booking',type:'scheduled_during',fromId:extra.id,toId:linked.id},
    {id:'other-booking',type:'scheduled_during',fromId:unrelated.id,toId:irrelevant.id},
  ]
  const original={...state,workspace,records:[own,extra,unrelated,linked,irrelevant],collections:[...state.collections,outside]}
  const index=createIndexedSourceView(port.sourceView)
  await index.save(account,original)
  for(const scopeId of ['project','category','space']){
    const loaded=await index.read(account,{from:now,to:now+day},{scopeId,view:'timeline'})
    assert.deepEqual(new Set(loaded.state.records.map(row=>row.id)),new Set([own.id,extra.id,linked.id]))
    assert.deepEqual(scopeRecordIds(workspace,loaded.state.records,scopeId),scopeRecordIds(workspace,original.records,scopeId))
  }
  assert.equal(port.count(),9)
  const navigated={...workspace,planner:{...workspace.planner,view:'board',scopeId:'category'}}
  assert.equal(await index.saveNavigation(account,{...original,workspace:navigated}),true)
  const restored=await createIndexedSourceView(port.sourceView).read(account,{from:now,to:now+day})
  assert.equal(restored.state.workspace.planner.scopeId,'category')
  assert.deepEqual(port.writes.map(row=>row.rows),[5,0])
})

test('a mixed saved Space opens a real Deck checklist and accepts three tasks during historical DAV parsing and storage',async t=>{
  const port=storagePort(), workspace=clone(state.workspace)
  const elsewhere={...tasks,id:'other'}, board={id:'board',source:'deck',title:'Example board',remote:{nativeId:12}}
  const card={id:'card',source:'deck',kind:'card',title:'Fixture checklist',collectionId:board.id,body:'- [ ] First\n- [x] Second\n- [ ] Third',
    identity:{source:'deck',key:'0123456789abcdef:deck:card:5'},remote:{boardId:12,stackId:3,nativeId:5}}
  workspace.spaces=[{id:'active',name:'Fixture Space',color:'#123456',collectionIds:[tasks.id,calendar.id,board.id]}]
  Object.assign(workspace.planner,{view:'timeline',scopeId:'active',arrangements:{active:{timelineRows:[card.id,task.id]}}})
  const others=Array.from({length:1999},(_,i)=>({...task,id:'other-'+i,collectionId:elsewhere.id}))
  const mixed={...state,workspace,collections:[tasks,calendar,board,elsewhere],records:[...others,task,today,card,...archivedRows.slice(0,7998)]}
  await createIndexedSourceView(port.sourceView).save(account,mixed)
  const db=new DatabaseSync(':memory:')
  db.exec('CREATE TABLE history (id TEXT PRIMARY KEY, body TEXT)')
  const insert=db.prepare('INSERT INTO history VALUES (?,?)')
  const firstBatch=deferred(),historyDone=deferred(),historyUrl=taskUrl.replace('/work/','/history/')
  const network={bodies:0}, batchSize=32
  let batch=0
  const client=new NextcloudClient(account,{authentication:'delegated',accountKey:'fixture',includeTheme:false,now:()=>new Date(now),fetch:async (url,input)=>{
    assert.equal(url,historyUrl)
    assert.match(input.body,/calendar-query/)
    const davTime=new Date(now-(250+batch)*day).toISOString().replace(/[-:]|\.\d{3}/g,'')
    const rows=Array.from({length:batchSize},(_,i)=>{
      const uid='fixture-'+batch+'-'+i
      const body=['BEGIN:VCALENDAR','VERSION:2.0','BEGIN:VEVENT','UID:'+uid,'SUMMARY:'+uid,'DTSTART:'+davTime,'DURATION:PT1H','END:VEVENT','END:VCALENDAR'].join('\r\n')
      return '<d:response><d:href>'+historyUrl+uid+'.ics</d:href><d:propstat><d:prop><d:getetag>"1"</d:getetag><c:calendar-data>'+body+'</c:calendar-data></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>'
    })
    network.bodies+=rows.length
    return new Response('<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">'+rows.join('')+'</d:multistatus>',{status:207})
  }})
  client.discovered=true
  client.refreshCapabilities=async()=>false
  client.discoverCalendars=async()=>[{href:historyUrl,title:'Fixture history',components:['VEVENT'],readonly:false}]
  const app=mobile(port,{workspace,readTimeline:async()=>{
    try {
      for(batch=0;batch<8;batch++){
        const start=now-(250+batch)*day
        const result=await client.readTimeline({from:start,to:start+day,collectionIds:null},{sources:['calendar']})
        assert.equal(result.records.length,batchSize,JSON.stringify(result.statuses))
        db.exec('BEGIN')
        for(const event of result.records)insert.run(event.id,JSON.stringify(event))
        db.exec('COMMIT')
        firstBatch.resolve()
        await new Promise(done=>setImmediate(done))
      }
      return {records:[],collections:[],statuses:[]}
    }finally{historyDone.resolve()}
  }})
  t.after(()=>{app.close();db.close()})
  const shown=await app.open()
  assert.deepEqual(shown.records.map(row=>row.id),[task.id,today.id,card.id])
  assert.equal(port.count(),3)
  await until(app.api.getState,value=>value.queuedNativeOperations?.includes('createTask'))
  app.setOnline(true)
  const remote=app.api.readCalendarWindow({from:now-258*day,to:now-249*day})
  await Promise.race([firstBatch.promise,remote.then(()=>assert.fail('Historical reads stopped before the first commit'))])
  const tapped=performance.now()
  const detailed=await app.api.readSavedRecordDetails({id:card.id})
  const savedCard=detailed.records.find(row=>row.id===card.id)
  const candidates=await checklistTaskCandidates({card:savedCard,workspace:detailed.workspace,records:detailed.records})
  assert.equal(candidates.length,3)
  assert.equal(port.operations.filter(op=>op==='detail').length,1)
  const entries=await Promise.all(candidates.map(candidate=>prepareCardTask({card:savedCard,workspace:detailed.workspace,collectionId:tasks.id,candidate})))
  const before=performance.now()
  const saved=await app.api.queueCardTasks({cardId:card.id,expectedAccount:account,entries})
  const localMs=measured(performance.now()-before),tapMs=measured(performance.now()-tapped)
  assert.ok(network.bodies>=batchSize && batch<8,'the upload queue is acknowledged during the active history read')
  assert.equal(saved.pendingNativeEdits.filter(row=>row.checklistCardId===card.id).length,3)
  assert.equal(port.outbox.size,3)
  assert.equal(app.counts.archiveReads,0)
  const boardView=await app.api.readSavedCalendarWindow({from:now,to:now+day,scopeId:'active',view:'board'})
  assert.deepEqual((boardView??saved).workspace.planner.arrangements.active.timelineRows,[card.id,task.id])
  app.close()
  await assert.rejects(remote,{code:'CANCELLED'})
  await historyDone.promise
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM history').get().count,8*batchSize)
  const reopened=mobile(port,{workspace})
  t.after(()=>reopened.close())
  const resumed=await until(reopened.api.getState,s=>s.pendingNativeEdits?.length===3)
  assert.deepEqual(resumed.workspace.planner.arrangements.active.timelineRows,[card.id,task.id])
  assert.equal(resumed.records.some(row=>row.collectionId===elsewhere.id),false)
  assert.equal(reopened.counts.archiveReads,0)
  t.diagnostic(JSON.stringify({fixtureRecords:mixed.records.length,firstViewRows:3,parsedHistoricalEvents:network.bodies,localBatchMs:localMs,checklistToLocalMs:tapMs,physicalDevice:false}))
})

test('an early Calendar scope preserves newer data and its deletion after a late full archive or another local date read',async t=>{
  const port=storagePort()
  const gone={...today,id:'deleted',title:'Server removed this event'}
  const older=archivedRows[50]
  const original={...state,records:[task,older,today,gone]}
  const window={from:now-day,to:now+day,collectionIds:[calendar.id]}
  let requested
  assert.equal(await createIndexedSourceView(port.sourceView).save(account,original),true)
  const f=mobile(port,{online:true,readTimeline:async scope=>{
    requested=scope
    return {records:[{...today,title:'Verified more recent title'}],collections:[calendar],
      statuses:[{source:'calendar',state:'connected',count:1}]}
  }})
  t.after(()=>f.close())
  assert.ok((await f.open()).records.some(row=>row.id===gone.id))
  const fresh=await f.api.readCalendarWindow(window)
  assert.deepEqual(requested,window)
  assert.equal(fresh.records.find(row=>row.id===today.id).title,'Verified more recent title')
  assert.ok(!fresh.records.some(row=>row.id===gone.id))
  assert.equal(f.counts.archiveReads,0)
  assert.equal(await f.api.readSavedCalendarWindow(window),null)
  f.archive.resolve({version:1,accountKey:cacheKey(account),records:original.records,collections:original.collections,statuses:original.statuses})
  const restored=await f.api.readSavedRecordDetails({id:today.id})
  assert.ok(restored.records.some(row=>row.id===older.id))
  assert.ok(!restored.records.some(row=>row.id===gone.id))
  assert.equal(restored.records.find(row=>row.id===today.id).title,'Verified more recent title')
})

test('reopening a covered indexed window during a broad refresh avoids a competing visible-date read',async t=>{
  const port=storagePort(),saved={...state,records:[today,task]}
  await createIndexedSourceView(port.sourceView).save(account,saved,{calendarHistoryDays:null})
  let narrowReads=0
  const app=mobile(port,{online:true,readTimeline:async()=>{++narrowReads;return {records:[],collections:[],statuses:[]}}})
  t.after(()=>app.close())
  await app.open()
  const full=app.api.refresh()
  await until(()=>app.counts,n=>n.archiveReads===1)
  const view=await app.api.readCalendarWindow({from:now-day,to:now+day})
  assert.ok(view.records.some(r=>r.id===today.id))
  assert.equal(narrowReads,0)
  app.archive.resolve({version:1,accountKey:cacheKey(account),records:saved.records,collections:saved.collections,statuses:saved.statuses,calendarHistoryDays:null})
  await app.historyStarted.promise
  app.close()
  await full
})

test('an early window can replace a visible event without invalidating the complete archive used to prime DAV',async t=>{
  const port=storagePort(),calendarUrl=taskUrl,href=calendarUrl+'event.ics'
  const collection={...calendar,readonly:false,remote:{href:calendarUrl}}
  const savedEvent={...today,identity:{source:'calendar',key:'example',locator:href},etag:'"old"',readonly:false,
    remote:{href,raw:'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:example\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n'}}
  const saved={...state,collections:[collection],records:[savedEvent]}
  const checkpoint={version:1,projectionVersion:DAV_PROJECTION_VERSION,accountKey:cacheKey(account),collections:[{
    href:calendarUrl,components:['VEVENT'],token:{kind:'sync-token',value:'example'},readonly:false,from:now-day,to:now+day,
    resources:[{href,etag:'"old"',taskKeys:[],eventKeys:['example']}]}]}
  await createIndexedSourceView(port.sourceView).save(account,saved)
  let primed
  const app=mobile(port,{online:true,
    readTimeline:async()=>({records:[{...savedEvent,etag:'"new"',title:'Recently changed'}],collections:[collection],statuses:[{source:'calendar',state:'connected',count:1}]}),
    primeDavState:input=>{primed=checkedDavCheckpoint(input.checkpoint,{...input,serverUrl:account.serverUrl});return Boolean(primed)},
  })
  t.after(()=>app.close())
  await app.open()
  await app.api.readCalendarWindow({from:now-day,to:now+day})
  app.archive.resolve({version:1,accountKey:cacheKey(account),records:saved.records,collections:saved.collections,statuses:saved.statuses,davCheckpoint:checkpoint})
  const restored=await app.api.readSavedRecordDetails({id:today.id})
  assert.equal(restored.records.find(r=>r.id===today.id).title,'Recently changed')
  assert.equal(primed?.collections[0]?.resources[0]?.etag,'"old"')
})

test('a newer headless launch remains protected across repeated indexed writes and a first writer',async()=>{
  const port=storagePort(), existing=createIndexedSourceView(port.sourceView), firstWriter=createIndexedSourceView(port.sourceView)
  const original={...state,records:[task,today]}, changed={...original,records:[{...task,title:'Current example task'}]}
  const window={from:now-day,to:now+day}
  await existing.save(account,original)
  assert.ok(await firstWriter.read(account,window))
  port.headlessPublication()
  await assert.rejects(existing.save(account,changed),{code:'CANCELLED'})
  await assert.rejects(existing.save(account,changed),{code:'CANCELLED'})
  await assert.rejects(firstWriter.save(account,changed),{code:'CANCELLED'})
  assert.deepEqual(port.writes,[{kind:'generation',rows:2}])
  existing.reset()
  assert.equal(await existing.save(account,changed),true)
  assert.deepEqual((await existing.read(account,window)).state.records.map(row=>row.title),['Current example task'])
})

test('a rejected indexed generation cannot replace the newer native legacy launch',async t=>{
  const port=storagePort(), original={...state,records:[task,today]}
  await createIndexedSourceView(port.sourceView).save(account,original)
  const f=mobile(port,{online:true,readAll:async()=>({records:original.records,collections:original.collections,statuses:original.statuses})})
  t.after(()=>f.close())
  await f.open()
  f.archive.resolve({version:1,accountKey:cacheKey(account),records:original.records,collections:original.collections,statuses:original.statuses})
  await until(f.api.getState,value=>!value.deviceSync.restoring)
  port.headlessPublication()
  await f.api.refresh()
  assert.deepEqual(port.writes,[{kind:'generation',rows:2}])
  assert.equal(f.counts.launchWrites,0)
})

test('selected indexed items accept durable edits while planner restoration and the history read are pending', {timeout:5000}, async t=>{
  const port=storagePort(), planner=deferred(), access=deferred(), scoped=deferred(), historyStarted=deferred()
  const writableCalendar={...calendar,remote:{href:taskUrl}}
  const board={id:'board',source:'deck',title:'Fixture board',remote:{nativeId:3},stacks:[{id:4,title:'Doing'}]}
  const card={id:'card',kind:'card',source:'deck',title:'Fixture card',collectionId:board.id,stackId:4,etag:'"123"',
    body:'First copy',identity:{source:'deck',key:'fixture-card',locator:account.serverUrl+'/index.php/apps/deck/api/v1.0/boards/3/stacks/4/cards/5'},
    remote:{nativeId:5,boardId:3,stackId:4,snapshot:{id:5,stackId:4,title:'Fixture card',description:'First copy'}}}
  const davRow=(row,component)=>({...row,etag:'"1"',body:'First copy',
    identity:{source:row.source,key:row.id,locator:taskUrl+row.id+'.ics'},
    remote:{href:taskUrl+row.id+'.ics',uid:row.id,raw:'BEGIN:VCALENDAR\r\nBEGIN:'+component+'\r\nUID:'+row.id+'\r\nEND:'+component+'\r\nEND:VCALENDAR\r\n'}})
  const savedTask=davRow(task,'VTODO'), savedEvent={...davRow(today,'VEVENT'),eventScheduling:{role:'none',attendees:[]}}
  const saved={...state,collections:[tasks,board,writableCalendar],records:[savedTask,card,savedEvent]}
  await createIndexedSourceView(port.sourceView).save(account,saved)
  const app=mobile(port,{online:true,metadataReady:planner.promise,
    readSourceAccess:async({onCollections})=>{
      await access.promise
      onCollections({sources:['tasks','calendar','deck'],collections:saved.collections})
      return {errors:[]}
    },
    readTimeline:async()=>{historyStarted.resolve();return scoped.promise},
  })
  const emptyWindow={records:[],collections:[],statuses:[]}
  t.after(()=>{planner.resolve();access.resolve();scoped.resolve(emptyWindow);app.close()})
  await app.open()
  const resume=app.api.resumeSync('open')
  const history=app.api.readCalendarWindow({from:now-200*day,to:now-199*day}).catch(()=>{})
  await Promise.race([historyStarted.promise,history.then(()=>assert.fail('History read was skipped'))])
  await until(app.api.getState,s=>s.queuedNativeOperations?.includes('createTask'))
  const before=await app.api.getState()
  assert.ok(before.deviceSync.restoring)
  assert.equal(before.records.some(row=>row.localEdit),false)
  assert.equal(before.queuedNativeOperations.includes('setTaskCompleted'),false)
  const taskDetail=await app.api.readSavedRecordDetails({id:task.id})
  assert.equal(taskDetail.records.find(row=>row.id===task.id).localEdit,true)
  const taskSave=await app.api.setTaskCompleted({id:task.id,etag:savedTask.etag,completed:true,requireRemote:false})
  assert.equal(taskSave.records.find(row=>row.id===task.id).completed,true)
  const cardDetail=await app.api.readSavedRecordDetails({id:card.id})
  assert.equal(cardDetail.records.find(row=>row.id===card.id).localEdit,false)
  const eventDetail=await app.api.readSavedRecordDetails({id:today.id})
  assert.equal(eventDetail.records.find(row=>row.id===today.id).localEdit,false)
  access.resolve()
  await until(app.api.getState,s=>s.records.filter(row=>row.localEdit).length===3)
  await assert.rejects(app.api.updateDescription({id:card.id,etag:'"stale"',description:'Conflicting change',requireRemote:false}),{code:'CONFLICT'})
  assert.equal(port.outbox.size,1)
  await app.api.updateDescription({id:card.id,etag:card.etag,description:'Local draft',requireRemote:false})
  await app.api.updateEvent({id:today.id,etag:savedEvent.etag,title:'Local booking',requireRemote:false})
  const pending=await app.api.getState()
  assert.ok(pending.deviceSync.restoring)
  assert.equal(pending.records.find(row=>row.id===today.id).title,'Local booking')
  assert.equal(port.outbox.size,3)
  assert.equal(app.counts.archiveReads,0)
  planner.resolve();scoped.resolve(emptyWindow);app.close()
  await Promise.allSettled([resume,history])
})

test('private archive recovery offers allowed DAV rows for revision checks without a collection checkpoint',async t=>{
  const port=storagePort()
  const visible={...calendar,remote:{href:taskUrl}}, hidden={...calendar,id:'shared',remote:{href:taskUrl.replace('/work/','/shared/')}}
  const saved={...state,collections:[visible,hidden],records:[today,{...today,id:'old-shared-event',collectionId:hidden.id}]}
  await createIndexedSourceView(port.sourceView).save(account,saved)
  const calls=[]
  const app=mobile(port,{denials:[{source:'calendar',code:'PERMISSION',collection:hidden.remote.href}],primeDavState:input=>{calls.push(input);return false}})
  t.after(()=>app.close())
  await app.open()
  assert.equal(calls.length,0)
  app.archive.resolve({version:1,accountKey:cacheKey(account),records:saved.records,collections:saved.collections,statuses:saved.statuses})
  const refresh=app.api.refresh()
  await app.historyStarted.promise
  // Both the initial reader and the freshly authorized transport receive the
  // eligible private bodies. Neither can reinstate the denied calendar.
  assert.equal(calls.length,2)
  for (const prime of calls) {
    assert.equal(prime.checkpoint,undefined)
    assert.deepEqual(prime.collections.map(row=>row.id),[visible.id])
    assert.deepEqual(prime.records.map(row=>row.id),[today.id])
  }
  app.close();await refresh
})
