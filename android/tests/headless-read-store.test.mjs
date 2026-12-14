import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {prepareHeadlessReadStore,preservesSibling} from '../src/headless-read-store.mjs'
import {headlessBundle} from '../scripts/headless-bundle.mjs'
import {cacheKey,launchKey,metadataKey,sourceEditsKey,syncSettingsKey} from '../src/account-cache-keys.mjs'
import {createPlannerWorkspace} from '@nextspace/core/planner.mjs'
import {checkedLaunchCheckpoint} from '../src/launch-cache.mjs'
import {checkedSourceCache,compactSourceCache} from '../src/foundation.mjs'
import {sections,sourceArchivePartText} from '../src/segmented-source-archive.mjs'
import {normalizeWidgetConfig} from '@nextspace/core/widgets.mjs'
import {sourceViewDigest} from '../src/indexed-source-header.mjs'

const account={name:'fixture',username:'fixture',serverUrl:'https://cloud.example.test'},key=cacheKey(account)
const envelope=value=>JSON.stringify({version:1,generation:1,value})
const slot=value=>`cache/${value}.0.json`
function input(){return {account,kind:'deck',now:Date.parse('2026-11-17T12:00:00Z'),seed:'11111111-1111-4111-8111-111111111111',files:{[slot(key)]:envelope({version:1,accountKey:key,records:[],collections:[],statuses:[],acknowledgedSequence:3})},snapshot:{replies:[{method:'GET',url:account.serverUrl+'/index.php/apps/deck/api/v1.0/boards?details=true',status:200,headers:{},body:JSON.stringify([{id:12,title:'Example board',permissions:{PERMISSION_EDIT:true}}])},{method:'GET',url:account.serverUrl+'/index.php/apps/deck/api/v1.0/boards/12/stacks',status:200,headers:{etag:'"stacks"'},body:JSON.stringify([{id:22,title:'To do',cards:[{id:32,stackId:22,title:'Example assignment',description:'Example description',type:'plain',order:0,done:false,archived:false,labels:[],assignedUsers:[],attachments:[]}]}])}],resources:[]}}}
test('Deck and DAV slot rotations can carry only the verifier whose full family and local evidence survived',()=>{
  const input={kind:'deck',checkSibling:true,sourceFallbackAvailable:true,readDenials:[]}
  const prior={records:[{source:'tasks',id:'1'},{source:'calendar',id:'2'},{source:'deck',id:'3'}],collections:[{source:'tasks',id:'a'}],
    statuses:[{source:'calendar',state:'connected'}],acknowledgedSequence:1,davCheckpoint:{collections:[{token:'first'}]},calendarHistoryDays:210}
  const deck={...prior,records:prior.records.slice(0,2)}
  assert.equal(preservesSibling(input,prior,deck),true)
  for(const extra of [{kind:'notes'},{checkSibling:false},{sourceFallbackAvailable:false},{readDenials:[{source:'tasks'}]}])
    assert.equal(preservesSibling({...input,...extra},prior,deck),false)
  for(const extra of [{records:[prior.records[0]]},{statuses:[]},{collections:[]},{acknowledgedSequence:2},{calendarHistoryDays:90},{davCheckpoint:undefined}])
    assert.equal(preservesSibling(input,prior,{...deck,...extra}),false)
  assert.equal(preservesSibling({...input,kind:'dav'},prior,deck),false)
  assert.equal(preservesSibling({...input,kind:'dav'},prior,{...prior,records:[prior.records[2]]}),true)
})

test('headless actual shared Deck projection creates readable archive and read-only launch without an Activity',async()=>{
  const result=await prepareHeadlessReadStore(input())
  assert.equal(result.complete,true);assert.equal(result.acknowledgedSequence,3)
  const archiveWrite=result.writes.find(write=>write.path===`cache/${key}.1.json`)
  const archive=checkedSourceCache(JSON.parse(archiveWrite.text).value,key,account.serverUrl)
  assert.equal(archive.records[0].title,'Example assignment');assert.equal(archive.records[0].remote.nativeId,32)
  const launchWrite=result.writes.find(write=>write.path===slot(launchKey(account)))
  const launch=checkedLaunchCheckpoint(JSON.parse(launchWrite.text).value,key)
  assert.equal(launch.state.records[0].title,'Example assignment');assert.equal(launch.state.records[0].readonly,true)
  assert.equal(result.writes.some(write=>write.path.includes(sourceEditsKey(account))),false)
})

test('calendar publication holds one validated archive and resumes once with exactly the missing bodies',async()=>{
  const missing='https://cloud.example.test/cal/missing.ics'
  const changed={href:'https://cloud.example.test/cal/changed.ics',body:'changed'}
  async function begin(){
    const data=input(), passes=[]
    data.kind='dav';data.snapshot.resources=[changed]
    let recover
    const result=await prepareHeadlessReadStore(data,{
      offerRecovery:resume=>{recover=resume},
      project:async args=>{
        passes.push(args)
        if(passes.length===1)return {complete:false,missingDavHrefs:[missing]}
        return {complete:true,...args.previous}
      }
    })
    assert.deepEqual(result,{complete:false,code:'PROJECTION_INCOMPLETE',missingDavHrefs:[missing],writes:[]})
    return {recover,passes}
  }
  const {recover,passes}=await begin()
  assert.equal((await recover([{href:missing,body:'recovered'}])).complete,true)
  assert.equal(passes[0].previous,passes[1].previous)
  assert.equal(passes[0].snapshot.replies,passes[1].snapshot.replies)
  assert.deepEqual(passes[1].snapshot.resources,[changed,{href:missing,body:'recovered'}])
  assert.throws(()=>recover([{href:missing}]))
  const interrupted=await begin()
  assert.deepEqual(await interrupted.recover([]),{complete:false,code:'PROJECTION_INCOMPLETE',writes:[]})
  assert.equal(interrupted.passes.length,1)
  const unexpected=await begin()
  assert.throws(()=>unexpected.recover([{href:'https://cloud.example.test/other'}]))
})

test('unattended Notes refresh reads excerpts solely for visible verified tag members and reuses them offline',async()=>{
  const fixture=input()
  fixture.kind='notes';fixture.configRevision=2
  fixture.widgetConfigs=[normalizeWidgetConfig({widgetId:4,accountKey:key,page:'notes',tagNames:['Review']})]
  const root=account.serverUrl+'/index.php/apps/notes/api/v1/notes'
  const notes=[{id:7,title:'Selected',etag:'v7',category:'Work'},{id:8,title:'Elsewhere',etag:'v8',category:'Work'}]
  const get=(url,value)=>({url,method:'GET',status:200,headers:{},body:JSON.stringify(value)})
  fixture.snapshot={resources:[],replies:[get(root+'?chunkSize=200&exclude=content',notes)]}
  fixture.noteTagMembership=[{id:'4',title:'Review',fileIds:['7']}]
  const initial=await prepareHeadlessReadStore({...fixture,planNoteDetails:true})
  assert.deepEqual(initial.noteDetailIds,['7']);assert.deepEqual(initial.writes,[])
  fixture.snapshot.replies.push(get(root+'/7',{...notes[0],content:'An example excerpt.'}))
  const result=await prepareHeadlessReadStore(fixture)
  assert.deepEqual(result.widgetSnapshots[0].rows.filter(row=>row.type==='item').map(row=>[row.title,row.summary]),[['Selected','An example excerpt.']])
  for(const entry of result.writes)fixture.files[entry.path]=entry.text
  fixture.snapshot.replies.pop()
  const unchanged=await prepareHeadlessReadStore({...fixture,planNoteDetails:true})
  assert.deepEqual(unchanged.noteDetailIds,[])
})
test('headless selects the older planner generation only after its newest candidate fails validation',async()=>{
  const fixture=input()
  fixture.files[slot(metadataKey(account))]=envelope({invalid:true})
  const rejected=await prepareHeadlessReadStore({...fixture,metadataFallbackAvailable:true})
  assert.deepEqual(rejected,{complete:false,code:'METADATA_SLOT_REJECTED',writes:[]})
  await assert.rejects(prepareHeadlessReadStore(fixture),{code:'CACHE_UNREADABLE'})
})
test('unchanged complete headless source data keeps the current archive and launch slots',async()=>{
  const fixture=input(),first=await prepareHeadlessReadStore(fixture)
  for(const write of first.writes)fixture.files[write.path]=write.text
  fixture.now+=1000
  const result=await prepareHeadlessReadStore(fixture)
  assert.equal(result.complete,true)
  assert.equal(result.count,1)
  assert.deepEqual(result.writes,[])
})

test('a verified Deck title edit preserves the unrelated DAV receipt only with a verified current input',async()=>{
  const fixture=input(),first=await prepareHeadlessReadStore(fixture)
  for(const write of first.writes)fixture.files[write.path]=write.text
  fixture.snapshot.replies[1].body=fixture.snapshot.replies[1].body.replace('Example assignment','Updated assignment')
  const current={...fixture,sourceFallbackAvailable:true,checkSibling:true}
  const result=await prepareHeadlessReadStore(current)
  assert.equal(result.complete,true)
  assert.ok(result.writes.length>0)
  assert.equal(result.preservedSibling,true)
  const fallback=await prepareHeadlessReadStore({...current,sourceFallbackAvailable:false})
  assert.equal(fallback.preservedSibling,undefined)
})

test('background fallback reads only a validated source slot and rotates the saved views independently',async()=>{
  const fixture=input()
  fixture.launchRotation=[13,14]
  fixture.sourceFallbackAvailable=true
  const invalid=await prepareHeadlessReadStore({...fixture,files:{[slot(key)]:'{"version":1,"generation":23,"value":{'}})
  assert.deepEqual(invalid,{complete:false,code:'SOURCE_SLOT_REJECTED',writes:[]})
  const recovered=await prepareHeadlessReadStore({...fixture,sourceFallbackAvailable:false})
  assert.equal(recovered.complete,true)
  const writes=new Map(recovered.writes.map(row=>[row.path,JSON.parse(row.text)]))
  assert.equal(writes.get(`cache/${key}.1.json`).generation,2)
  assert.equal(writes.get(slot(launchKey(account))).generation,15)
  const tombstone=await prepareHeadlessReadStore({...fixture,files:{[slot(key)]:envelope(null)}})
  assert.deepEqual(tombstone,{complete:false,code:'CACHE_MISSING',writes:[]})
  await assert.rejects(prepareHeadlessReadStore({...fixture,files:{...fixture.files,[slot(sourceEditsKey(account))]:'{'}}))
})

test('background projection replaces cached provenance only for successfully refreshed source families',async()=>{
  const fixture=input(),archive=JSON.parse(fixture.files[slot(key)]).value,oldStamp='2026-11-17T10:00:00Z'
  archive.statuses=[{source:'deck',state:'connected',count:0,cached:true,lastSyncedAt:oldStamp},{source:'notes',state:'connected',count:0,cached:true,lastSyncedAt:oldStamp}]
  fixture.files[slot(key)]=envelope(archive)
  const result=await prepareHeadlessReadStore(fixture)
  assert.equal(result.complete,true)
  const saved=checkedSourceCache(JSON.parse(result.writes.find(write=>write.path===`cache/${key}.1.json`).text).value,key,account.serverUrl)
  const deck=saved.statuses.find(status=>status.source==='deck'),notes=saved.statuses.find(status=>status.source==='notes')
  assert.equal(deck.cached,undefined);assert.equal(deck.state,'connected');assert.equal(deck.lastSyncedAt,'2026-11-17T12:00:00.000Z')
  assert.equal(notes.cached,true);assert.equal(notes.lastSyncedAt,oldStamp)
  const launch=checkedLaunchCheckpoint(JSON.parse(result.writes.find(write=>write.path===slot(launchKey(account))).text).value,key)
  assert.ok(launch.state.statuses.every(status=>status.cached===true))
  assert.ok(launch.state.records.every(record=>record.readonly))
})
test('missing source replies or damaged acknowledged edits never publish a partial generation',async()=>{
  const missing=input();missing.snapshot.replies.pop()
  assert.deepEqual((await prepareHeadlessReadStore(missing)).writes,[])
  const damaged=input();damaged.files[slot(sourceEditsKey(account))]='broken'
  await assert.rejects(prepareHeadlessReadStore(damaged),{code:'CACHE_UNREADABLE'})
})
test('background denial rotates both read slots and preserves durable edits and organization',async()=>{
  const fixture=input(),first=await prepareHeadlessReadStore(fixture)
  for(const write of first.writes)fixture.files[write.path]=write.text
  fixture.denial={code:'PERMISSION',collection:account.serverUrl+'/index.php/apps/deck/api/v1.0/boards/12'}
  const result=await prepareHeadlessReadStore(fixture)
  assert.equal(result.denied,true);assert.equal(result.writes.length,4)
  for(const write of result.writes.filter(write=>write.path.startsWith(`cache/${key}.`))){const saved=checkedSourceCache(JSON.parse(write.text).value,key,account.serverUrl);assert.equal(saved.records.length,0);assert.equal(saved.collections.length,0);assert.equal(saved.acknowledgedSequence,3);assert.equal(saved.statuses.find(status=>status.source==='deck').errorCode,'PERMISSION')}
  assert.equal(result.writes.some(write=>write.path.includes(sourceEditsKey(account))),false)
})
test('packaged portable runtime executes real projection without browser or Node globals',async()=>{
  const context=vm.createContext({})
  vm.runInContext(await headlessBundle(),context)
  context.fixture=JSON.stringify(input())
  const result=JSON.parse(await vm.runInContext('nextglanceBackground(JSON.parse(fixture)).then(JSON.stringify)',context))
  assert.equal(result.complete,true);assert.ok(result.writes.length>=2)
  assert.equal(typeof context.fetch,'undefined');assert.equal(typeof context.document,'undefined')
})

test('widget-only configuration reads durable native state without network, source projection or cache writes',async()=>{
  const fixture=input(),saved=JSON.parse(fixture.files[slot(key)])
  saved.value.theme={mode:'dark',color:'#7482b4',darkPalette:{surfaceColor:'#121326'},backgroundUrl:account.serverUrl+'/private-theme-image'}
  fixture.files[slot(key)]=JSON.stringify(saved)
  const first=await prepareHeadlessReadStore(fixture)
  for(const write of first.writes)fixture.files[write.path]=write.text
  fixture.kind='widgets';fixture.widgetConfigs=[normalizeWidgetConfig({widgetId:3,accountKey:key,page:'board'})];fixture.configRevision=9;fixture.timeZone='UTC';fixture.locale='en'
  const result=await prepareHeadlessReadStore(fixture,{project:()=>{throw new Error('No source work permitted')}})
  assert.equal(result.complete,true);assert.deepEqual(result.writes,[]);assert.equal(result.configRevision,9)
  assert.equal(result.widgetCatalog.accountKey,key);assert.equal(result.widgetSnapshots[0].rows.find(row=>row.type==='item').title,'Example assignment')
  assert.deepEqual(result.widgetCatalog.appearance,{mode:'dark',color:'#7482b4',darkPalette:{surfaceColor:'#121326'}})
  assert.equal(result.widgetSnapshots[0].acknowledgedEditWatermark,3)
})

test('closed-app board widgets use the saved urgency window and reclassify at its boundary offline',async()=>{
  const fixture=input(),stacks=JSON.parse(fixture.snapshot.replies[1].body)
  const due=fixture.now+12*3_600_000
  stacks[0].cards[0].duedate=new Date(due).toISOString()
  fixture.snapshot.replies[1].body=JSON.stringify(stacks)
  const baseline=await prepareHeadlessReadStore(fixture)
  for(const {path,text} of baseline.writes)fixture.files[path]=text
  fixture.files[slot(syncSettingsKey(account))]=envelope({priorityUrgencyHours:2})
  Object.assign(fixture,{kind:'widgets',configRevision:1,widgetConfigs:[
    normalizeWidgetConfig({widgetId:3,accountKey:key,page:'board',showPriorityQuadrant:true}),
    normalizeWidgetConfig({widgetId:4,accountKey:key,page:'board'}),
  ]})
  const prepare=()=>prepareHeadlessReadStore(fixture,{project:()=>assert.fail('local widget reclassification performed a source read')})
  const {widgetSnapshots:[quadrants,defaultView]}=await prepare()
  const card=snapshot=>snapshot.rows.find(row=>row.type==='item')
  assert.equal(card(quadrants).priorityMarker.label,'Revisit later')
  assert.equal(quadrants.nextPriorityChangeAt,due-2*3_600_000)
  assert.equal(card(defaultView).priorityMarker,undefined)
  fixture.now=quadrants.nextPriorityChangeAt
  const updated=await prepare()
  assert.deepEqual(updated.writes,[])
  assert.equal(card(updated.widgetSnapshots[0]).priorityMarker.label,'Handle soon')
  assert.equal(updated.widgetSnapshots[0].nextPriorityChangeAt,undefined)
})

test('widget setup reads an account-wide index without the active Space, private archive or network',async()=>{
  const fixture=input(),baseline=await prepareHeadlessReadStore(fixture)
  const header=JSON.parse(baseline.writes.find(write=>write.path===slot(launchKey(account))).text).value
  const records=header.state.records
  header.state.records=[]
  header.acknowledgedSequence=3
  const collection=header.state.collections.find(item=>item.source==='deck')
  const other={...collection,id:'other-board',title:'Second board'}
  header.state.collections.push(other)
  const offscreen={...records[0],id:'different-card',collectionId:other.id,title:'A saved card'}
  const widgetIndex={header,records:[...records,offscreen]}
  const workspace=JSON.stringify(header.state.workspace)
  const digest=await sourceViewDigest(workspace)
  const mid=Math.floor(workspace.length/2)
  widgetIndex.fields={[digest]:[workspace.slice(0,mid),workspace.slice(mid)]}
  header.headerParts={workspace:{digest,parts:2}}
  delete header.state.workspace
  Object.assign(fixture,{kind:'widgets',widgetIndex,configRevision:4,files:{[slot(key)]:'archive must not be opened'},
    widgetConfigs:[normalizeWidgetConfig({widgetId:3,accountKey:key,page:'timeline',sourceMode:'selected',collectionIds:[other.id]})]})
  const result=await prepareHeadlessReadStore(fixture,{project:()=>assert.fail('no network')})
  assert.deepEqual(result.writes,[])
  assert.deepEqual(result.widgetSnapshots[0].rows.filter(row=>row.type==='item').map(row=>row.title),['A saved card'])
  assert.equal(result.widgetSnapshots[0].acknowledgedEditWatermark,3)
  widgetIndex.fields[digest][0]+='x'
  await assert.rejects(prepareHeadlessReadStore(fixture),{code:'CACHE_FORMAT'})
  widgetIndex.fields[digest][0]=workspace.slice(0,mid)
  fixture.readDenials=[{source:'deck',code:'PERMISSION',collection:account.serverUrl+'/index.php/apps/deck/api/v1.0/boards/12'}]
  assert.equal((await prepareHeadlessReadStore(fixture)).widgetSnapshots[0].rows.some(row=>row.type==='item'),false)
  delete fixture.readDenials
  widgetIndex.records.push(offscreen)
  await assert.rejects(prepareHeadlessReadStore(fixture),/Invalid saved widget index/)
  widgetIndex.records.pop()
  fixture.files[slot(sourceEditsKey(account))]=envelope({version:1,accountKey:key,sequence:4,entries:[]})
  assert.equal((await prepareHeadlessReadStore(fixture)).code,'ARCHIVE_REQUIRED')
  delete header.acknowledgedSequence
  assert.equal((await prepareHeadlessReadStore(fixture)).code,'ARCHIVE_REQUIRED')
})
test('confirmed background access denial removes widget contents with the native read generation',async()=>{
  const fixture=input(),first=await prepareHeadlessReadStore(fixture)
  for(const write of first.writes)fixture.files[write.path]=write.text
  fixture.widgetConfigs=[normalizeWidgetConfig({widgetId:3,accountKey:key,page:'board'})];fixture.configRevision=9
  fixture.denial={code:'PERMISSION',collection:account.serverUrl+'/index.php/apps/deck/api/v1.0/boards/12'}
  const result=await prepareHeadlessReadStore(fixture)
  assert.equal(result.denied,true);assert.equal(result.widgetSnapshots[0].rows.some(row=>row.type==='item'),false)
  assert.equal(result.widgetCatalog.sources.some(source=>source.source==='deck'),false)
})

for (const denied of [false,true]) test(`widget presentation failure cannot veto ${denied?'denied':'successful'} source publication`,async()=>{
  const fixture=input(),first=await prepareHeadlessReadStore(fixture)
  for(const write of first.writes)fixture.files[write.path]=write.text
  fixture.widgetConfigs=[normalizeWidgetConfig({widgetId:3,accountKey:key,page:'calendar'})];fixture.configRevision=9;fixture.timeZone='Invalid/Fixture'
  if(denied)fixture.denial={code:'PERMISSION',collection:account.serverUrl+'/index.php/apps/deck/api/v1.0/boards/12'}
  const result=await prepareHeadlessReadStore(fixture)
  assert.equal(result.complete,true);assert.equal(result.acknowledgedSequence,3)
  assert.equal(result.widgetCatalog,undefined);assert.equal(result.widgetSnapshots,undefined);assert.equal(result.configRevision,undefined)
  assert.equal(result.writes.length,denied?4:0)
  for(const write of result.writes){
    if(write.path.startsWith(`cache/${key}.`)){
      const saved=checkedSourceCache(JSON.parse(write.text).value,key,account.serverUrl)
      assert.equal(saved.records.length,denied?0:1)
      assert.equal(saved.statuses.find(status=>status.source==='deck').state,denied?'error':'connected')
    } else {
      const launch=checkedLaunchCheckpoint(JSON.parse(write.text).value,key)
      assert.equal(launch.state.records.length,denied?0:1)
      assert.ok(launch.state.records.every(record=>record.readonly))
    }
  }
})

test('a direct widget-only presentation failure remains an explicit failure',async()=>{
  const fixture=input();fixture.kind='widgets';fixture.widgetConfigs=[normalizeWidgetConfig({widgetId:3,accountKey:key,page:'calendar'})];fixture.configRevision=9;fixture.timeZone='Invalid/Fixture'
  await assert.rejects(prepareHeadlessReadStore(fixture),RangeError)
})

function calendarInput(history){
  const fixture=input();fixture.kind='dav'
  const base=account.serverUrl+'/remote.php/dav/',principal=base+'principals/users/fixture/',home=base+'calendars/fixture/',collection=home+'example/'
  const row=(href,body)=>`<d:response><d:href>${href}</d:href><d:propstat><d:prop>${body}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`
  const reply=(url,body)=>({method:'PROPFIND',url,status:207,headers:{},body:`<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">${body}</d:multistatus>`})
  const properties='<d:resourcetype><d:collection/><c:calendar/></d:resourcetype><d:displayname>Example calendar</d:displayname><d:sync-token>token:1</d:sync-token><c:supported-calendar-component-set><c:comp name="VEVENT"/><c:comp name="VTODO"/></c:supported-calendar-component-set><d:current-user-privilege-set><d:privilege><d:write-content/></d:privilege></d:current-user-privilege-set>'
  const event='BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:historic-review\r\nSUMMARY:Historic review\r\nDTSTART:20200115T100000Z\r\nDTEND:20200115T110000Z\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n'
  fixture.snapshot={resources:[{version:1,kind:'dav',collection,href:collection+'old.ics',etag:'"1"',body:event,bytes:Buffer.byteLength(event)}],replies:[reply(base,row(base,`<d:current-user-principal><d:href>${principal}</d:href></d:current-user-principal>`)),reply(principal,row(principal,`<c:calendar-home-set><d:href>${home}</d:href></c:calendar-home-set>`)),reply(home,row(collection,properties)),reply(collection,row(collection,'<d:resourcetype><d:collection/></d:resourcetype>')+row(collection+'old.ics','<d:getetag>&quot;1&quot;</d:getetag>'))]}
  if(history!==undefined)fixture.files[slot(syncSettingsKey(account))]=envelope({caldavMinutes:60,deckMinutes:60,wifiOnly:false,calendarHistoryDays:history})
  return fixture
}

test('DAV priority and categories and Deck board labels survive archival, launch and indexed widget projection',async()=>{
  const dav=calendarInput(null)
  const original=dav.snapshot.resources[0],listing=dav.snapshot.replies[3]
  const entry=listing.body.match(/<d:response><d:href>[^<]+old\.ics<\/d:href>.*?<\/d:response>/)[0]
  const documents=[['Milestone','PRIORITY:4'],['Approval','CATEGORIES:High Priority,Review']]
  dav.snapshot.resources=documents.map(([name,property],i)=>{
    const body=['BEGIN:VCALENDAR','VERSION:2.0','BEGIN:VTODO','UID:work-'+i,'SUMMARY:'+name,property,'END:VTODO','END:VCALENDAR',''].join('\r\n')
    return {...original,href:original.href.replace('old.ics','work-'+i+'.ics'),body,bytes:Buffer.byteLength(body)}
  })
  listing.body=listing.body.replace(entry,dav.snapshot.resources.map(resource=>entry.replace(original.href,resource.href)).join(''))
  const tasks=await prepareHeadlessReadStore(dav)
  const deck=input(),stacks=JSON.parse(deck.snapshot.replies[1].body)
  stacks[0].cards[0].labels=[{id:7,boardId:12,title:'High Priority',color:'aa4400'}]
  deck.snapshot.replies[1].body=JSON.stringify(stacks)
  for(const {path,text} of tasks.writes)deck.files[path]=text
  const merged=await prepareHeadlessReadStore(deck)
  for(const {path,text} of merged.writes)deck.files[path]=text
  const archive=checkedSourceCache(JSON.parse(merged.writes.find(write=>write.path.startsWith('cache/'+key+'.')).text).value,key,account.serverUrl)
  const header=JSON.parse(merged.writes.find(write=>write.path.startsWith('cache/'+launchKey(account)+'.')).text).value
  for(const records of [archive.records,checkedLaunchCheckpoint(header,key).state.records]){
    assert.equal(records.find(record=>record.title==='Milestone').priority,4)
    assert.deepEqual(records.find(record=>record.title==='Approval').tags,['High Priority','Review'])
    assert.equal(records.find(record=>record.kind==='card').tagDetails.find(tag=>tag.id==='7')?.title,'High Priority')
  }
  Object.assign(deck,{kind:'widgets',configRevision:1,widgetConfigs:[normalizeWidgetConfig({widgetId:1,accountKey:key,page:'board'})]})
  const records=header.state.records
  header.state.records=[];header.acknowledgedSequence=3
  for(const index of [undefined,{header,records}]){
    deck.widgetIndex=index
    const result=await prepareHeadlessReadStore(deck,{project:()=>assert.fail('offline markers attempted a source refresh')})
    assert.deepEqual(result.writes,[])
    const markers=result.widgetSnapshots[0].rows.filter(row=>row.type==='item').map(row=>[row.title,row.priorityMarker?.label])
    assert.deepEqual(Object.fromEntries(markers),{'Milestone':'High Priority','Approval':'High Priority','Example assignment':'High Priority'})
  }
})

test('one changed event publishes its body, membership and rows while reusing unrelated SQLite fragments',async()=>{
  const fixture=calendarInput(null)
  const {resources,replies}=fixture.snapshot,original=resources[0]
  const second=original.body.replace('historic-review','independent-event').replace('Historic review','Independent booking')
  const other={...original,href:original.href.replace('old.ics','other.ics'),body:second,bytes:Buffer.byteLength(second)}
  resources.push(other)
  const entry=replies[3].body.match(/<d:response><d:href>[^<]+old\.ics<\/d:href>.*?<\/d:response>/)[0]
  replies[3].body=replies[3].body.replace(entry,entry+entry.replaceAll(original.href,other.href))
  fixture.segmentedSlots=[false,false]
  const initial=await prepareHeadlessReadStore(fixture)
  assert.equal(initial.complete,true)
  assert.ok(initial.archiveParts.parts.every(part=>typeof part==='string'))
  const firstParts=initial.archiveParts.parts
  fixture.files[`cache/${key}.${initial.archiveParts.slot}.json`]=firstParts.join('')
  for(const write of initial.writes)fixture.files[write.path]=write.text
  fixture.segmentedSlots[initial.archiveParts.slot]=true

  fixture.snapshot.resources=[]
  const same=await prepareHeadlessReadStore(fixture)
  assert.equal(same.complete,true)
  assert.deepEqual(same.writes,[])
  assert.equal(same.archiveParts,undefined)
  replies[2].body=replies[2].body.replace('token:1','token:2')
  replies[3].body=replies[3].body.replace(entry,entry.replace('&quot;1&quot;','&quot;2&quot;'))
  const edited=original.body.replace('Historic review','Updated booking')
  const missing=await prepareHeadlessReadStore(fixture)
  assert.deepEqual(missing,{complete:false,code:'PROJECTION_INCOMPLETE',missingDavHrefs:[original.href],writes:[]})
  fixture.snapshot.resources=[{...original,etag:'"2"',body:edited,bytes:Buffer.byteLength(edited)}]
  const result=await prepareHeadlessReadStore(fixture)
  assert.equal(result.complete,true)
  assert.ok(result.archiveParts.parts.some(Array.isArray))
  const writes=result.archiveParts.parts.filter(part=>typeof part==='string').join('')
  assert.ok(writes.includes('Updated booking'))
  assert.ok(!writes.includes('Independent booking'))
  const finalParts=result.archiveParts.parts.flatMap(part=>Array.isArray(part)?firstParts.slice(part[0],part[0]+part[1]):[part])
  const final=checkedSourceCache(JSON.parse(finalParts.join('')).value,key,account.serverUrl)
  assert.deepEqual(final.records.map(record=>record.title).sort(),['Independent booking','Updated booking'])
  assert.equal(final.davCheckpoint.collections[0].token.value,'token:2')
})

test('a headless Deck update preserves saved Calendar document ordinals in a differently ordered view',async()=>{
  const fixture=input(),history=[1,2].map(n=>({id:'ev'+n,source:'calendar',kind:'event',title:'Example '+n,
    remote:{href:account.serverUrl+'/calendar/'+n+'.ics',raw:'Historical calendar body '+n}}))
  const compact=compactSourceCache({accountKey:key,records:history,collections:[],statuses:[]})
  compact.records.reverse()
  const original=Array.from(sections(compact,1),sourceArchivePartText)
  fixture.segmentedSlots=[true,false]
  fixture.files[slot(key)]=original.join('')
  const result=await prepareHeadlessReadStore(fixture)
  assert.equal(result.complete,true)
  const parts=result.archiveParts.parts
  assert.ok(!parts.filter(part=>typeof part==='string').join('').includes('Historical calendar body'))
  const merged=JSON.parse(parts.flatMap(part=>Array.isArray(part)?original.slice(part[0],part[0]+part[1]):[part]).join('')).value
  assert.deepEqual(merged.records.filter(row=>row.source==='calendar').map(row=>[row.title,row.remote.rawRef]),[['Example 2',1],['Example 1',0]])
  assert.deepEqual(merged.rawDocuments,compact.rawDocuments)
})

test('revoking one DAV collection purges both saved slots and preserves the other verified bookmark',async()=>{
  const fixture=calendarInput(null)
  const {resources,replies}=fixture.snapshot
  const first=resources[0].collection, second=first.replace('example/','second/')
  const resource=resources[0]
  const body=resource.body.replace('historic-review','separate-review')
  resources.push({...resource,collection:second,href:second+'old.ics',body,bytes:Buffer.byteLength(body)})
  const home=replies[2]
  const response=home.body.match(/<d:response>.*?<\/d:response>/)[0]
  home.body=home.body.replace(response,response+response.replaceAll(first,second))
  replies.push({...replies[3],url:second,body:replies[3].body.replaceAll(first,second)})
  const initial=await prepareHeadlessReadStore(fixture)
  const saved=JSON.parse(initial.writes.find(write=>write.path===`cache/${key}.1.json`).text).value
  assert.equal(saved.davCheckpoint.collections.length,2)
  for(const write of initial.writes)fixture.files[write.path]=write.text
  fixture.denial={code:'PERMISSION',collection:first}
  const denied=await prepareHeadlessReadStore(fixture)
  assert.equal(denied.denied,true)
  const archives=denied.writes.filter(write=>write.path.startsWith(`cache/${key}.`))
  assert.equal(archives.length,2)
  for(const write of archives){
    const restored=checkedSourceCache(JSON.parse(write.text).value,key,account.serverUrl)
    assert.deepEqual(restored.davCheckpoint.collections,[saved.davCheckpoint.collections.find(entry=>entry.href===second)])
    assert.deepEqual(restored.records.map(row=>row.remote.href),[second+'old.ics'])
  }
  fixture.denial={code:'AUTH',collection:null}
  const lost=await prepareHeadlessReadStore(fixture)
  for(const write of lost.writes.filter(write=>write.path.startsWith(`cache/${key}.`))){
    const restored=checkedSourceCache(JSON.parse(write.text).value,key,account.serverUrl)
    assert.equal(restored.davCheckpoint,undefined)
    assert.deepEqual(restored.records,[])
  }
})

test('a background Deck-only publication preserves a complete Calendar checkpoint even with an empty reader',async()=>{
  const dav=await prepareHeadlessReadStore(calendarInput(null))
  const prior=dav.writes.find(write=>write.path===`cache/${key}.1.json`)
  const priorValue=JSON.parse(prior.text).value
  assert.ok(priorValue.davCheckpoint.collections.length)
  const deck=input()
  deck.files[slot(key)]=envelope(priorValue)
  const preceding=checkedSourceCache(priorValue,key,account.serverUrl)
  const changed=await prepareHeadlessReadStore(deck,{project:async()=>({...preceding,complete:true,
    statuses:[...preceding.statuses,{source:'deck',state:'connected',count:0}],
    davCheckpoint:{...priorValue.davCheckpoint,collections:[]}})})
  const saved=JSON.parse(changed.writes.find(write=>write.path===`cache/${key}.1.json`).text).value
  assert.deepEqual(checkedSourceCache(saved,key,account.serverUrl).davCheckpoint,priorValue.davCheckpoint)
})

for(const history of [undefined,null,0,36500])test(`headless Calendar reads the same saved history ${history} and never writes its preferences`,async()=>{
  const fixture=calendarInput(history),result=await prepareHeadlessReadStore(fixture)
  assert.equal(result.complete,true)
  const saved=checkedSourceCache(JSON.parse(result.writes.find(write=>write.path===`cache/${key}.1.json`).text).value,key,account.serverUrl)
  assert.equal(saved.records.filter(row=>row.source==='calendar').length,history===0?0:1)
  assert.equal(saved.calendarHistoryDays,history??null)
  assert.equal(result.writes.some(write=>write.path.includes(syncSettingsKey(account))),false)
})

test('widening headless history reuses the same raw calendar body and expands prior empty projections',async()=>{
  const fixture=calendarInput(14),first=await prepareHeadlessReadStore(fixture)
  assert.equal(first.complete,true)
  for(const write of first.writes)fixture.files[write.path]=write.text
  fixture.files[slot(syncSettingsKey(account))]=envelope({caldavMinutes:60,deckMinutes:60,wifiOnly:false,calendarHistoryDays:null})
  fixture.snapshot.replies.pop() // The unchanged collection token avoids a new resource inventory.
  const expanded=await prepareHeadlessReadStore(fixture);assert.equal(expanded.complete,true)
  const saved=expanded.writes.map(write=>JSON.parse(write.text).value).find(value=>value.records)
  assert.equal(saved.calendarHistoryDays,null);assert.equal(saved.records.length,1);assert.equal(saved.records[0].title,'Historic review')
})

test('background rejects a corrupt history preference slot instead of certifying the wrong policy',async()=>{
  const fixture=calendarInput(30);fixture.files[slot(syncSettingsKey(account))]='broken'
  await assert.rejects(prepareHeadlessReadStore(fixture),{code:'CACHE_UNREADABLE'})
})

for (const portable of [true,false]) test(`headless large history preserves complete source publication with ${portable?'portable':'oversized legacy'} metadata identities`,async()=>{
  const fixture=input(), workspace=createPlannerWorkspace(), plannerKey=metadataKey(account)
  fixture.files[slot(plannerKey)]=envelope({version:1,accountKey:plannerKey,ready:true,revision:0,workspace,baseline:workspace,remoteExists:true,checkpoint:null,etag:null,deviceState:{},status:'synced',message:'Fixture'})
  const records=Array.from({length:2_800},(_,index)=>({id:`fixture-${index}`,source:'calendar',kind:'event',title:`Historic fixture ${index}`,identity:{source:'calendar',key:`${portable?'0123456789abcdef:calendar:':'legacy:'}${index}`,locator:`https://cloud.example.test/${'x'.repeat(3_000)}/${index}`}}))
  records.push({id:'new-task',source:'tasks',kind:'task',title:'New fictional task',identity:{source:'tasks',key:'0123456789abcdef:tasks:new'}})
  fixture.kind='dav'
  const result=await prepareHeadlessReadStore(fixture,{project:async()=>({complete:true,records,collections:[],statuses:[{source:'tasks',state:'connected',count:1},{source:'calendar',state:'connected',count:2_800}]})})
  assert.equal(result.complete,true)
  const archive=checkedSourceCache(JSON.parse(result.writes.find(write=>write.path===`cache/${key}.1.json`).text).value,key,account.serverUrl)
  assert.equal(archive.records.length,2_801)
  assert.equal(archive.records.at(-1).title,'New fictional task')
  assert.equal(archive.calendarHistoryDays,null)
  assert.equal(archive.statuses.find(row=>row.source==='tasks').state,'connected')
  const metadataWrite=result.writes.find(write=>write.path.includes(plannerKey))
  if (portable) assert.equal(metadataWrite,undefined,'Uncustomized history makes no planner write')
  else {
    const planner=JSON.parse(metadataWrite.text).value
    assert.deepEqual(planner.workspace,workspace)
    assert.equal(planner.status,'error')
    assert.equal(planner.errorStage,'local-cache')
  }
})
