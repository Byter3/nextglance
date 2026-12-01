import test from 'node:test'
import assert from 'node:assert/strict'
import {createMetadataStore} from '../src/metadata.mjs'
import {createSlotCache} from '../src/cache.mjs'
import {createPlannerWorkspace} from '@nextspace/core/planner.mjs'
import {FolderWorkspaceClient, assembleWorkspace, sharedFolderHash} from '@nextspace/nextcloud-client/planner-folder.mjs'
import {createHeadlessPlannerExchange,createHeadlessExchange} from '../src/headless-planner.mjs'
import {plannerDocumentCache} from '../src/planner-document-cache.mjs'
import {metadataKey} from '../src/account-cache-keys.mjs'
import {checklistTaskCandidates,prepareCardTask} from '@nextspace/core/card-tasks.mjs'
import {subtaskRelations} from '@nextspace/core/subtasks.mjs'
import {createDurableController} from '../src/durable-controller.mjs'
import {createHeadlessNativeEditExchange,runHeadlessNativeEdit} from '../src/headless-native-edit.mjs'

const clone = value => structuredClone(value)
const KEY = 'a'.repeat(64), OTHER_KEY = 'b'.repeat(64)
const deferred = () => { let resolve; const promise = new Promise(yes => { resolve = yes }); return {promise, resolve} }
const org = workspace => ({spaces: workspace.spaces, categories: workspace.categories, projects: workspace.projects})
function workspace() {
  const result = createPlannerWorkspace()
  result.spaces = [{id: 'life', name: 'Daily life', color: '#1166aa', collectionIds: ['deck', 'calendar'], defaultCalendarId: 'calendar'}, {id: 'work', name: 'Client work', color: '#226644', collectionIds: ['deck']}]
  result.categories = [{id: 'personal', spaceId: 'life', name: 'Personal', color: '#778899', collectionIds: ['deck']}, {id: 'home', spaceId: 'work', name: 'Home', color: '#554433', collectionIds: ['deck']}]
  result.projects = [{id: 'project', spaceId: 'life', categoryId: 'personal', name: 'Website', collectionIds: [], recordIds: ['unavailable-record']}]
  result.relations = [{id: 'link', type: 'reference', fromId: 'unavailable-record', toId: 'note'}]
  result.properties.item = {estimate: 90}
  return result
}
function disk() {
  const files = new Map()
  const io = {size: async path => files.has(path) ? Buffer.byteLength(files.get(path)) : null, read: async path => files.get(path) ?? null, write: async (path, text) => { files.set(path, text) }, remove: async path => { files.delete(path) }}
  return {files, io, cache: () => createSlotCache(io)}
}
function cloud(legacy = null) {
  const files = new Map(), writes = [], listings = []
  let version = 0
  const api = {
    files, writes, listings, legacy, beforeWrite: null, beforeRead: null,
    readWorkspace: async () => ({workspace: clone(api.legacy), etag: api.legacy ? '"legacy"' : null}),
    listPlannerFiles: async directory => {
      listings.push(directory)
      const prefix = `${directory}/`, entries = new Map()
      for (const [path, value] of files) if(path.startsWith(prefix)) {
        const relative = path.slice(prefix.length), slash = relative.indexOf('/')
        if(slash < 0) entries.set(path,{path,etag:value.etag})
        else {const child=prefix+relative.slice(0,slash);entries.set(child,{path:child,collection:true})}
      }
      return {exists:true,files:[...entries.values()]}
    },
    readPlannerFile: async path => { if (api.beforeRead) await api.beforeRead(path); return clone(files.get(path) || {document: null, etag: null}) },
    writePlannerFile: async (path, document, etag) => {
      if (api.beforeWrite) await api.beforeWrite(path, clone(document))
      if (etag !== (files.get(path)?.etag || null)) throw Object.assign(new Error('Conditional conflict'), {code: 'CONFLICT', status: 412})
      const saved = {document: clone(document), etag: `"v${++version}"`}
      files.set(path, saved); writes.push({path, document: clone(document), etag}); return {etag: saved.etag}
    },
    mutate: (path, update) => { const saved = files.get(path); files.set(path, {document: update(clone(saved.document)), etag: `"v${++version}"`}) },
    manifest: () => files.get('manifest.json')?.document,
    data: () => { const marker = api.manifest(), prefix = `${marker.generation}/`; return assembleWorkspace(new Map([...files].filter(([path]) => path.startsWith(prefix) && !/\/legacy-(?:import|original)\.json$/.test(path)).map(([path, data]) => [path.slice(prefix.length), data.document]))) },
  }
  return api
}
async function seed(remote, value = workspace()) { const folder = new FolderWorkspaceClient(remote), read = await folder.readWorkspace(); await folder.writeWorkspace(value, read.etag); return remote }
async function mobile(remote, storage = disk(), key = KEY, options = {}) { const store = createMetadataStore({cache: storage.cache(), key, client: remote, ...options}); await store.load(); return {store, storage} }
async function edit(store, callback) { const current = store.getState(); callback(current.workspace); return store.saveWorkspace(current.workspace, current.revision) }

test('unchanged planner reuses an accepted folder read but checks versions and required files', async () => {
  const remote = await seed(cloud())
  const {store} = await mobile(remote)
  const generation = remote.manifest().generation
  const countRoot = () => remote.listings.filter(directory => directory === generation).length
  remote.listings.length = 0
  assert.equal((await store.sync()).storage.syncStatus, 'synced')
  assert.equal(countRoot(), 2)

  remote.listings.length = 0
  assert.equal((await store.sync()).storage.syncStatus, 'synced')
  assert.equal(countRoot(), 1)

  remote.listings.length = 0
  remote.mutate(`${generation}/organization.json`, document => {
    document.value.projects[0].name = 'Peer project'
    return document
  })
  assert.equal((await store.sync()).workspace.projects[0].name, 'Peer project')
  assert.equal(countRoot(), 2)

  remote.files.delete(`${generation}/organization.json`)
  const missing = await store.sync()
  assert.equal(missing.storage.errorCode, 'FOLDER_MISSING')
  assert.equal(missing.workspace.projects[0].name, 'Peer project')
})

test('pending writes and a changed connection run full planner validation', async () => {
  const remote = await seed(cloud())
  let connection = {}
  const {store} = await mobile(remote, disk(), KEY, {getConnection: () => connection})
  await store.sync()
  const generation = remote.manifest().generation
  const countRoot = () => remote.listings.filter(directory => directory === generation).length
  remote.listings.length = 0
  connection = {}
  assert.equal((await store.sync()).storage.syncStatus, 'synced')
  assert.equal(countRoot(), 2)

  remote.listings.length = 0
  await edit(store, workspace => { workspace.projects[0].name = 'Queued project' })
  remote.beforeWrite = () => assert.equal(countRoot(), 2, 'The edit still requires the full pre-write verification')
  assert.equal((await store.sync()).storage.syncStatus, 'synced')
  assert.equal(remote.data().projects[0].name, 'Queued project')
  assert.equal(countRoot(), 3, 'The exact write receipt still requires a post-write inventory check')
})

const plannerAccount = {name:'demo@example.invalid',serverUrl:'https://example.invalid',username:'demo'}
const filesBase = '/remote.php/dav/files/demo/Workspace/Nextspace/'
function scheduledDav(remote) {
  const history = [], directories = new Set(['/remote.php/dav/files/demo/Workspace',filesBase.slice(0,-1)])
  let successes = 0
  for (const path of remote.files.keys()) {
    const segments = path.split('/')
    for (let index=1;index<segments.length;index++) directories.add(filesBase+segments.slice(0,index).join('/'))
  }
  const row = (href,etag) => `<d:response><d:href>${href}</d:href><d:propstat><d:prop><d:resourcetype>${etag?'' : '<d:collection/>'}</d:resourcetype>${etag?`<d:getetag>${etag}</d:getetag>`:''}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`
  const response = (status,body='',headers={}) => ({status,body,headers})
  const ocs = data => response(200,JSON.stringify({ocs:{meta:{statuscode:100},data}}))
  return {history, request(call) {
    history.push(call.method)
    const {pathname} = new URL(call.url)
    const path = pathname.replace(/\/$/,'')
    if (path.endsWith('/cloud/user')) return ocs({id:plannerAccount.username})
    if (path.endsWith('/cloud/capabilities')) return ocs({capabilities:{}})
    if (path.endsWith('/Workspace/planner.json')){
      if(!remote.legacy)return response(404)
      if(call.method==='PROPFIND')return response(207,'<d:multistatus xmlns:d="DAV:">'+row(path,'"legacy"')+'</d:multistatus>')
      return response(200,JSON.stringify(remote.legacy),{etag:'"legacy"'})
    }
    const relative = path.slice(filesBase.length)
    if (call.method === 'GET') {
      const file=remote.files.get(relative)
      return file ? response(200,JSON.stringify(file.document),{etag:file.etag}) : response(404)
    }
    if (call.method === 'MKCOL') {
      if (directories.has(path)) return response(405)
      directories.add(path); return response(201)
    }
    if (call.method === 'PROPFIND') {
      const own = remote.files.get(relative)
      if (!own && !directories.has(path)) return response(404)
      const children = call.headers.Depth==='1' ? [
        ...[...directories].filter(entry=>entry.startsWith(path+'/')&&!entry.slice(path.length+1).includes('/')).map(entry=>row(entry)),
        ...[...remote.files].map(([entry,file])=>[filesBase+entry,file]).filter(([entry])=>entry.startsWith(path+'/')&&!entry.slice(path.length+1).includes('/')).map(([entry,file])=>row(entry,file.etag)),
      ] : []
      return response(207,`<d:multistatus xmlns:d="DAV:">${row(path,own?.etag)}${children.join('')}</d:multistatus>`)
    }
    assert.equal(call.method,'PUT')
    const old=remote.files.get(relative)
    if (!(old ? call.headers['If-Match']===old.etag : call.headers['If-None-Match']==='*')) return response(412)
    const etag=`"scheduled-${++successes}"`
    remote.files.set(relative,{document:JSON.parse(call.body),etag})
    return response(old?204:201,'',{etag})
  }}
}

function documentDisk() {
  const slots=new Map()
  const call=async (kind,{generation,entries})=>{
    if(kind==='readPlannerDocuments'){
      return {entries:entries.flatMap(({path,etag})=>{
        const saved=slots.get(generation+'/'+path)
        return saved?.etag===etag?[clone(saved)]:[]
      })}
    }
    assert.equal(kind,'savePlannerDocuments')
    for(const row of entries)slots.set(generation+'/'+row.path,clone(row))
    return {saved:true}
  }
  return {slots,call,port:plannerDocumentCache(call)}
}

async function scheduledPass(storage,serve,{storeReceipt=true,interruptAfterPut=false,documentDisk,checklistReconciliation=false}={}) {
  let publishedReceipt = false, result
  const next = createHeadlessPlannerExchange({account:plannerAccount,files:Object.fromEntries(storage.files),plannerDocuments:Boolean(documentDisk),checklistReconciliation,now:Date.parse('2026-11-27T10:00:00Z'),seed:'44444444-4444-4444-8444-444444444444'})
  for (let step=await next(null); ; step=await next(result)) {
    if (step.done) return step.done
    const {call}=step
    result={id:call.id}
    if(call.kind==='readPlannerDocuments'||call.kind==='savePlannerDocuments'){
      result.value=await documentDisk.call(call.kind,call)
      continue
    }
    if (call.kind==='store') {
      const envelope=JSON.parse(call.text)
      const receipt=Boolean(envelope.value.publication)
      if (receipt&&!storeReceipt) {
        result.value={saved:false}
        continue
      }
      storage.files.set(call.path,call.text)
      publishedReceipt=receipt
      result.value={saved:true}
      continue
    }
    assert.equal(call.kind,'request')
    if (['PUT','MKCOL'].includes(call.method)) assert.equal(publishedReceipt,true,'Each write follows a durable receipt')
    result.value=serve.request(call)
    if (interruptAfterPut && call.method==='PUT'&&result.value.status>=200&&result.value.status<300) {
      delete result.value
      result.error={code:'NETWORK'}
      interruptAfterPut=false
    }
  }
}

for (const scenario of [false,true,'offline','legacy','removePartialLink','folderRace','lostPublication','large','largeOffline','coldLarge']) test('three locally accepted checklist tasks survive closure, lost response '+scenario,async t=>{
  const large=['large','largeOffline','coldLarge'].includes(scenario)
  const legacy=scenario==='legacy'||scenario==='removePartialLink'
  const cold=scenario==='coldLarge'
  const loseResponse=scenario==='largeOffline'?'offline':scenario
  const initial=workspace()
  if(large)for(let index=0;index<1550;index++)initial.properties['unrelated-'+index]={estimate:15}
  const envelopes=documentDisk()
  const remote=await seed(cloud(),initial), saved=await mobile(remote,disk(),metadataKey(plannerAccount),{documentCache:envelopes.port})
  const unrelatedPaths=new Set([...remote.files].filter(([,file])=>['core','organization','settings','relation','property'].includes(file.document.kind)).map(([path])=>filesBase+path))
  const baseline=await saved.store.sync()
  assert.ok(envelopes.slots.size>=5)
  if(cold)envelopes.slots.clear() // An upgraded installation has no verified envelope cache.
  const card={id:'card',kind:'card',source:'deck',title:'Fictional card',collectionId:'board',body:'- [ ] First\n- [x] Second\n- [ ] Third',
    identity:{source:'deck',key:'0123456789abcdef:deck:card:3'},remote:{boardId:1,stackId:2,nativeId:3}}
  const collection={id:'list',source:'tasks',title:'Test list',remote:{href:plannerAccount.serverUrl+'/remote.php/dav/calendars/demo/work/'}}
  const data={...baseline,records:[card],collections:[collection],statuses:[],connection:{...plannerAccount,connected:true}}
  const candidates=await checklistTaskCandidates({card,workspace:data.workspace,records:data.records})
  const entries=await Promise.all(candidates.map(candidate=>prepareCardTask({card,workspace:data.workspace,collectionId:'list',candidate,tags:['Design']})))
  assert.ok(entries.every(entry=>entry.subtask===true))
  if(legacy)for(const entry of entries)delete entry.subtask // Shape saved by 0.6.46.
  const rows=new Map(), selected={active:plannerAccount,epoch:1,visible:true}
  let refuse=true
  const queue=()=>createDurableController({context:()=>selected,current:()=>true,changed:()=>{},now:Date.now,
    adopt:async()=>true,timers:{setTimeout(){},clearTimeout(){}},call:async args=>{
      if(args.operation==='list')return {supported:true,entries:[...rows.values()].map(clone)}
      if(args.operation==='acknowledge')return {changed:rows.delete(args.id)}
      assert.equal(args.operation,'enqueueChecklist')
      if(refuse)throw Error('Fixture transaction failed')
      const saved=args.entries.map(entry=>({status:'pending',entry,attempts:0,mayHaveSent:false}))
      saved.forEach(row=>rows.set(row.entry.id,row))
      return {entries:saved}
    }})
  const foreground=queue()
  await foreground.refresh()
  const submit=()=>foreground.enqueueChecklist({cardId:'card',entries,expectedAccount:plannerAccount},selected,()=>data,remote.manifest().generation)
  await assert.rejects(submit,/transaction failed/)
  assert.equal(rows.size,0)
  refuse=false
  await submit()
  assert.equal(rows.size,3)
  assert.ok([...rows.values()].every(row=>row.entry.checklist.entry.subtask===(legacy?undefined:true)))
  assert.equal(foreground.project(data,true).pendingNativeEdits.filter(row=>row.checklistCardId===card.id).length,3)
  foreground.reset()

  const served=scheduledDav(remote), docs=new Map(),stages=new Map(),writes=[],native=[],planner=[],unrelatedBodies=[]
  let lost=loseResponse===true||loseResponse==='offline',deny=false,failedProbe=false,refusedReceipt=false
  const run=async (row,siblings=[],budget)=>{
    const {entry}=row
    const input={account:plannerAccount,entry:clone(entry),authorizationMethod:'direct',now:Date.now(),
      mayHaveSent:row.mayHaveSent,checklistStage:clone(stages.get(entry.id)),checklistRows:siblings.map(claim=>({...clone(claim),stage:clone(stages.get(claim.entry.id))}))}
    const run=budget?createHeadlessExchange(input,runHeadlessNativeEdit,budget,'TIMEOUT'):createHeadlessNativeEditExchange(input)
    let reply=null,networkElapsed=0
    for(;;){
      const {call,done}=await run(reply)
      if(done)return done
      reply={id:call.id}
      if(large&&!cold&&(call.kind==='planner-request'||call.kind==='request')){
        networkElapsed+=1000 // Serialized native bridge with one second per request.
        assert.ok(networkElapsed<90000,'visible checklist upload fits the 90 s job budget in this slow-network fixture')
      }
      if(call.kind==='readPlannerDocuments'||call.kind==='savePlannerDocuments'){
        reply.value=await envelopes.call(call.kind,call)
      }else if(call.kind==='planner-request'){
        planner.push(call.method)
        if(call.method==='PUT')writes.push(new URL(call.url).pathname.slice(filesBase.length).split('/').slice(1).join('/'))
        if(['removePartialLink','folderRace'].includes(loseResponse)&&!refusedReceipt&&call.method==='PUT'&&call.url.includes('/properties/')&&call.body.includes('taskIdentityKey')){
          refusedReceipt=true
          reply.value={status:412,body:'',headers:{}}
        }else if(loseResponse==='lostPublication'&&!refusedReceipt&&call.method==='PUT'&&call.url.includes('/properties/')&&call.body.includes('taskIdentityKey')){
          assert.ok(served.request(call).status<300) // Committed before the connection dropped.
          refusedReceipt=true
          reply.error={code:'NETWORK'}
        }else reply.value=served.request(call)
        const path=new URL(call.url).pathname
        if(call.method==='GET'&&reply.value.status===200&&unrelatedPaths.has(path))unrelatedBodies.push(path.split('/').at(-1))
      }else if(call.kind==='checklist-stage'){
        stages.set(call.editId,clone(call.stage));reply.value={saved:true}
      }else if(call.kind==='finish-checklist-row'){
        const claim=rows.get(call.editId)
        claim.status=call.result.status;claim.outcome=call.result;reply.value={saved:true}
      }else if(call.kind==='intent-to-send'){
        rows.get(call.editId).mayHaveSent=true;reply.value={sent:true}
      }else{
        assert.equal(call.kind,'request')
        native.push(call.method)
        const {url,method}=call
        if(url.includes('/boards/'))reply.value={status:deny?403:200,body:'{"id":3,"stackId":2}'}
        else if(loseResponse==='offline'&&!lost&&row.mayHaveSent&&!failedProbe && call.editId===entry.id && method==='PROPFIND'){failedProbe=true;reply.error={code:'NETWORK'}}
        else if(method==='PROPFIND')reply.value={status:207,body:'<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:href>'+collection.remote.href+'</d:href><d:propstat><d:prop><d:resourcetype><d:collection/><c:calendar/></d:resourcetype><d:current-user-privilege-set><d:privilege><d:write/></d:privilege></d:current-user-privilege-set><c:supported-calendar-component-set><c:comp name="VTODO"/></c:supported-calendar-component-set></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>'}
        else if(method==='GET')reply.value={status:docs.has(url)?200:404,body:docs.get(url)??'',headers:{etag:'"task"'}}
        else{
          assert.equal(method,'PUT')
          assert.equal(call.headers['If-None-Match'],'*')
          assert.equal(stages.get(call.editId).phase,'reserved')
          assert.equal(docs.has(url),false,'one successful native create per request')
          docs.set(url,call.body)
          if(lost){lost=false;reply.error={code:'NETWORK'}}
          else reply.value={status:201,body:'',headers:{etag:'"task"'}}
        }
      }
    }
  }
  const [leader,...siblings]=rows.values()
  const tally=verbs=>Object.fromEntries([...new Set(verbs)].map(m=>[m,verbs.filter(v=>v===m).length]))
  if(cold){
    for(const budget of [96,undefined]){
      const prior=envelopes.slots.size
      const interrupted=await run(leader,siblings,budget)
      assert.deepEqual(interrupted,{status:'waiting',code:'TIMEOUT'})
      assert.ok(envelopes.slots.size>prior,'a new worker recovered and retained additional validated documents')
      assert.equal(docs.size,0)
      assert.ok(siblings.every(row=>row.status==='waiting'||row.status==='pending'))
      t.diagnostic(JSON.stringify({effectBudget:budget??1536,retainedDocumentCount:envelopes.slots.size,plannerRequests:planner.length}))
    }
  }
  let result=await run(leader,siblings)
  const normalCount=planner.length,nativeCount=native.length
  if(cold){
    assert.ok(new Set(unrelatedBodies).size>=1550)
    assert.ok(unrelatedBodies.length<=new Set(unrelatedBodies).size+12,'at most one unfinished six-document page can be fetched again per interruption')
  }else assert.equal(unrelatedBodies.length,0,'the checklist transfer reuses all verified unrelated documents')
  const beforeBodies=unrelatedBodies.length
  t.diagnostic(JSON.stringify({firstPlanner:tally(planner),firstNative:tally(native),plannerWrites:writes.length,unrelatedBodies:beforeBodies}))
  if(loseResponse==='lostPublication'){
    assert.deepEqual(result,{status:'waiting',code:'NETWORK'})
    assert.equal(docs.size,3)
    const previousWrites=writes.length
    result=await run(leader,siblings)
    assert.equal(writes.length,previousWrites,'Read-only recovery adopts all confirmed card receipts')
  }
  if(['removePartialLink','folderRace'].includes(loseResponse)){
    assert.deepEqual(result,{status:'waiting',code:'PLANNER_WRITE_CHANGED'})
    assert.equal(docs.size,3)
    if(loseResponse==='removePartialLink'){
      const file=remote.manifest().generation+'/dependencies.json'
      remote.mutate(file,doc=>({...doc,value:{relations:doc.value.relations.filter(edge=>edge.id!=='card-task-'+leader.entry.id)}}))
      assert.deepEqual(await run(leader,siblings),{status:'review',code:'CONFLICT'})
      assert.equal(remote.data().relations.some(edge=>edge.id==='card-task-'+leader.entry.id),false)
      assert.equal(siblings.filter(row=>row.status==='confirmed').length,2)
      assert.equal(native.filter(method=>method==='PUT').length,3)
      return
    }
    result=await run(leader,siblings)
  }
  assert.equal(siblings.filter(row=>row.status==='confirmed').length,2)
  if(loseResponse==='offline'){
    assert.equal(result.status,'waiting')
    assert.equal(result.code,'NETWORK')
    // The retry starts a fresh exchange with only SQLite's recorded stages and claims.
    result=await run(leader)
    assert.equal(unrelatedBodies.length,0,'cold recovery also stays scoped')
    t.diagnostic(JSON.stringify({recoveryPlanner:tally(planner.slice(normalCount)),recoveryNative:tally(native.slice(nativeCount)),unrelatedBodies:unrelatedBodies.length-beforeBodies}))
  }
  assert.equal(result.status,'confirmed',JSON.stringify(result))
  leader.status='confirmed';leader.outcome=result
  assert.equal(docs.size,3)
  assert.ok(writes.every(path=>path==='identities.json'||path==='dependencies.json'||path.startsWith('properties/')),JSON.stringify(writes))
  if(legacy)assert.equal(writes.length,5)
  else {
    assert.ok(!writes.includes('dependencies.json'),'Subtask conversion does not write the dependency graph')
    assert.ok([...stages.values()].every(stage=>stage.phase==='created'),'A subtask needs only its native create and single-document receipt')
  }
  const recovered=await saved.store.sync(),links=recovered.workspace.relations.filter(edge=>edge.id.startsWith('card-task-'))
  assert.equal(recovered.storage.syncStatus,'synced')
  assert.equal(links.length,legacy?3:0)
  const parentProperty=Object.values(recovered.workspace.properties).find(prop=>prop.cardTasks)
  const receipts=parentProperty.cardTasks
  assert.equal(Object.values(receipts).filter(r=>r.taskIdentityKey).length,3)
  assert.equal(Object.keys(parentProperty.checklistSubtasks??{}).length,legacy?0:3)
  assert.equal(subtaskRelations(recovered.workspace).length,legacy?0:3,'Restored receipts keep the relationship requested by the originating client')
  const first=rows.values().next().value
  // Completed receipts also cover manual unlink and native deletion.
  const folder=new FolderWorkspaceClient(remote),read=await folder.readWorkspace()
  const child=read.workspace.identities.find(entry=>entry.key===receipts[first.entry.checklist.entry.key].taskIdentityKey)
  const parent=read.workspace.identities.find(entry=>entry.key===card.identity.key)
  if(legacy){
    const original=links.find(edge=>edge.id==='card-task-'+first.entry.id)
    assert.deepEqual([original.type,original.fromId,original.toId],['depends_on',parent.id,child.id])
    read.workspace.properties[child.id]={...read.workspace.properties[child.id],subtaskParentKey:parent.key}
    read.workspace.relations=read.workspace.relations.filter(edge=>edge.id!==original.id)
  }else{
    read.workspace.relations.push({id:'follow-up',type:'depends_on',fromId:child.id,toId:parent.id})
    read.workspace.properties[child.id]={...read.workspace.properties[child.id],subtaskParentKey:null}
  }
  await folder.writeWorkspace(read.workspace,read.etag)
  assert.equal((await run(first)).status,'confirmed')
  const replayed=remote.data(),replayedParents=subtaskRelations(replayed)
  assert.equal(replayed.relations.some(edge=>edge.id==='card-task-'+first.entry.id),false)
  if(legacy){
    assert.deepEqual(replayedParents.map(edge=>[edge.fromId,edge.toId]),[[child.id,parent.id]],'Unlinking a prerequisite preserves its explicitly assigned parent')
    assert.equal(replayed.relations.filter(edge=>edge.type==='depends_on').length,2)
  }else{
    assert.equal(replayedParents.length,2)
    assert.ok(replayedParents.every(edge=>edge.fromId!==child.id))
    assert.ok(replayed.relations.some(edge=>edge.type==='depends_on'&&edge.fromId===child.id&&edge.toId===parent.id),'Detaching a subtask preserves its independent follow-up dependency')
  }
  docs.delete(first.entry.href)
  assert.equal((await run(first)).status,'review')
  assert.equal(docs.has(first.entry.href),false)
  deny=true
  assert.deepEqual(await run(first),{status:'review',code:'PERMISSION'})
  const reopened=queue()
  await reopened.refresh()
  assert.equal(rows.size,0)
})

test('scheduled ordinary planner imports an older client and reuses the foreground document cache for a waiting checklist',async()=>{
  const initial=workspace()
  const remote=await seed(cloud(clone(initial)),initial)
  const storage=disk(),envelopes=documentDisk(),serve=scheduledDav(remote)
  const {store}=await mobile(remote,storage,metadataKey(plannerAccount),{documentCache:envelopes.port})
  assert.equal((await store.sync()).storage.syncStatus,'synced')
  const original=remote.manifest().generation+'/legacy-import.json'
  const oldVersion=remote.files.get(original).etag
  const unrelated=remote.manifest().generation+'/organization.json'
  const downloaded=[]
  const adapter={request(call){if(call.method==='GET')downloaded.push(new URL(call.url).pathname);return serve.request(call)}}
  remote.legacy.properties.item.estimate=120
  assert.deepEqual(await scheduledPass(storage,adapter,{documentDisk:envelopes}),{status:'idle'})
  assert.deepEqual(await scheduledPass(storage,adapter,{documentDisk:envelopes,checklistReconciliation:true}),{status:'synced'})
  assert.equal(remote.data().properties.item.estimate,120)
  assert.notEqual(remote.files.get(original).etag,oldVersion)
  assert.equal(downloaded.includes(filesBase+unrelated),false)
})

test('scheduled planner confirms a publication and warm Android adopts the exact slot without more server writes',async()=>{
  const remote=await seed(cloud()), storage=disk(), key=metadataKey(plannerAccount)
  storage.io.stat=async path=>({size:await storage.io.size(path),revision:storage.files.get(path)||null})
  const {store}=await mobile(remote,storage,key)
  await store.sync()
  const serve=scheduledDav(remote)
  assert.deepEqual(await scheduledPass(storage,serve),{status:'idle'})
  assert.deepEqual(serve.history,[])
  const saved=await edit(store,value=>{value.projects[0].name='Weekend launch'})
  assert.equal(saved.storage.syncStatus,'pending')
  assert.deepEqual(await scheduledPass(storage,serve),{status:'synced'})
  assert.equal(remote.data().projects[0].name,'Weekend launch')
  assert.equal(await store.adoptSaved(),true)
  assert.equal(store.getState().revision,saved.revision)
  assert.equal(store.getState().storage.syncStatus,'synced')
  assert.equal(await store.adoptSaved(),false)
  assert.deepEqual(await scheduledPass(storage,serve),{status:'idle'})
  assert.equal(serve.history.filter(method=>method==='PUT').length,1)
})

test('scheduled planner performs no writes if recovery receipt cannot be stored and reuses lost acknowledgement',async()=>{
  const remote=await seed(cloud()), key=metadataKey(plannerAccount)
  const {store,storage}=await mobile(remote,disk(),key)
  await store.sync()
  await edit(store,value=>{value.projects[0].name='Updated draft'})
  const serve=scheduledDav(remote)
  assert.equal((await scheduledPass(storage,serve,{storeReceipt:false})).status,'error')
  assert.equal(serve.history.includes('PUT'),false)
  assert.equal(serve.history.includes('MKCOL'),false)
  assert.deepEqual(await scheduledPass(storage,serve,{interruptAfterPut:true}),{status:'error',code:'NETWORK'})
  assert.equal(remote.data().projects[0].name,'Updated draft')
  assert.deepEqual(await scheduledPass(storage,serve),{status:'synced'})
  assert.equal(serve.history.filter(method=>method==='PUT').length,1)
})

test('scheduled planner keeps a genuine overlap for review and ignores another account cache',async()=>{
  const remote=await seed(cloud()), storage=disk(), key=metadataKey(plannerAccount)
  const {store}=await mobile(remote,storage,key)
  await store.sync()
  await edit(store,value=>{value.projects[0].name='My draft'})
  const generation=remote.manifest().generation
  remote.mutate(generation+'/organization.json',document=>{document.value.projects[0].name='Peer edit';return document})
  const serve=scheduledDav(remote)
  assert.equal((await scheduledPass(storage,serve)).status,'conflict')
  assert.equal(serve.history.includes('PUT'),false)
  assert.equal((await mobile(remote,storage,key)).store.getState().plannerConflict.paths.length,1)
  storage.files.set('cache/'+'a'.repeat(64)+'.0.json','{}')
  assert.deepEqual(await scheduledPass(storage,serve),{status:'error',code:'SECURITY'})
})
test('fresh Android reads populated organization before edits and performs no initialization writes', async () => {
  const remote = await seed(cloud()), {store} = await mobile(remote), count = remote.writes.length
  assert.equal(store.getState().metadata.ready, false)
  await assert.rejects(edit(store, value => { value.spaces = [] }), {code: 'METADATA_NOT_READY'})
  await store.sync()
  assert.equal(store.getState().metadata.ready, true)
  assert.deepEqual(org(store.getState().workspace), org(workspace()))
  assert.equal(remote.writes.length, count)
})

test('planner diagnostics preserve failure category and stage without exposing bridge details', async () => {
  const remote = await seed(cloud()), {store, storage} = await mobile(remote)
  await store.sync()
  const lastSuccess = store.getState().storage.lastSyncedAt
  for (const code of ['NETWORK', 'AUTH', 'PERMISSION', 'LIMIT', 'ETAG_UNAVAILABLE', 'UNKNOWN_PRIVATE']) {
    remote.beforeRead = () => { throw Object.assign(new Error('Private bridge payload and token'), {code}) }
    const failed = await store.sync()
    assert.equal(failed.storage.errorCode, code === 'UNKNOWN_PRIVATE' ? undefined : code)
    assert.equal(failed.storage.errorStage, 'planner-read')
    assert.equal(failed.storage.lastSyncedAt, lastSuccess)
    assert.doesNotMatch(failed.storage.message, /Private bridge|token/)
    const restarted = (await mobile(remote, storage)).store
    assert.equal(restarted.getState().storage.errorCode, failed.storage.errorCode)
  }
  remote.beforeRead = null
  const success = await store.sync()
  assert.equal(success.storage.errorCode, undefined); assert.equal(success.storage.errorStage, undefined)
  await edit(store, value => { value.name = 'Pending write' })
  remote.beforeWrite = () => { throw Object.assign(new Error('Private'), {code: 'PERMISSION'}) }
  const denied = await store.sync()
  assert.equal(denied.storage.errorCode, 'PERMISSION'); assert.equal(denied.storage.errorStage, 'planner-write')
  assert.equal(denied.workspace.name, 'Pending write')
})

test('background cancellation does not persist a false planner failure', async () => {
  const remote = await seed(cloud()), {store} = await mobile(remote)
  await store.sync()
  const before = store.getState()
  remote.beforeRead = () => { throw Object.assign(new Error('Host stopped'), {code: 'CANCELLED'}) }
  await assert.rejects(store.sync(), {code: 'CANCELLED'})
  assert.deepEqual(store.getState(), before)
})

test('metadata timestamps and canonical identities use injected effects with no UI dependency', async () => {
  const remote=await seed(cloud()), storage=disk(), timestamp=Date.parse('2026-11-11T10:00:00.123Z'), fixedId='44444444-4444-4444-8444-444444444444'
  const store=createMetadataStore({cache:storage.cache(),key:KEY,client:remote,now:()=>timestamp,makeId:()=>fixedId})
  await store.load();await store.sync()
  await store.reconcileRecords([{id:'new-source-row',source:'tasks',kind:'task',title:'New',identity:{source:'tasks',key:'canonical-new'}}])
  assert.equal(store.getState().workspace.identities.at(-1).id,fixedId)
  const current=store.getState();current.workspace.name='Clock-controlled save'
  await store.saveWorkspace(current.workspace,current.revision)
  assert.equal(store.getState().workspace.updatedAt,'2026-11-11T10:00:00.123Z')
  assert.equal(store.getState().storage.lastSyncedAt,'2026-11-11T10:00:00.123Z')
})

test('empty account and populated legacy reads establish baselines without writes', async () => {
  for (const legacy of [null, workspace()]) {
    const remote = cloud(legacy), {store, storage} = await mobile(remote)
    await store.sync()
    assert.equal(store.getState().metadata.ready, true)
    assert.equal(remote.writes.length, 0)
    const restart = await mobile(remote, storage)
    assert.equal(restart.store.getState().metadata.ready, true)
    await edit(restart.store, value => { value.name = 'Accepted edit' })
    await restart.store.sync()
    assert.equal(remote.data().name, 'Accepted edit')
    if (legacy) assert.deepEqual(org(remote.data()), org(legacy))
  }
})

test('independent offline organization edits merge across devices', async () => {
  const remote = await seed(cloud()), first = (await mobile(remote)).store, second = (await mobile(remote, disk(), OTHER_KEY)).store
  await first.sync(); await second.sync()
  await edit(first, value => { value.spaces[0].name = 'Life revised' })
  await edit(second, value => { value.categories[1].color = '#abcdef' })
  await first.sync(); await second.sync(); await first.sync()
  assert.equal(first.getState().workspace.spaces[0].name, 'Life revised')
  assert.equal(first.getState().workspace.categories[1].color, '#abcdef')
  assert.equal(sharedFolderHash(first.getState().workspace), sharedFolderHash(second.getState().workspace))
})

test('same-field conflicts preserve baseline, local and remote copies through restart and explicit review', async () => {
  const remote = await seed(cloud()), first = (await mobile(remote)).store, other = await mobile(remote, disk(), OTHER_KEY)
  await first.sync(); await other.store.sync()
  await edit(first, value => { value.spaces[0].name = 'Cloud name' })
  await edit(other.store, value => { value.spaces[0].name = 'Phone name'; value.properties.phone = {keep: true} })
  await first.sync(); const count = remote.writes.length; await other.store.sync()
  const conflict = other.store.getState().metadata.conflict
  assert.equal(conflict.base.spaces[0].name, 'Daily life'); assert.equal(conflict.local.spaces[0].name, 'Phone name'); assert.equal(conflict.remote.spaces[0].name, 'Cloud name')
  assert.equal(remote.writes.length, count)
  const restarted = (await mobile(remote, other.storage, OTHER_KEY)).store
  assert.deepEqual(restarted.getState().metadata.conflict, conflict)
  const diskSnapshots = [...other.storage.files.values()].map(text => JSON.parse(text).value).filter(value => value.conflict)
  assert.ok(diskSnapshots.length)
  for (const saved of diskSnapshots) {
    assert.equal(Object.hasOwn(saved.conflict, 'base'), false)
    assert.equal(Object.hasOwn(saved.conflict, 'local'), false)
  }
  await assert.rejects(restarted.resolveConflict('local', restarted.getState().revision - 1), {code: 'REVISION_CONFLICT'})
  await restarted.resolveConflict('remote', restarted.getState().revision)
  await restarted.sync()
  assert.equal(remote.data().spaces[0].name, 'Cloud name')
  assert.deepEqual(remote.data().properties.phone, {keep: true}, 'Independent local metadata survives the organization choice')
})

test('concurrent source assignments become a visible conflict instead of invalid merged ownership', async () => {
  const remote = await seed(cloud()), a = (await mobile(remote)).store, b = (await mobile(remote, disk(), OTHER_KEY)).store
  await a.sync(); await b.sync()
  await edit(a, value => { value.categories[0].collectionIds.push('calendar') })
  await edit(b, value => { value.categories.push({id: 'new-group', spaceId: 'life', name: 'New group', color: '#112233', collectionIds: ['calendar']}) })
  await a.sync(); const count = remote.writes.length; await b.sync()
  assert.equal(b.getState().storage.syncStatus, 'conflict'); assert.equal(remote.writes.length, count)
  await b.resolveConflict('local', b.getState().revision); await b.sync()
  assert.equal(remote.data().categories.find(group => group.id === 'new-group').collectionIds[0], 'calendar')
  assert.deepEqual(remote.data().categories.find(group => group.id === 'personal').collectionIds, ['deck'])
})

test('delete versus edit is preserved for explicit conflict review', async () => {
  const remote = await seed(cloud()), a = (await mobile(remote)).store, b = (await mobile(remote, disk(), OTHER_KEY)).store
  await a.sync(); await b.sync()
  await edit(a, value => { value.categories = value.categories.filter(group => group.id !== 'personal'); delete value.projects[0].categoryId })
  await edit(b, value => { value.categories[0].name = 'Renamed on phone' })
  await a.sync(); await b.sync()
  assert.equal(b.getState().storage.syncStatus, 'conflict')
  assert.equal(b.getState().metadata.conflict.local.categories[0].name, 'Renamed on phone')
  assert.equal(b.getState().metadata.conflict.remote.categories.some(group => group.id === 'personal'), false)
})

test('edits made while a sync is in flight stay durable and pending', async () => {
  const remote = await seed(cloud()), {store, storage} = await mobile(remote); await store.sync()
  await edit(store, value => { value.spaces[0].name = 'First save' })
  const gate = deferred(), entered = deferred()
  remote.beforeWrite = async path => { if (path.endsWith('/organization.json')) { entered.resolve(); await gate.promise } }
  const sync = store.sync(); await entered.promise
  await edit(store, value => { value.categories[0].name = 'Saved during sync' })
  gate.resolve(); await sync; remote.beforeWrite = null
  assert.equal(store.getState().storage.syncStatus, 'pending')
  assert.equal(store.getState().workspace.categories[0].name, 'Saved during sync')
  assert.equal(remote.data().categories[0].name, 'Personal')
  const restarted = (await mobile(remote, storage)).store; await restarted.sync()
  assert.equal(remote.data().categories[0].name, 'Saved during sync')
})

test('conditional write races retry the new remote version and retain independent edits', async () => {
  const remote = await seed(cloud()), {store} = await mobile(remote); await store.sync()
  await edit(store, value => { value.spaces[0].name = 'Phone' })
  let changed = false
  remote.beforeWrite = path => { if (!changed && path.endsWith('/organization.json')) { changed = true; remote.mutate(path, document => { document.value.categories[1].name = 'Other PC'; return document }) } }
  await store.sync()
  assert.equal(store.getState().storage.syncStatus, 'synced')
  assert.equal(remote.data().spaces[0].name, 'Phone'); assert.equal(remote.data().categories[1].name, 'Other PC')
})

test('lost upload acknowledgement recovers the exact cloud snapshot after restart', async () => {
  const remote = await seed(cloud()), {store, storage} = await mobile(remote)
  await store.sync()
  await edit(store, value => { value.spaces[0].name = 'First local edit' })
  const path = `${remote.manifest().generation}/organization.json`
  remote.mutate(path, document => { document.value.categories[1].name = 'Independent cloud edit'; return document })
  const originalWrites = remote.writes.length
  remote.beforeRead = path => {
    if (path === 'manifest.json' && remote.writes.length > originalWrites) throw Object.assign(Error('Readback disconnected'), {code: 'NETWORK'})
  }
  await store.sync()
  assert.equal(store.getState().storage.errorCode, 'NETWORK')
  assert.equal(remote.data().spaces[0].name, 'First local edit')
  await edit(store, value => { value.spaces[0].name = 'Latest local edit' })
  const restart = (await mobile(remote, storage)).store
  remote.beforeRead = null
  const result = await restart.sync()
  assert.equal(result.storage.syncStatus, 'synced')
  assert.equal(result.plannerConflict, undefined)
  assert.equal(remote.data().spaces[0].name, 'Latest local edit')
  assert.equal(remote.data().categories[1].name, 'Independent cloud edit')
  assert.equal((await storage.cache().load(KEY)).publication, undefined)
})

test('a different cloud version after lost acknowledgement still needs review', async () => {
  const remote = await seed(cloud()), {store, storage} = await mobile(remote)
  await store.sync()
  await edit(store, value => { value.spaces[0].name = 'First local edit' })
  const originalWrites = remote.writes.length
  remote.beforeRead = path => {
    if (path === 'manifest.json' && remote.writes.length > originalWrites) throw Object.assign(Error('Readback disconnected'), {code: 'NETWORK'})
  }
  await store.sync()
  await edit(store, value => { value.spaces[0].name = 'Latest local edit' })
  const path = `${remote.manifest().generation}/organization.json`
  remote.mutate(path, document => { document.value.spaces[0].name = 'New cloud edit'; return document })
  remote.beforeRead = null
  const restart = (await mobile(remote, storage)).store
  const result = await restart.sync()
  assert.equal(result.storage.errorCode, 'PLANNER_OVERLAP')
  assert.deepEqual(result.plannerConflict, {revision: result.revision, paths: ['spaces[life].name']})
  assert.equal(remote.writes.length, originalWrites + 1)
})

for (const doubleFailure of [false, true]) test(`a partial upload preserves exactly acknowledged documents through ${doubleFailure ? 'two interrupted attempts' : 'restart'}`, async () => {
  const remote = await seed(cloud()), {store, storage} = await mobile(remote)
  await store.sync()
  await edit(store, value => { value.spaces[0].name = 'First device rename'; value.appearance.mode = 'dark' })
  remote.beforeWrite = path => {if (path.endsWith('/settings.json')) throw Object.assign(Error('Settings upload disconnected'), {code: 'NETWORK'})}
  const interrupted = await store.sync()
  assert.equal(interrupted.storage.errorCode, 'NETWORK')
  assert.equal(remote.data().spaces[0].name, 'First device rename')
  assert.equal(remote.data().appearance.mode, 'system')
  if (doubleFailure) {
    const retry = (await mobile(remote, storage)).store
    assert.equal((await retry.sync()).storage.errorCode, 'NETWORK')
    await edit(retry, value => {value.spaces[0].name = 'Latest device rename'})
  } else await edit(store, value => {value.spaces[0].name = 'Latest device rename'})
  const restart = (await mobile(remote, storage)).store
  remote.beforeWrite = null
  const result = await restart.sync()
  assert.equal(result.storage.syncStatus, 'synced')
  assert.equal(result.plannerConflict, undefined)
  assert.equal(remote.data().spaces[0].name, 'Latest device rename')
  assert.equal(remote.data().appearance.mode, 'dark')
})

test('inconsistent reads and exhausted conditional writes are retryable without a review', async () => {
  const remote = await seed(cloud()), {store} = await mobile(remote)
  const list = remote.listPlannerFiles
  remote.listPlannerFiles = async directory => {
    const result = await list(directory)
    return {...result, files: result.files.map(file => file.path.endsWith('/core.json') ? {...file, etag: '"inventory-version"'} : file)}
  }
  const readFailure = await store.sync()
  assert.equal(readFailure.storage.syncStatus, 'error')
  assert.equal(readFailure.storage.errorCode, 'PLANNER_READ_CHANGED')
  assert.equal(readFailure.plannerConflict, undefined)
  remote.listPlannerFiles = list
  await store.sync()
  await edit(store, value => { value.spaces[0].name = 'Saved device edit' })
  let deniedAttempts = 0
  remote.beforeWrite = () => { deniedAttempts++; throw Object.assign(Error('Conditional version changed'), {code: 'CONFLICT', status: 412}) }
  const writeFailure = await store.sync()
  assert.equal(deniedAttempts, 3)
  assert.equal(writeFailure.storage.syncStatus, 'error')
  assert.equal(writeFailure.storage.errorCode, 'PLANNER_WRITE_CHANGED')
  assert.equal(writeFailure.plannerConflict, undefined)
  assert.equal(writeFailure.workspace.spaces[0].name, 'Saved device edit')
  remote.beforeWrite = null
  await store.sync()
  assert.equal(remote.data().spaces[0].name, 'Saved device edit')
})

test('an older persisted contention status without saved copies can retry after update', async () => {
  const remote = await seed(cloud()), {store, storage} = await mobile(remote)
  await store.sync()
  const cache = storage.cache(), previous = await cache.load(KEY)
  await cache.save(KEY, {...previous, status: 'conflict', errorStage: 'planner-read', errorCode: 'CONFLICT'})
  const reopened = (await mobile(remote, storage)).store
  const restored = reopened.getState()
  assert.equal(restored.storage.syncStatus, 'error')
  assert.equal(restored.storage.errorCode, 'PLANNER_READ_CHANGED')
  assert.equal(restored.plannerConflict, undefined)
  assert.equal((await reopened.sync()).storage.syncStatus, 'synced')
})

test('a new cloud copy invalidates a conflict review while identical retries retain its revision', async () => {
  const remote = await seed(cloud()), {store} = await mobile(remote)
  await store.sync()
  await edit(store, value => { value.spaces[0].name = 'Device name'; value.categories[1].color = '#ffffff' })
  const path = `${remote.manifest().generation}/organization.json`
  const rename = name => remote.mutate(path, document => { document.value.spaces[0].name = name; return document })
  rename('Cloud name')
  const first = await store.sync()
  assert.equal((await store.sync()).plannerConflict.revision, first.plannerConflict.revision)
  rename('Newest cloud name')
  const second = await store.sync()
  assert.notEqual(second.plannerConflict.revision, first.plannerConflict.revision)
  await assert.rejects(store.resolveConflict('remote', first.plannerConflict.revision), {code: 'REVISION_CONFLICT'})
  await store.resolveConflict('remote', second.plannerConflict.revision)
  const resolved = await store.sync()
  assert.equal(resolved.plannerConflict, undefined)
  assert.equal(remote.data().spaces[0].name, 'Newest cloud name')
  assert.equal(remote.data().categories[1].color, '#ffffff')
})

for (const cloudEdited of [false, true]) test(`unchanged cloud identities remain safe after a native move and copy even with ${cloudEdited ? 'independent cloud edits' : 'an unchanged cloud copy'}`, async () => {
  const initial = workspace(), taskId = '44444444-4444-4444-8444-444444444444'
  const oldKey = '0123456789abcdef:tasks:old-list/task.ics', newKey = '0123456789abcdef:tasks:new-list/task.ics'
  initial.identities = [{id: taskId, source: 'tasks', key: oldKey, aliases: ['task-uid']}]
  initial.properties[taskId] = {estimate: 20}
  const remote = await seed(cloud(), initial)
  const {store} = await mobile(remote)
  await store.sync()
  const task = (id, key) => ({id, source: 'tasks', kind: 'task', title: 'Fictional task', identity: {source: 'tasks', key, aliases: ['task-uid']}})
  await store.reconcileRecords([task('moved-source', newKey)])
  await edit(store, value => { value.properties[taskId].estimate = 25 })
  const copied = await store.reconcileRecords([task('moved-source', newKey), task('copy-source', oldKey)])
  const copyId = copied.records[1].id
  assert.notEqual(copyId, taskId)
  await edit(store, value => { value.properties[copyId] = {estimate: 45} })
  if (cloudEdited) remote.mutate(`${remote.manifest().generation}/organization.json`, document => {
    document.value.spaces[0].name = 'Independent cloud rename'
    return document
  })
  const result = await store.sync()
  assert.equal(result.storage.syncStatus, 'synced')
  const published = remote.data()
  assert.deepEqual(published.identities.map(({id, key}) => [id, key]), [[taskId, newKey], [copyId, oldKey]])
  assert.equal(published.properties[taskId].estimate, 25)
  assert.equal(published.properties[copyId].estimate, 45)
  assert.equal(published.spaces[0].name, cloudEdited ? 'Independent cloud rename' : initial.spaces[0].name)
})

for (const choice of ['local', 'remote']) test(`a combined dependency cycle keeps the coherent ${choice} graph and independent settings`, async () => {
  const remote = await seed(cloud()), a = (await mobile(remote)).store, b = (await mobile(remote, disk(), OTHER_KEY)).store
  const deviceLink = {id: 'device-edge', type: 'depends_on', fromId: 'draft', toId: 'review'}
  const cloudLink = {id: 'cloud-edge', type: 'depends_on', fromId: 'review', toId: 'draft'}
  await a.sync(); await b.sync()
  await edit(a, value => { value.relations.push(cloudLink); value.spaces[0].color = '#ffffff' })
  await edit(b, value => { value.relations.push(deviceLink); value.categories[1].name = 'Independent device edit' })
  await a.sync()
  const reviewed = await b.sync()
  assert.equal(reviewed.storage.errorCode, 'PLANNER_OVERLAP')
  assert.deepEqual(reviewed.plannerConflict, {revision: reviewed.revision, paths: ['relations.dependencies'], dependencyChoice: true})
  await b.resolveConflict(choice, reviewed.plannerConflict.revision)
  assert.equal((await b.sync()).storage.syncStatus, 'synced')
  const published = remote.data()
  assert.deepEqual(published.relations.filter(edge => edge.type === 'depends_on'), [choice === 'local' ? deviceLink : cloudLink])
  assert.equal(published.spaces[0].color, '#ffffff')
  assert.equal(published.categories[1].name, 'Independent device edit')
})

test('local filters stay per account and never publish organization or settings', async () => {
  const remote = await seed(cloud()), {store, storage} = await mobile(remote); await store.sync()
  const count = remote.writes.length, revision = store.getState().revision
  const deviceState = {scopeId: 'life', scopes: {all: {query: 'overview'}, life: {query: 'phone', showCompleted: true}, work: {listKind: 'deck'}}}
  await store.saveDeviceState(deviceState); await store.sync()
  assert.equal(store.getState().revision, revision); assert.equal(remote.writes.length, count)
  const saved = store.getState().deviceState
  assert.equal(saved.scopes.life.pages.overview.showCompleted, true); assert.equal(saved.scopes.work.pages.overview.listKind, 'deck')
  const restarted = await mobile(remote, storage); assert.deepEqual(restarted.store.getState().deviceState, saved)
  const other = await mobile(remote, storage, OTHER_KEY); assert.deepEqual(other.store.getState().deviceState, {})
})

test('versioned page filters remain independent after real slot restart and never enter cloud files',async()=>{
  const remote=await seed(cloud()),{store,storage}=await mobile(remote);await store.sync()
  const writes=remote.writes.length,revision=store.getState().revision
  await store.saveDeviceState({scopeId:'life',scopePreferencesVersion:2,scopes:{life:{view:'board',pages:{
    board:{query:'board-only',assignment:'all',showCompleted:true,statusIds:['column-one'],hiddenCollectionIds:['hidden-board']},
    calendar:{query:'calendar-only',assignment:'me',showCompleted:false,hiddenCollectionIds:['hidden-calendar']},
  },boardGroupTasks:true,calendarMode:'month'}}})
  const saved=store.getState().deviceState
  assert.equal(saved.scopePreferencesVersion,2);assert.equal(saved.scopes.life.pages.board.query,'board-only')
  assert.equal(saved.scopes.life.pages.calendar.query,'calendar-only');assert.equal(saved.scopes.life.pages.calendar.showCompleted,false)
  assert.deepEqual(saved.scopes.life.pages.board.hiddenCollectionIds,['hidden-board'])
  assert.deepEqual(saved.scopes.life.pages.calendar.hiddenCollectionIds,['hidden-calendar'])
  assert.equal(saved.scopes.life.boardGroupTasks,true);assert.equal(saved.scopes.life.calendarMode,'month')
  await store.sync();assert.equal(remote.writes.length,writes);assert.equal(store.getState().revision,revision)
  const restarted=await mobile(remote,storage);assert.deepEqual(restarted.store.getState().deviceState,saved)
  const other=await mobile(remote,storage,OTHER_KEY);assert.deepEqual(other.store.getState().deviceState,{})
  for(const document of remote.files.values())assert.ok(!JSON.stringify(document).includes('board-only'))
})

test('failed local persistence cannot acknowledge or publish an unsaved edit', async () => {
  const remote = await seed(cloud()), {store, storage} = await mobile(remote); await store.sync()
  const before = store.getState(), count = remote.writes.length
  storage.io.write = async () => { throw Error('Disk full') }
  await assert.rejects(edit(store, value => { value.spaces[0].name = 'Unsaved' }))
  assert.deepEqual(store.getState(), before); assert.equal(remote.writes.length, count)
})

test('missing manifest never reinitializes an existing planner', async () => {
  const remote = await seed(cloud()), {store} = await mobile(remote); await store.sync()
  await edit(store, value => { value.spaces[0].name = 'Keep local' })
  remote.files.delete('manifest.json'); const count = remote.writes.length
  await store.sync()
  assert.equal(store.getState().storage.syncStatus, 'conflict'); assert.equal(remote.writes.length, count)
  assert.equal(store.getState().workspace.spaces[0].name, 'Keep local')
})

test('inactive accounts cannot continue queued metadata writes', async () => {
  const remote = await seed(cloud()), gate = deferred(), entered = deferred()
  let active = true
  const {store} = await mobile(remote, disk(), KEY, {isActive: () => active}); await store.sync()
  await edit(store, value => { value.spaces[0].name = 'Do not publish' })
  remote.beforeRead = async path => { if (path === 'manifest.json') { entered.resolve(); await gate.promise } }
  const count = remote.writes.length, sync = store.sync(); await entered.promise
  active = false; gate.resolve(); await assert.rejects(sync, {code: 'CANCELLED'})
  assert.equal(remote.writes.length, count)
})

test('source identities reconcile to existing shared UUIDs and preserve unavailable references', async () => {
  const source = workspace(); source.identities = [{id: 'shared-id', source: 'tasks', key: 'server/task', aliases: ['old-id']}]
  const remote = await seed(cloud(), source), {store, storage} = await mobile(remote); await store.sync()
  const records = [{id: 'connector-id', source: 'tasks', kind: 'task', title: 'Native task', identity: {source: 'tasks', key: 'server/task'}}]
  const resolved = await store.reconcileRecords(records)
  assert.equal(resolved.records[0].id, 'shared-id')
  assert.equal(resolved.remap.get('connector-id'), 'shared-id')
  assert.equal(resolved.workspace.projects[0].recordIds[0], 'unavailable-record')
  const restarted = await mobile(remote, storage)
  assert.equal(restarted.store.getState().workspace.identities[0].id, 'shared-id')
  const snapshot = store.getState(); snapshot.workspace.identities = []
  await store.saveWorkspace(snapshot.workspace, snapshot.revision)
  assert.equal(store.getState().workspace.identities[0].id, 'shared-id')
})

test('large portable history projects without expanding planner metadata and promotes only referenced work', async () => {
  const remote = await seed(cloud()), {store, storage} = await mobile(remote)
  await store.sync()
  const before = store.getState(), writesBefore = remote.writes.length
  const records = Array.from({length: 9_750}, (_, index) => {
    const source = index < 7_750 ? 'calendar' : 'tasks'
    return {id: `source-${index}`, source, kind: source === 'calendar' ? 'event' : 'task', title: `Fictional item ${index}`,
      identity: {source, key: `0123456789abcdef:${source}:fixture-${index}`, locator: `https://cloud.example.test/calendars/fixture/${'x'.repeat(900)}/${index}.ics`}}
  })
  const projected = await store.reconcileRecords(records)
  assert.equal(projected.records.length, 9_750)
  assert.deepEqual(projected.workspace, before.workspace)
  assert.equal(projected.storage.syncStatus, 'synced')
  assert.equal(projected.revision, before.revision)
  const task = projected.records.at(-1)
  assert.match(task.id, /^native-[a-f0-9]{64}$/)
  const edited = clone(projected.workspace)
  edited.properties[task.id] = {estimate: 30}
  await store.saveWorkspace(edited, projected.revision, projected.records)
  assert.equal(store.getState().workspace.identities.length, before.workspace.identities.length + 1)
  assert.equal(store.getState().workspace.identities.at(-1).id, task.id)
  await store.sync()
  assert.equal(store.getState().storage.syncStatus, 'synced')
  assert.ok(remote.writes.length > writesBefore)
  const restart = (await mobile(remote, storage)).store
  const again = await restart.reconcileRecords(records)
  assert.equal(again.records.at(-1).id, task.id)
  assert.equal(again.workspace.identities.length, 1)
  assert.equal(again.storage.syncStatus, 'synced')
})

test('metadata cache rejection preserves valid projected rows and last valid workspace independently', async () => {
  const remote = await seed(cloud()), storage = disk()
  let rejectRegistry = false
  const real = storage.cache()
  const cache = {...real, save: async (key, value, options) => {
    if (rejectRegistry && value.workspace.identities.length) throw Object.assign(new Error('Fictional storage rejection'), {code:'LIMIT'})
    return real.save(key, value, options)
  }}
  const store = createMetadataStore({cache, key:KEY, client:remote, makeId:()=> '11111111-1111-4111-8111-111111111111'})
  await store.load(); await store.sync()
  const before = store.getState()
  rejectRegistry = true
  const records = [{id:'legacy-row', source:'tasks', kind:'task', title:'Legacy task', identity:{source:'tasks',key:'legacy-fixture'}}]
  const resolved = await store.reconcileRecords(records)
  assert.equal(resolved.records.length, 1)
  assert.equal(resolved.records[0].id, '11111111-1111-4111-8111-111111111111')
  assert.deepEqual(resolved.workspace, before.workspace)
  assert.equal(resolved.revision, before.revision)
  assert.equal(resolved.storage.syncStatus, 'error')
  assert.equal(resolved.storage.errorStage, 'local-cache')
  assert.equal(resolved.storage.errorCode, 'LIMIT')
  assert.equal((await mobile(remote, storage)).store.getState().storage.errorCode, 'LIMIT')
})

test('either conflict choice preserves remote canonical UUIDs in curated project items', async () => {
  for (const choice of ['local', 'remote']) {
    const remote = await seed(cloud()), a = (await mobile(remote)).store, b = (await mobile(remote, disk(), OTHER_KEY)).store
    await a.sync(); await b.sync()
    const records = [{id: 'connector-id', source: 'tasks', kind: 'task', title: 'Native task', identity: {source: 'tasks', key: 'same-native-task'}}]
    const first = await a.reconcileRecords(records), second = await b.reconcileRecords(records)
    const canonical = first.records[0].id
    assert.notEqual(canonical, second.records[0].id)
    await edit(a, value => { value.spaces[0].name = 'Windows'; value.projects[0].recordIds = [canonical] })
    await edit(b, value => { value.spaces[0].name = 'Android'; value.projects[0].recordIds = [second.records[0].id] })
    await a.sync(); await b.sync()
    assert.equal(b.getState().storage.syncStatus, 'conflict')
    await b.resolveConflict(choice, b.getState().revision); await b.sync()
    assert.equal(b.getState().workspace.identities.find(item => item.key === 'same-native-task').id, canonical)
    assert.deepEqual(b.getState().workspace.projects[0].recordIds, [canonical])
    assert.deepEqual(remote.data().projects[0].recordIds, [canonical])
  }
})

test('concurrent same-name groups need review while legacy duplicates remain readable', async () => {
  const remote = await seed(cloud()), a = (await mobile(remote)).store, b = (await mobile(remote, disk(), OTHER_KEY)).store
  await a.sync(); await b.sync()
  await edit(a, value => { value.categories.push({id: 'new-a', spaceId: 'life', name: 'Learning', color: '#112233', collectionIds: []}) })
  await edit(b, value => { value.categories.push({id: 'new-b', spaceId: 'life', name: ' learning ', color: '#223344', collectionIds: []}) })
  await a.sync(); await b.sync()
  assert.equal(b.getState().storage.syncStatus, 'conflict')
  assert.ok(b.getState().metadata.conflict.paths.includes('categories.names'))
  const old = workspace(); old.categories.push({...old.categories[0], id: 'legacy-duplicate', collectionIds: []})
  const legacy = (await mobile(await seed(cloud(), old))).store
  await legacy.sync(); await legacy.sync()
  assert.equal(legacy.getState().storage.syncStatus, 'synced')
  assert.equal(legacy.getState().workspace.categories.length, 3)
})

test('source deselection versus a new project assignment cannot silently reintroduce the source', async () => {
  const remote = await seed(cloud()), a = (await mobile(remote)).store, b = (await mobile(remote, disk(), OTHER_KEY)).store
  await a.sync(); await b.sync()
  await edit(a, value => { value.spaces[0].collectionIds = ['deck']; delete value.spaces[0].defaultCalendarId })
  await edit(b, value => { value.projects[0].collectionIds.push('calendar') })
  await a.sync(); await b.sync()
  assert.equal(b.getState().storage.syncStatus, 'conflict')
  assert.ok(b.getState().metadata.conflict.paths.includes('spaces[life].collectionIds'))
})

test('failed remote read retains the offline organization and durable pending changes', async () => {
  const remote = await seed(cloud()), {store, storage} = await mobile(remote); await store.sync()
  await edit(store, value => { value.spaces[0].name = 'Offline edit' })
  remote.beforeRead = () => { throw new Error('Offline') }
  await store.sync()
  assert.equal(store.getState().storage.syncStatus, 'error')
  const restarted = (await mobile(remote, storage)).store
  assert.equal(restarted.getState().metadata.ready, true)
  assert.equal(restarted.getState().workspace.spaces[0].name, 'Offline edit')
  remote.beforeRead = null; await restarted.sync()
  assert.equal(remote.data().spaces[0].name, 'Offline edit')
})

test('in-flight overlapping edits retain the actual merge baseline through restart', async () => {
  const remote = await seed(cloud()), {store, storage} = await mobile(remote); await store.sync()
  await edit(store, value => { value.properties.phone = {keep: true} })
  const gate = deferred(), entered = deferred()
  const path = `${remote.manifest().generation}/organization.json`
  remote.mutate(path, document => { document.value.spaces[0].name = 'Incoming'; return document })
  remote.beforeRead = async path => { if (path === 'manifest.json') { entered.resolve(); await gate.promise } }
  const sync = store.sync(); await entered.promise
  await edit(store, value => { value.spaces[0].name = 'During sync' })
  gate.resolve(); await sync; remote.beforeRead = null
  assert.equal(store.getState().storage.syncStatus, 'conflict')
  const before = store.getState().metadata.conflict
  assert.deepEqual(before.base.properties.phone, {keep: true})
  const restarted = (await mobile(remote, storage)).store
  assert.deepEqual(restarted.getState().metadata.conflict, before)
  await restarted.resolveConflict('local', restarted.getState().revision); await restarted.sync()
  assert.equal(remote.data().spaces[0].name, 'During sync')
  assert.deepEqual(remote.data().properties.phone, {keep: true})
})


test('cancelled planner pass cannot continue native writes or adopt a late cloud read; retry is independent', async () => {
  const remote = await seed(cloud()), {store} = await mobile(remote)
  await store.sync(); await edit(store, value => {value.spaces[0].name = 'Pending before timeout'})
  const before = store.getState(), blocked = deferred(), entered = deferred()
  let current = true, stop
  const stopped = new Promise((_, reject) => {stop = reject})
  remote.beforeRead = async path => {if (path === 'manifest.json') {entered.resolve(); await blocked.promise}}
  const syncing = store.sync({isCurrent: () => current, stopped})
  await entered.promise
  const writeCount = remote.writes.length
  current = false; store.cancelSync(); stop(Object.assign(new Error('Elapsed deadline'), {code: 'TIMEOUT'}))
  await assert.rejects(syncing, {code: 'TIMEOUT'})
  assert.deepEqual(store.getState(), before)
  blocked.resolve(); await new Promise(resolve => setImmediate(resolve))
  assert.equal(remote.writes.length, writeCount)
  assert.deepEqual(store.getState(), before)
  remote.beforeRead = null
  await store.sync(); assert.equal(remote.data().spaces[0].name, 'Pending before timeout')
})

test('timed-out local sync commit never adopts late state or replaces a newer local edit', async () => {
  const remote = await seed(cloud()), storage = disk(), {store} = await mobile(remote, storage)
  await store.sync()
  const previous = store.getState(), entered = deferred(), blocked = deferred()
  const write = storage.io.write; let first = true, stop, current = true
  storage.io.write = async (...args) => {if (first) {first = false; entered.resolve(); await blocked.promise} return write(...args)}
  const stopped = new Promise((_, reject) => {stop = reject})
  const syncing = store.sync({isCurrent: () => current, stopped})
  await entered.promise
  current = false; store.cancelSync(); stop(Object.assign(new Error('Local persistence timeout'), {code: 'TIMEOUT'}))
  await assert.rejects(syncing, {code: 'TIMEOUT'})
  assert.deepEqual(store.getState(), previous)
  const editing = edit(store, value => {value.spaces[0].name = 'Newer local draft'})
  blocked.resolve(); await editing
  const restarted = await mobile(remote, storage)
  assert.equal(restarted.store.getState().workspace.spaces[0].name, 'Newer local draft')
  assert.equal(restarted.store.getState().storage.syncStatus, 'pending')
})


test('timeout during a native cache write preserves the previous durable sync state on restart', async () => {
  const remote = await seed(cloud()), storage = disk(), {store} = await mobile(remote, storage)
  await store.sync(); await edit(store, value => {value.spaces[0].name = 'Saved pending change'})
  const before = store.getState(), entered = deferred(), blocked = deferred(), write = storage.io.write
  let current = true, stop
  storage.io.write = async (...args) => {entered.resolve(); await blocked.promise; return write(...args)}
  const stopped = new Promise((_, reject) => {stop = reject})
  const syncing = store.sync({isCurrent: () => current, stopped})
  await entered.promise; current = false; store.cancelSync(); stop(Object.assign(new Error('Elapsed'), {code: 'TIMEOUT'}))
  await assert.rejects(syncing, {code: 'TIMEOUT'})
  blocked.resolve(); await new Promise(resolve => setImmediate(resolve))
  const restarted = await mobile(remote, storage)
  assert.deepEqual(restarted.store.getState(), {...before, deviceState: {scopeId: 'all', scopePreferencesVersion: 2, scopes: {}}})
})


test('a failed local metadata load can be retried without clearing files or requiring native source success', async () => {
  const remote = await seed(cloud()), storage = disk(), cache = storage.cache(), load = cache.load
  let attempts = 0
  cache.load = (...args) => {if (++attempts === 1) throw Object.assign(new Error('Temporary local read failure'), {code: 'CACHE_UNREADABLE'}); return load(...args)}
  const store = createMetadataStore({cache, key: KEY, client: remote})
  await assert.rejects(store.load(), {code: 'CACHE_UNREADABLE', syncStage: 'local-cache'})
  const count = remote.writes.length
  const restored = await store.sync()
  assert.equal(restored.metadata.ready, true); assert.deepEqual(restored.workspace.spaces, workspace().spaces)
  assert.equal(remote.writes.length, count, 'Retry only establishes the real remote baseline')
})


test('isolated planner passes retain the verified ETag document cache instead of redownloading every file', async () => {
  const remote = await seed(cloud()), original = remote.readPlannerFile, reads = []
  remote.readPlannerFile = async path => {reads.push(path); return original(path)}
  const {store} = await mobile(remote)
  await store.sync(); assert.ok(reads.some(path => path.endsWith('/organization.json')))
  reads.length = 0; await store.sync()
  assert.equal(reads.filter(path => path.endsWith('/organization.json')).length, 0)
  const path = [...remote.files.keys()].find(path => path.endsWith('/organization.json'))
  remote.mutate(path, document => {document.value.spaces[0].name = 'Updated elsewhere'; return document})
  await store.sync()
  assert.equal(reads.filter(path => path.endsWith('/organization.json')).length, 1)
  assert.equal(store.getState().workspace.spaces[0].name, 'Updated elsewhere')
})
