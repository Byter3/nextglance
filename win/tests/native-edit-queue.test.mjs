import assert from 'node:assert/strict'
import test from 'node:test'
import {createRequire} from 'node:module'

const {createNativeEditQueue,projectNativeEdits} = createRequire(import.meta.url)('../electron/native-edit-queue.cjs')
const {sendNoteCapture} = createRequire(import.meta.url)('../electron/note-capture.cjs')
const account = character => ({scope:`account-${character.repeat(64)}`,directory:`fictional-profile-${character}`})
const id = number => `30000000-0000-4000-8000-${String(number).padStart(12,'0')}`
const task = number => ({id:id(number),operation:'createTask',source:'tasks',collectionId:'tasks',destination:'https://cloud.example.test/remote.php/dav/calendars/fixture/tasks/',title:`Task ${number}`,task:{description:'',tags:['category']}})
const description = number => ({id:id(number),operation:'updateDescription',source:'deck',collectionId:'board',destination:'42',title:'Card',recordId:'record',nativeId:'7',description:'My draft',baseDescription:'Original'})
const settle = () => new Promise(resolve => setImmediate(resolve))
const deferred = () => {let resolve;const promise=new Promise(callback=>{resolve=callback});return {promise,resolve}}
const accountA = account('a'), accountB = account('b')

const capture = n=>({id:id(n),source:'notes',operation:'createNote',title:'Review',collectionId:'notes-review',
  note:{category:'Production/Review',content:'Confirm delivery.',tagIds:['4'],newTags:['review']}})

test('a crash after an uncertain note POST preserves its text without another POST',async()=>{
  const f=fixture(),lost=deferred()
  let posts=0
  const send=(entry,_owner,_current,checkpoint)=>sendNoteCapture(entry,{checkpoint,
    post:async()=>{posts++;return lost.promise},adopt:()=>assert.fail(),applyTags:()=>assert.fail()})
  const first=f.queue(send)
  await first.activate(accountA,true);await first.enqueue(accountA,capture(20));await f.advance()
  assert.equal(first.entries(accountA)[0].postStarted,true)
  await first.activate(accountB,true)
  const reopened=f.queue(send)
  await reopened.activate(accountA,true);await f.advance()
  assert.equal(reopened.entries(accountA)[0].code,'UNCERTAIN_CREATE')
  await reopened.manage(accountA,id(20),false);await f.advance()
  assert.equal(posts,1)
  const view=projectNativeEdits(reopened.entries(accountA),[],[],{canEdit:true,collectionAllowed:()=>false,recordAllowed:()=>false,resolveRecordId:id=>id,noteAllowed:()=>true})
  assert.equal(view.records[0].body,'Confirm delivery.')
  assert.equal(view.collections[0].title,'Production/Review')
  lost.resolve({id:42})
})

test('a confirmed note survives a tag failure and restart, retrying just the additive assignment',async()=>{
  const f=fixture()
  let posts=0,adoptions=0,tags=0
  const send=(entry,_owner,_current,checkpoint)=>sendNoteCapture(entry,{checkpoint,
    post:async draft=>{assert.equal(draft.category,'Production/Review');posts++;return {id:42}},
    adopt:async saved=>{assert.equal(+saved.id,42);adoptions++;return 'canonical'},
    applyTags:async (record,native,note)=>{assert.equal(record,'canonical');assert.equal(native,'42');assert.deepEqual(note.tagIds,['4']);if(++tags===1)throw Object.assign(Error(),{code:'NETWORK'})}})
  const first=f.queue(send)
  await first.activate(accountA,true);await first.enqueue(accountA,capture(21));await f.advance()
  assert.equal(first.entries(accountA)[0].recordId,'canonical');assert.equal(first.entries(accountA)[0].status,'waiting')
  await first.activate(accountB,true)
  const reopened=f.queue(send)
  await reopened.activate(accountA,true);await f.advance(4000)
  assert.deepEqual(reopened.entries(accountA),[]);assert.deepEqual([posts,adoptions,tags],[1,1,2])
})

function fixture() {
  const files = new Map(), timers = new Map(), sent = []
  let now = 100, nextTimer = 0, writingError = false
  const clock = {
    now:()=>now,
    setTimeout:(callback,delay)=>{const timer=++nextTimer;timers.set(timer,{at:now+delay,callback});return timer},
    clearTimeout:timer=>timers.delete(timer),
  }
  function queue(send) {
    return createNativeEditQueue({clock, read: async file=>files.has(file)?JSON.parse(files.get(file)):null, writeJson:async(file,value)=>{
      if (writingError) throw Object.assign(new Error('Disk error'),{code:'ENOSPC'})
      files.set(file,JSON.stringify(value))
    },send:(entry,owner,current,checkpoint)=>{sent.push([entry.id,entry.status,owner.scope,current()]);return send(entry,owner,current,checkpoint)}})
  }
  async function advance(milliseconds=0) {
    now += milliseconds
    for (const [timer,value] of timers) if (value.at<=now) {timers.delete(timer);value.callback()}
    await settle()
  }
  return {files,queue,advance,sent, writingError:value=>{writingError=value}}
}

test('a local commit returns pending and admitting another task stays independent of the sender',async()=>{
  const f=fixture(), firstSend=deferred(), q=f.queue(()=>firstSend.promise)
  await q.activate(accountA,true)
  assert.equal(await q.enqueue(accountA,task(1)),id(1))
  assert.deepEqual(f.sent,[])
  assert.equal(q.entries(accountA)[0].status,'pending')
  assert.ok([...f.files.values()][0].includes(id(1)))
  await f.advance()
  assert.deepEqual(f.sent,[[id(1),'sending',accountA.scope,true]])
  assert.equal(await q.enqueue(accountA,task(2)),id(2))
  assert.deepEqual(q.entries(accountA).map(entry=>entry.status),['sending','pending'])
  firstSend.resolve({status:'confirmed'})
  await settle()
  await f.advance()
  assert.deepEqual(q.entries(accountA),[])
})

test('process restart reuses an uncertain task request without a second native identity',async()=>{
  const f=fixture(), server=new Set(), lost=deferred()
  const first = f.queue(entry=>{server.add(entry.id);return lost.promise})
  await first.activate(accountA,true)
  await first.enqueue(accountA,task(3));await f.advance()
  const second = f.queue(async entry=>{assert.ok(server.has(entry.id));server.add(entry.id);return {status:'confirmed'}})
  await second.activate(accountA,true)
  assert.equal(second.entries(accountA)[0].status,'pending')
  await f.advance()
  assert.equal(server.size,1)
  assert.deepEqual(second.entries(accountA),[])
})

test('conflict preserves both descriptions and rejects a replacement until explicit review',async()=>{
  const f=fixture(), q=f.queue(async()=>({status:'review',code:'CONFLICT',remoteDescription:'Remote change'}))
  await q.activate(accountA,true)
  await q.enqueue(accountA,description(4));await f.advance()
  await assert.rejects(q.enqueue(accountA,description(5)),/Review the pending edit/)
  const records=[{id:'record',kind:'card',source:'deck',collectionId:'board',body:'Remote change'}]
  const state=projectNativeEdits(q.entries(accountA),records,[{id:'board',source:'deck'}],{
    canEdit:true, collectionAllowed:()=>true, recordAllowed:()=>true, resolveRecordId:id=>id,
  })
  assert.equal(state.records[0].body,'Remote change')
  assert.deepEqual(state.pendingNativeEdits[0].conflicts,[{field:'body',local:'My draft',remote:'Remote change'}])
  await q.manage(accountA,id(4),true)
  assert.deepEqual(q.entries(accountA),[])
})

test('an unavailable account and a failed local commit cannot send',async()=>{
  const f=fixture(), q=f.queue(async()=>({status:'confirmed'}))
  await q.activate(accountA,true)
  f.writingError(true)
  await assert.rejects(q.enqueue(accountA,task(6)),/Local changes could not be saved/)
  await f.advance()
  assert.deepEqual(f.sent,[])
  f.writingError(false)
  await q.enqueue(accountA,task(6))
  await q.activate(accountB,true)
  await f.advance()
  assert.deepEqual(f.sent,[])
  assert.deepEqual(q.entries(accountB),[])
  await q.activate(accountA,false)
  assert.equal(q.ready(accountA),false)
  assert.equal(q.entries(accountA)[0].id,id(6))
  await f.advance()
  assert.deepEqual(f.sent,[])
})

test('transient failure waits and another queued edit gets an independent attempt',async()=>{
  const f=fixture()
  const q=f.queue(async entry=>{
    if(entry.id===id(7)&&entry.attempts===1) throw Object.assign(new Error('Offline'),{code:'NETWORK'})
    return {status:'confirmed'}
  })
  await q.activate(accountA,true)
  await q.enqueue(accountA,task(7));await q.enqueue(accountA,task(8))
  await f.advance()
  assert.equal(q.entries(accountA)[0].status,'waiting')
  await f.advance()
  assert.deepEqual(q.entries(accountA).map(entry=>entry.id),[id(7)])
  await f.advance(3000)
  assert.deepEqual(q.entries(accountA),[])
  assert.deepEqual(f.sent.map(send=>send[0]),[id(7),id(8),id(7)])
})
