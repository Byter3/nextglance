import {runDurableEdit} from '../src/durable-edits.mjs'
import {projectPendingView} from '../src/pending-view.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {cacheKey} from '../src/account-cache-keys.mjs'
import {createDurableController} from '../src/durable-controller.mjs'
import {prepareDurableEdit} from '../src/durable-edits.mjs'
import {createHeadlessNativeEditExchange,runHeadlessNativeEdit} from '../src/headless-native-edit.mjs'

const serverUrl='https://planner.example.test/nextcloud'
const account={serverUrl,username:'tester',name:'fixture-user'}
const id='ca55abba-cafe-4cab-8515-111111111111'
const collectionHref=serverUrl+'/remote.php/dav/calendars/tester/work/'
const href=collectionHref+'fixture-task.ics'
const collection={id:'task-list',source:'tasks',title:'Work',remote:{href:collectionHref}}
const record={id:'task-one',source:'tasks',kind:'task',title:'Prepare a draft',body:'First description',collectionId:collection.id,
  etag:'"previous"',status:'NEEDS-ACTION',percentComplete:0,remote:{href,uid:'fixture-task'},readonly:false}
const now=()=>Date.UTC(2026,10,30,12)
const world=()=>({mayHaveSent:false,accepts:0,requests:[],entries:new Map(),lostReply:false,document:task()})
const task=(status='NEEDS-ACTION',summary=record.title,description=record.body)=>[
  'BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Fixture//EN','BEGIN:VTODO','UID:fixture-task',
  `SUMMARY:${summary}`,`DESCRIPTION:${description}`,`STATUS:${status}`,`PERCENT-COMPLETE:${status==='COMPLETED'?100:0}`,
  'END:VTODO','END:VCALENDAR','',
].join('\r\n')
const row=(name,body)=>`<d:response><d:href>${name}</d:href><d:propstat><d:prop>${body}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`
const inventory=`<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">${row(collectionHref,
  '<d:resourcetype><d:collection/><c:calendar/></d:resourcetype><d:current-user-privilege-set><d:privilege><d:write/></d:privilege></d:current-user-privilege-set><c:supported-calendar-component-set><c:comp name="VTODO"/><c:comp name="VEVENT"/></c:supported-calendar-component-set>')}</d:multistatus>`
const version=server=>server.accepts?`"new-${server.accepts}"`:record.etag
const response=(status,body='',headers={})=>({status,body,headers})
const run=(server,entry,predecessor)=>runHeadlessNativeEdit({account,entry,predecessor,mayHaveSent:server.mayHaveSent,now:now()}, async(kind, options)=>{
  if (kind==='intent-to-send') {
    if (server.failJournal) return {sent:false}
    server.mayHaveSent=true
    return {sent:true}
  }
  assert.equal(kind,'request')
  const {method,url,headers,body}=options
  server.requests.push({method,url,headers})
  if (server.denied) return response(403)
  if (method==='PROPFIND'&&url===collectionHref) return response(207,inventory)
  if (method==='GET'&&url===href) return server.document?response(200,server.document,{etag:version(server)}):response(404)
  if (method==='DELETE'&&url===href) {
    assert.equal(server.mayHaveSent,true)
    if(headers['If-Match']!==version(server))return response(412)
    server.accepts++;server.document=null
    if(server.lostReply){server.lostReply=false;throw Object.assign(Error('Lost DELETE reply'),{code:'NETWORK'})}
    return response(204)
  }
  if (method==='GET'&&server.entries.has(url)) return response(200,server.entries.get(url),{etag:version(server)})
  if (method==='PUT') {
    assert.equal(server.mayHaveSent,true,'attempt must be persisted before PUT')
    if (url===href) {
      assert.equal(headers['If-Match'],version(server))
      server.document=body
    } else {
      assert.equal(url,entry.href)
      assert.equal(headers['If-None-Match'],'*')
      if(server.entries.has(url))return response(412)
      server.entries.set(url,body)
    }
    server.accepts++
    if (server.lostReply) {server.lostReply=false;throw Object.assign(Error('Lost response'),{code:'NETWORK'})}
    return response(201,'',{etag:version(server)})
  }
  if(method==='POST'&&entry.operation==='createNote') {
    assert.equal(server.mayHaveSent,true,'attempt must be persisted before POST')
    server.accepts++
    throw Object.assign(Error('Lost Notes response'),{code:'NETWORK'})
  }
  throw Error(`Unexpected fixture request ${method}`)
})

const edit = ({operation='setTaskCompleted',input={id:record.id,completed:true},...options}={})=>prepareDurableEdit({
  id,operation,input,record,collection,serverUrl,accountKey:cacheKey(account),...options,
})

const reviewed=()=>({...record,identity:{source:'tasks',key:'task'},remote:{...record.remote,raw:task()}})
const deletion=(opts={})=>edit({operation:'deleteTask',record:reviewed(),
  input:{id:record.id,etag:record.etag,expectedAccount:account,requireRemote:false},...opts})

test('a pending task deletion hides the app and widget rows through a lost DELETE reply and restart',async()=>{
  const server=world(),entry=deletion(),key=cacheKey(account)
  const state={records:[reviewed()],statuses:[]}
  const widget={...entry,record:{id:record.id,collectionId:record.collectionId,source:record.source,identity:{key:'task'}}}
  for(const copy of [entry,widget]){
    for(const status of ['sending','pending','waiting'])assert.deepEqual(projectPendingView(state,[{entry:copy,status}],key),[])
    assert.deepEqual(projectPendingView(state,[{entry:copy,status:'review'}],key),state.records)
    assert.deepEqual(projectPendingView(state,[{entry:copy,status:'sending'}],'another'),state.records)
  }
  server.lostReply=true
  assert.deepEqual(await run(server,entry),{status:'waiting',code:'NETWORK'})
  assert.equal(server.accepts,1)
  server.requests=[]
  const result=await run(server,structuredClone(entry))
  assert.equal(result.status,'confirmed',JSON.stringify(result))
  assert.equal(result.deleted,true)
  assert.equal(server.accepts,1)
  assert.deepEqual(server.requests.map(request=>request.method),['PROPFIND','GET'])
})

test('a pending delete never derives a new version from a different target, account, unknown receipt, or unrelated edit',async()=>{
  const server=world(),predecessorId='ca55abba-cafe-4cab-8515-111111111112'
  const entry=deletion({predecessorId})
  const outcome={status:'confirmed',verifiedWrite:true,record:{...reviewed(),etag:'"new-1"'},collection}
  const proof={id:predecessorId,accountKey:cacheKey(account),targetKey:entry.targetKey,outcome}
  for(const wrong of [undefined,{...proof,id},{...proof,targetKey:'other'},{...proof,accountKey:'other'},
    {...proof,outcome:{...outcome,verifiedWrite:false}}, {...proof,outcome:{...outcome,status:'review'}},
    {...proof,outcome:{...outcome,record:{...outcome.record,body:'Changed elsewhere'}}},
    {...proof,outcome:{...outcome,record:{...outcome.record,remote:{...outcome.record.remote,uid:'other'}}}}]){
    assert.deepEqual(await run(server,entry,wrong),{status:'review',code:'CONFLICT'})
  }
  assert.equal(server.requests.length,0)
  server.denied=true
  assert.equal((await run(server,entry,proof)).status,'review')
  assert.equal(server.accepts,0)
  assert.equal(server.requests.some(row=>row.method==='DELETE'),false)
})

test('local task deletion rejects weak revisions, unverified display rows, recurrence and invitations',()=>{
  for(const row of [record,{...reviewed(),etag:'W/"previous"'},{...reviewed(),readonly:true},
    ...['RRULE:FREQ=DAILY','ATTENDEE:mailto:person@example.test','RECURRENCE-ID:20260601'].map(line=>
      ({...reviewed(),remote:{...record.remote,raw:task().replace('END:VTODO',line+'\r\nEND:VTODO')}}))]){
    assert.throws(()=>deletion({record:row}))
  }
})

test('conditional task edit recovers a committed lost response using only exact reads',async()=>{
  const server=world(),entry=edit()
  server.lostReply=true
  assert.deepEqual(await run(server,entry),{status:'waiting',code:'NETWORK'})
  server.requests=[]
  const result=await run(server,JSON.parse(JSON.stringify(entry)))
  assert.equal(result.status,'confirmed',JSON.stringify(result))
  assert.equal(result.record.completed,true)
  assert.equal(server.accepts,1)
  assert.deepEqual(server.requests.map(request=>request.method),['PROPFIND','GET'])
})

test('restart-safe conditional CalDAV create keeps one identity after a lost response',async()=>{
  const server=world()
  server.lostReply=true
  const entry=edit({operation:'createTask',input:{title:'Send draft',collectionId:collection.id},record:undefined})
  assert.deepEqual(await run(server,entry),{status:'waiting',code:'NETWORK'})
  assert.equal(server.entries.size,1)
  const result=await run(server,entry)
  assert.equal(result.status,'confirmed')
  assert.equal(result.record.remote.uid,id)
  assert.equal(result.record.remote.href,entry.href)
  assert.equal(server.accepts,1)
})

test('ordinary task and event intents retain normalized categories through queue recovery', async () => {
  for (const operation of ['createTask','createEvent']) {
    const isEvent=operation==='createEvent'
    const entry=edit({operation,collection:isEvent?{...collection,source:'calendar'}:collection,input:{title:'Tagged fixture',tags:[' Studio ','Delivery, urgent','Studio'],...(isEvent?{start:'2026-11-30T09:00:00Z',end:'2026-11-30T10:00:00Z'}:{})}})
    assert.deepEqual(entry.input.tags,['Studio','Delivery, urgent'])
    assert.deepEqual(entry.optimistic.tags,entry.input.tags)
    const server=world();server.lostReply=true
    assert.equal((await run(server,entry)).status,'waiting')
    const result=await run(server,JSON.parse(JSON.stringify(entry)))
    assert.equal(result.status,'confirmed',JSON.stringify(result))
    assert.deepEqual(result.record.tags,entry.input.tags)
    assert.equal(server.accepts,1)
  }
})

test('an uncertain Notes create is held for review without repeating POST',async()=>{
  const server=world()
  const entry=edit({operation:'createNote',input:{title:'Meeting note',content:'Follow-up'},record:undefined,
    collection:{id:'notes',source:'notes',title:'Notes',remote:{category:''}}})
  assert.deepEqual(await run(server,entry),{status:'review',code:'UNCERTAIN_CREATE'})
  assert.deepEqual(await run(server,entry),{status:'review',code:'UNCERTAIN_CREATE'})
  assert.equal(server.accepts,1)
})

test('durable save rebases an unrelated change and holds overlapping edits and revocation',async()=>{
  const server=world()
  const entry=edit({operation:'updateDescription',input:{id:record.id,description:'Updated details'}})
  server.document=task('NEEDS-ACTION','New title')
  const outcome=await run(server,entry)
  assert.equal(outcome.status,'confirmed',JSON.stringify(outcome))
  assert.equal(outcome.record.title,'New title')
  assert.equal(outcome.record.body,'Updated details')
  const overlapping=world();overlapping.document=task('NEEDS-ACTION',record.title,'Server changed this too')
  assert.deepEqual(await run(overlapping,entry),{status:'review',code:'CONFLICT',current:{body:'Server changed this too'},fields:['body']})
  assert.equal(overlapping.accepts,0)
  const denied=world();denied.denied=true
  assert.deepEqual(await run(denied,entry),{status:'review',code:'PERMISSION'})
  assert.equal(denied.accepts,0)
})

test('a failed attempt journal blocks every mutation and a cross-account entry cannot send',async()=>{
  const server=world()
  server.failJournal=true
  const entry=edit()
  assert.equal((await run(server,entry)).status,'waiting')
  assert.equal(server.mayHaveSent,false)
  assert.equal(server.requests.some(request=>request.method==='PUT'),false)
  server.requests=[]
  assert.deepEqual(await run(server,{...entry,accountKey:'a'.repeat(64)}),{status:'review',code:'VALIDATION'})
  assert.deepEqual(server.requests,[])
})

test('headless request exchange fences the durable attempt ahead of the write',async()=>{
  const run=createHeadlessNativeEditExchange({account,entry:edit(),mayHaveSent:false,now:now()})
  const discovery=await run(null)
  assert.equal(discovery.call.method,'PROPFIND')
  const read=await run({id:discovery.call.id,value:response(207,inventory)})
  assert.equal(read.call.method,'GET')
  const before=await run({id:read.call.id,value:response(200,task(),{etag:record.etag})})
  assert.equal(before.call.kind,'intent-to-send')
  const write=await run({id:before.call.id,value:{sent:true}})
  assert.equal(write.call.method,'PUT')
  assert.equal(write.call.headers['If-Match'],record.etag)
  const outcome=await run({id:write.call.id,value:response(200,'',{etag:'"new"'})})
  assert.equal(outcome.done.status,'confirmed',JSON.stringify(outcome.done))
})

test('one end-of-list edit resolves the planner alias exactly once for 10,000 rows',async t=>{
  const data={records:[...Array.from({length:9999},(_,i)=>({id:'unrelated-'+i})),record],collections:[collection],statuses:[]}
  const selected={active:account,epoch:1,visible:true}
  const controller=createDurableController({
    call:async ({operation,entry})=>operation==='list'?{supported:true,entries:[]}:{entry:{entry,status:'pending',attempts:0}},
    context:()=>selected,current:()=>true,changed:()=>{},timers:{setTimeout(){},clearTimeout(){}},now,makeId:()=>id,
  })
  await controller.refresh()
  let resolutions=0
  const started=performance.now()
  const saved=await controller.enqueue('setTaskCompleted',{id:record.id,completed:true},selected,()=>data,current=>{resolutions++;return current})
  const elapsedMs=performance.now()-started
  assert.equal(saved.id,id)
  assert.equal(resolutions,1)
  t.diagnostic(JSON.stringify({fixtureRows:data.records.length,resolutions,elapsedMs,physicalDevice:false}))
})

test('queued high-priority cards carry the request and a visible provisional label',()=>{
  const destination={id:'board',source:'deck',title:'Board',remote:{nativeId:7},stacks:[{id:'4',title:'To do'}]}
  const input={title:'Review',stackId:'4',collectionId:'board',highPriority:true}
  const entry=edit({operation:'createCard',input,collection:destination,record:undefined})
  assert.equal(entry.input.highPriority,true)
  assert.deepEqual(entry.optimistic.tags,['High Priority'])
  assert.throws(()=>edit({operation:'createCard',input:{...input,highPriority:1},collection:destination,record:undefined}),{code:'VALIDATION'})
})

test('local projection appears only after enqueue confirms and pending survives a new controller',async()=>{
  const data={records:[record],collections:[collection],statuses:[]}
  const selected={active:account,epoch:1,visible:true}
  const stored=[]
  let failCommit=false, changes=0, ownerRevision='empty', cacheHits=0
  const call=async ({operation,entry,revision})=>{
    if (operation==='list') {
      if(revision===ownerRevision){cacheHits++;return {supported:true,revision}}
      return {supported:true,revision:ownerRevision,entries:structuredClone(stored)}
    }
    if (failCommit) throw Error('Disk failed')
    const row={entry,status:'pending',attempts:0,mayHaveSent:false,nextAttemptAt:0}
    stored.push(row)
    ownerRevision='pending'
    return {supported:true,entry:row}
  }
  const make=()=>createDurableController({call,context:()=>selected,current:()=>true,adopt:()=>false,
    changed:()=>changes++,timers:{setTimeout(){},clearTimeout(){}},now,makeId:()=>id})
  const controller=make()
  await controller.refresh()
  const command=()=>controller.enqueue('setTaskCompleted',{id:record.id,completed:true},selected,()=>data,id=>id)
  failCommit=true
  await assert.rejects(command,/Disk failed/)
  assert.equal(controller.project(data,true).records[0].completed,undefined)
  assert.equal(stored.length,0)
  failCommit=false
  assert.equal((await command()).id,id)
  assert.equal(controller.project(data,true).records[0].completed,true)
  assert.equal(controller.project(data,true).pendingNativeEdits[0].status,'pending')
  const reopened=make()
  await reopened.refresh()
  await reopened.refresh()
  const projected=reopened.project(data,true)
  assert.equal(projected.records[0].completed,true)
  assert.equal(cacheHits,1,'an unchanged queue keeps its pending projection without reloading the payload')
  stored[0].status='sending';ownerRevision='sending'
  await reopened.refresh()
  assert.equal(reopened.project(data,true).pendingNativeEdits[0].status,'sending')
  assert.equal(reopened.project(data,true).records,projected.records,'status-only upload progress does not remap records')
  assert.ok(changes>0)
})

test('a committed local edit does not wait for an unrelated server receipt to be adopted', async () => {
  const data = {records:[record],collections:[collection],statuses:[]}
  const selected = {active:account,epoch:1,visible:true}
  const receiptId = 'ca55abba-cafe-4cab-8515-222222222222'
  const receipt = prepareDurableEdit({id:receiptId,operation:'createTask',input:{title:'Earlier draft',collectionId:collection.id},
    collection,serverUrl,accountKey:cacheKey(account)})
  const confirmed = {entry:receipt,status:'confirmed',attempts:1,mayHaveSent:true,nextAttemptAt:0}
  let exposeReceipt = false, finishAdoption, startedAdoption
  const adoption = new Promise(resolve => {finishAdoption=resolve})
  const entered = new Promise(resolve => {startedAdoption=resolve})
  const nativeOperations = []
  const controller = createDurableController({context:()=>selected,current:()=>true,changed:()=>{},
    timers:{setTimeout(){},clearTimeout(){}},now,makeId:()=>id,adopt:()=>{startedAdoption();return adoption},
    call:async ({operation,entry,id}) => {
      nativeOperations.push(operation)
      if(operation==='list') return {supported:true,entries:exposeReceipt?[confirmed]:[],revision:'fixture-revision'}
      if(operation==='enqueue') return {entry:{entry,status:'pending',attempts:0,mayHaveSent:false,nextAttemptAt:0}}
      assert.equal(id,receiptId)
      return {changed:true}
    }})
  await controller.refresh()
  exposeReceipt = true
  const inspecting = controller.refresh()
  await entered
  try {
    const pending = await controller.enqueue('setTaskCompleted',{id:record.id,completed:true},selected,()=>data,value=>value)
    assert.equal(pending.id,id)
    assert.deepEqual(nativeOperations,['list','list','enqueue'])
    assert.equal(controller.project(data,true).records.find(row=>row.id===record.id).completed,true)
  } finally { finishAdoption(true) }
  await inspecting
  assert.deepEqual(controller.project(data,true).pendingNativeEdits.map(row=>row.id),[id])
  assert.deepEqual(nativeOperations,['list','list','enqueue','acknowledge'])
})

test('pending dates join public saved rows before details restore and denial takes precedence',()=>{
  const existing={...record,identity:{key:'fixture-calendar-member'}}
  const key=cacheKey(account)
  const entry=edit({operation:'updateRecordDates',record:existing,input:{id:record.id,due:'2026-12-03'}})
  const queued=[{entry,status:'pending'}]
  const {identity,remote,...display}=existing
  const state={records:[display],statuses:[]}
  assert.equal(projectPendingView(state,queued,key)[0].due,'2026-12-03')
  assert.equal(projectPendingView(state,queued,'different-account')[0].due,undefined)
  state.statuses=[{source:'tasks',revokedCollectionIds:[collection.id]}]
  assert.equal(projectPendingView(state,queued,key)[0].due,undefined)
})

test('only the exact newly discovered DAV resource is held for an optimistic create handoff',()=>{
  const entry=edit({operation:'createTask',input:{title:'Prepare a draft'},record:undefined})
  const created={...record,id:'server-task',remote:{href:entry.href,uid:entry.id}}
  const neighbours=[
    {...created,id:'other-uid',remote:{...created.remote,uid:'independent'}},
    {...created,id:'other-collection',collectionId:'other'},
    {...created,id:'other-href',remote:{...created.remote,href:href}},
  ]
  const state={records:[created,...neighbours],statuses:[]}, pending=[{status:'sending',entry}]
  const ids=(rows,status=pending,key=entry.accountKey)=>projectPendingView(rows,status,key,{waitForCreateAlias:true}).map(item=>item.id)
  assert.deepEqual(ids(state),[...neighbours.map(item=>item.id),entry.optimistic.id])
  assert.deepEqual(ids(state,pending,'different-account'),state.records.map(item=>item.id))
  assert.deepEqual(ids(state,[{entry,status:'review'}]),[...state.records.map(item=>item.id),entry.optimistic.id])
  assert.deepEqual(ids({...state,recordIdAliases:{[entry.optimistic.id]:created.id}}),state.records.map(item=>item.id))
})

test('queued note resumes confirmed file ID and retries only outstanding memberships',async()=>{
  const folder={id:'folder',source:'notes',title:'General',remote:{category:'General'}}
  const input={title:'Review',content:'A short memo',category:'Production/Reviews',tagIds:['7'],newTags:['review']}
  const entry=edit({operation:'createNote',record:undefined,collection:folder,input})
  assert.equal(entry.input.category,input.category)
  assert.deepEqual(entry.input.tagIds,['7'])
  assert.deepEqual(entry.input.newTags,['review'])
  const created={id:'note-12',fileId:'12',source:'notes',kind:'note',title:input.title,collectionId:'reviews',collectionTitle:input.category,remote:{nativeId:'12',category:input.category}}
  let creates=0,adds=0
  const client={createNote:async()=>{creates++;return {id:12}},createdRecord:async(_source,saved)=>{assert.equal(String(saved.id),'12');return created},
    addNoteTags:async(args)=>{assert.deepEqual(args.tagIds,['7']);if(++adds===1)throw Object.assign(Error(),{code:'NETWORK'});return {tags:[{id:'7',title:'review'}]}}}
  const first=await runDurableEdit({entry,client,accountKey:cacheKey(account)})
  assert.equal(first.status,'waiting')
  const resumed=await runDurableEdit({entry,client,accountKey:cacheKey(account),mayHaveSent:true,createdNote:'12'})
  assert.equal(resumed.status,'confirmed')
  assert.deepEqual(resumed.record.tags,['review'])
  assert.equal(creates,1)
  assert.equal(adds,2)
  assert.equal((await runDurableEdit({entry,client,accountKey:cacheKey(account),mayHaveSent:true})).code,'UNCERTAIN_CREATE')
})
