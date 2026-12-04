import test from 'node:test'
import assert from 'node:assert/strict'
import {projectHeadlessSources} from '../packages/nextcloud/src/headless-projection.mjs'
import {createPlannerWorkspace} from '../packages/core/src/planner.mjs'
import {validateWorkspace} from '../packages/core/src/planner-schema.mjs'

const SERVER='https://fixture.invalid/nextcloud',DAV=SERVER+'/remote.php/dav/',PRINCIPAL=DAV+'principals/users/tester/',HOME=DAV+'calendars/tester/',ROOT=HOME+'work/'
const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const row=(href,props)=>`<d:response><d:href>${href}</d:href><d:propstat><d:prop>${props}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`
const wrap=body=>`<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">${body}</d:multistatus>`
const reply=(url,body)=>({method:'PROPFIND',url,status:207,headers:{},body:wrap(body)})
const resourceListing=resources=>reply(ROOT,row(ROOT,'<d:resourcetype><d:collection/></d:resourcetype>')+resources.map(r=>row(r.href,`<d:getetag>${escape(r.etag)}</d:getetag>`)).join(''))
const ics=(id,component='VTODO')=>`BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:${component}\r\nUID:${id}\r\nSUMMARY:${id}\r\n${component==='VEVENT'?'DTSTART:20261117T100000Z\r\nDTEND:20261117T110000Z\r\nLOCATION:Example room\r\nBEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:Reminder\r\nTRIGGER:-PT15M\r\nEND:VALARM\r\n':''}END:${component}\r\nEND:VCALENDAR\r\n`
function input(){
  const resources=['task','event'].map((name,index)=>{const body=ics(name,index?'VEVENT':'VTODO');return {version:1,kind:'dav',collection:ROOT,href:ROOT+name+'.ics',etag:'"1"',body,bytes:Buffer.byteLength(body)}})
  return {account:{serverUrl:SERVER,username:'tester',accountKey:'fixture'},previous:{records:[],collections:[],statuses:[]},workspace:createPlannerWorkspace(),sources:['tasks','calendar'],now:Date.parse('2026-11-17T12:00:00Z'),snapshot:{resources,replies:[
    reply(DAV,row(DAV,`<d:current-user-principal><d:href>${PRINCIPAL}</d:href></d:current-user-principal>`)),
    reply(PRINCIPAL,row(PRINCIPAL,`<c:calendar-home-set><d:href>${HOME}</d:href></c:calendar-home-set>`)),
    reply(HOME,row(ROOT,'<d:resourcetype><d:collection/><c:calendar/></d:resourcetype><d:displayname>Example calendar</d:displayname><d:sync-token>token:1</d:sync-token><c:supported-calendar-component-set><c:comp name="VTODO"/><c:comp name="VEVENT"/></c:supported-calendar-component-set><d:current-user-privilege-set><d:privilege><d:write-content/></d:privilege></d:current-user-privilege-set>')),
    reply(ROOT,row(ROOT,'<d:resourcetype><d:collection/></d:resourcetype>')+resources.map(resource=>row(resource.href,`<d:getetag>${escape(resource.etag)}</d:getetag>`)).join('')),
  ]}}
}

test('background projection uses real DAV discovery, Tasks/Calendar parsers and identities without network',async()=>{
  const value=input()
  const first=await projectHeadlessSources({...value,makeId:()=>{throw new Error('Source reads must not allocate planner identities')}})
  assert.equal(first.complete,true);assert.equal(first.records.length,2);assert.equal(first.collections.length,2);assert.ok(first.statuses.every(status=>status.state==='connected'))
  const event=first.records.find(item=>item.source==='calendar');assert.equal(event.location,'Example room');assert.deepEqual(event.reminders,[15]);assert.equal(event.remote.raw,value.snapshot.resources[1].body)
  assert.deepEqual(first.workspace,value.workspace);validateWorkspace(first.workspace)
  assert.ok(first.records.every(record=>/^native-[a-f0-9]{64}$/.test(record.id)))
  assert.equal(first.davCheckpoint.collections.length,1)
  const warm=await projectHeadlessSources({...value,previous:first,workspace:first.workspace,snapshot:{replies:value.snapshot.replies.slice(0,3),resources:[]},makeId:()=>{throw new Error('Warm identities must be reused')}})
  assert.equal(warm.complete,true);assert.deepEqual(warm.records.map(item=>item.id),first.records.map(item=>item.id));assert.equal(warm.records.length,2)
})

test('host-owned reconciliation returns actual normalized records without allocating identities twice',async()=>{
  const value=input(),result=await projectHeadlessSources({...value,reconcile:false,makeId:()=>{throw new Error('Host owns IDs')}})
  assert.equal(result.complete,true);assert.equal(result.records.length,2);assert.deepEqual(result.workspace,value.workspace);assert.deepEqual(result.recordIdAliases,{})
  assert.deepEqual(await projectHeadlessSources({...value,reconcile:false,retainPreviousOnFailure:false}),result)
})

test('background Notes replays complete inventory, keeps same-revision bodies, and updates only accessible pinned notes',async()=>{
  const root=SERVER+'/index.php/apps/notes/api/v1/notes'
  const summaries=[{id:12,title:'First',category:'Work',favorite:true,etag:'v1'},{id:13,title:'Second',category:'',etag:'v1'}]
  const get=(url,payload,headers={})=>({url,method:'GET',status:200,body:JSON.stringify(payload),headers})
  const list=(items,headers={})=>get(root+'?chunkSize=200&exclude=content',items,headers)
  const value={...input(),sources:['notes'],snapshot:{resources:[],noteTagMembership:[{id:'4',title:'Review',fileIds:['12','99']}],replies:[list(summaries),get(root+'/12',{...summaries[0],content:'Initial text'})]}}
  const first=await projectHeadlessSources(value)
  assert.equal(first.complete,true)
  assert.equal(first.records.find(row=>row.fileId==='12').body,'Initial text')
  assert.deepEqual(first.records.find(row=>row.fileId==='12').tags,['Favorite','Review'])
  assert.equal(first.records.find(row=>row.fileId==='13').body,undefined)
  const single={...summaries[1],etag:'v2',category:'Team/Updates'}
  const copy={...value,previous:first,snapshot:{resources:[],noteTagMembership:[{id:'4',title:'Review',fileIds:['13']}],replies:[list([single],{'X-Notes-Chunk-Cursor':'a/b+'}),get(root+'?chunkSize=200&exclude=content&chunkCursor=a%2Fb%2B',[summaries[0]]),get(root+'/13',{...single,content:'Updated'}),get(root+'/99',{id:99,content:'Unlisted'})]}}
  const warm=await projectHeadlessSources(copy)
  assert.equal(warm.complete,true)
  assert.deepEqual(warm.records.map(row=>[row.fileId,row.body]).sort(),[['12','Initial text'],['13','Updated']])
  assert.deepEqual(warm.records.find(row=>row.fileId==='12').tags,['Favorite'])
  assert.deepEqual(warm.records.find(row=>row.fileId==='13').fileTags,[{id:'4',title:'Review',assignable:false}])
  const unchangedPin={url:root+'/12',method:'GET',status:304,body:'',headers:{}}
  const untouchedCheckpoint={collections:[{href:'verified-by-calendar-reader'}]}
  const unchanged=await projectHeadlessSources({...value,previous:{...warm,davCheckpoint:untouchedCheckpoint},snapshot:{resources:[],replies:[list(summaries),unchangedPin]}})
  assert.equal(unchanged.complete,true)
  assert.equal(unchanged.records.find(row=>row.fileId==='12').body,'Initial text')
  assert.deepEqual(unchanged.davCheckpoint,untouchedCheckpoint)
  const deleted=await projectHeadlessSources({...copy,previous:warm,snapshot:{resources:[],replies:[list([summaries[0]]),get(root+'/13',{...single,content:'Stale body'})]}})
  assert.deepEqual(deleted.records.map(row=>row.fileId),['12'])
  const incomplete=await projectHeadlessSources({...copy,snapshot:{resources:[],replies:[list([summaries[0]],{'X-Notes-Chunk-Cursor':'missing'})]}})
  assert.equal(incomplete.complete,false)
  assert.deepEqual(incomplete.records,first.records)
})

test('a missing inventory or newly revised body preserves the previous generation',async()=>{
  const value=input(),first=await projectHeadlessSources({...value,reconcile:false})
  const changedListing=value.snapshot.replies.map(entry=>entry.url===ROOT?{...entry,body:entry.body.replaceAll('&quot;1&quot;','&quot;2&quot;')}:entry)
  for(const snapshot of [{...value.snapshot,replies:value.snapshot.replies.slice(0,3)}, {replies:changedListing,resources:[]}]){
    const result=await projectHeadlessSources({...value,previous:{...first,davCheckpoint:undefined},snapshot,reconcile:false})
    assert.equal(result.complete,false);assert.deepEqual(result.records,first.records);assert.deepEqual(result.statuses,first.statuses);assert.ok(result.attemptStatuses.some(status=>status.state==='error'))
  }
})

test('background DAV restores exact-version saved bodies without a checkpoint and asks only for unseen current revisions',async()=>{
  const value=input(),first=await projectHeadlessSources({...value,reconcile:false})
  const opts={...value,previous:{...first,davCheckpoint:undefined},reconcile:false,retainPreviousOnFailure:false,includeMissingDavHrefs:true}
  const warm=await projectHeadlessSources({...opts,snapshot:{replies:value.snapshot.replies,resources:[]}})
  assert.equal(warm.complete,true);assert.equal(warm.records.length,2)
  const saved=value.snapshot.resources[1],updated={...saved,etag:'"2"'}
  const listing=resourceListing([value.snapshot.resources[0],updated])
  const replies=[...value.snapshot.replies.slice(0,3),listing]
  const pass=resources=>projectHeadlessSources({...opts,snapshot:{replies,resources}})
  const missing=await pass([saved])
  assert.deepEqual(missing.missingDavHrefs,[updated.href])
  assert.equal(missing.complete,false);assert.equal(missing.records,undefined)
  const normal=await projectHeadlessSources({...opts,retainPreviousOnFailure:true,snapshot:{replies,resources:[]}})
  assert.equal(normal.missingDavHrefs,undefined,'ordinary failure receipts keep their established shape')
  assert.equal((await pass([updated])).complete,true)
  const unlisted=await projectHeadlessSources({...opts,snapshot:{resources:[],replies:replies.slice(0,3)}})
  assert.equal(unlisted.complete,false);assert.equal(unlisted.missingDavHrefs,undefined)
  const outside=resourceListing([{...saved,href:HOME+'private/other.ics'}])
  const unsafe=await projectHeadlessSources({...opts,snapshot:{resources:[],replies:[...replies.slice(0,3),outside]}})
  assert.equal(unsafe.complete,false);assert.equal(unsafe.missingDavHrefs,undefined)
})

test('one bounded recovery receipt covers all missing listed bodies across batch boundaries, and excludes revoked collections',async()=>{
  const value=input(),opts={...value,reconcile:false,retainPreviousOnFailure:false,includeMissingDavHrefs:true}
  const rows=Array.from({length:270},(_,i)=>{const body=ics('member-'+i);return {version:1,kind:'dav',collection:ROOT,href:ROOT+i+'.ics',etag:'"v"',body,bytes:Buffer.byteLength(body)}})
  const listed=resourceListing(rows)
  const replies=[...value.snapshot.replies.slice(0,3),listed]
  const recovery=await projectHeadlessSources({...opts,snapshot:{resources:[rows[13]],replies}})
  assert.equal(recovery.complete,false)
  assert.deepEqual(new Set(recovery.missingDavHrefs),new Set(rows.filter(r=>r!==rows[13]).map(r=>r.href)))
  const verified=await projectHeadlessSources({...opts,snapshot:{replies,resources:rows}})
  assert.equal(verified.complete,true);assert.equal(verified.records.length,270)
  const denied=await projectHeadlessSources({...opts,snapshot:{resources:[],replies:[...replies,{url:rows.at(-1).href,method:'GET',status:403,body:''}]}})
  assert.equal(denied.complete,false)
  assert.equal(denied.missingDavHrefs,undefined)
})

test('a host retaining its archive gets a small failure receipt without copying recurring event bodies',async()=>{
  const value=input(),raw=ics('weekly','VEVENT').replace('SUMMARY:weekly','RRULE:FREQ=WEEKLY\r\nDESCRIPTION:'+'x'.repeat(64*1024))
  let rawReads=0
  // Hydrated occurrences have separate rows and share the same source document.
  // Serializing these would repeat it 2,048 times (over 128 MiB of raw ICS).
  value.previous.records=Array.from({length:2048},(_,index)=>({id:'occurrence-'+index,source:'calendar',kind:'event',remote:{href:ROOT+'weekly.ics',get raw(){rawReads++;return raw}}}))
  value.snapshot={...value.snapshot,resources:value.snapshot.resources.slice(0,1)}
  const receipt=await projectHeadlessSources({...value,reconcile:false,retainPreviousOnFailure:false})
  assert.equal(receipt.complete,false)
  assert.ok(receipt.attemptStatuses.some(status=>status.source==='calendar' && status.state==='error'))
  assert.deepEqual(Object.keys(receipt).sort(),['attemptStatuses','complete'])
  assert.equal(rawReads,0)
  assert.ok(Buffer.byteLength(JSON.stringify(receipt))<2048)
})

test('background projection is account confined, bounded, read-only and cancellation fenced',async()=>{
  for(const mutation of [value=>value.snapshot.replies[0].url='https://other.invalid/remote.php/dav/',value=>value.snapshot.replies[0].method='PUT',value=>value.snapshot.resources[0].bytes++,value=>value.previous.accountKey='other']){
    const value=input();mutation(value);await assert.rejects(projectHeadlessSources(value))
  }
  await assert.rejects(projectHeadlessSources({...input(),isActive:()=>false}),{code:'CANCELLED'})
})
