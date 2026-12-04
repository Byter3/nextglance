import test from 'node:test'
import assert from 'node:assert/strict'
import {createSourceArchiveWriter,sections,sourceArchivePartText} from '../src/segmented-source-archive.mjs'
import {headlessArchiveParts} from '../src/headless-archive-parts.mjs'
import {checkedSourceCache,compactSourceCache} from '../src/foundation.mjs'

// The storage port interprets physical ranges exactly as SQLite does. Parse
// the resulting bytes with the production archive reader on every commit.
test('one event edit after restart writes changed parts and preserves both complete generations',async()=>{
  const key='c'.repeat(64),active={name:'fixture'},slots=[null,null],files=[[],[]]
  let pending,revision=0,count,fail=false
  const invoke=async({operation,slot,slots:expected,parts,after})=>{
    if(operation==='archiveBegin'){
      assert.deepEqual(expected,slots);pending={slot,text:[]};count=0
      return {token:'stage',reusable:files[1-slot].length>0}
    }
    if(operation==='archiveAbort'){pending=undefined;return {}}
    if(operation==='archiveAppend'){
      assert.equal(pending.text.length,after)
      for(const part of parts){
        if(Array.isArray(part))pending.text.push(...files[1-pending.slot].slice(part[0],part[0]+part[1]))
        else {pending.text.push(part);count++}
      }
      if(fail)throw new Error('interrupted')
      return {parts:pending.text.length}
    }
    assert.equal(operation,'archiveCommit');files[pending.slot]=pending.text
    const saved='rev-'+(++revision);slots[pending.slot]=saved;pending=undefined
    return {revision:saved}
  }
  const records=Array.from({length:10_000},(_,i)=>({source:'calendar',kind:'event',id:'event-'+i,title:'Fixture '+i}))
  records[1].body='a'.repeat(47_990)+'🌊'.repeat(30_000)
  const value=compactSourceCache({accountKey:key,records,collections:[],statuses:[]})
  const options=(slot,generation)=>({slot,generation,slots:[...slots],isCurrent:()=>true})
  await createSourceArchiveWriter(invoke).write(active,value,options(0,1))
  const old=files[0].join('')
  assert.deepEqual(checkedSourceCache(JSON.parse(old).value,key).records,records)
  const writer=createSourceArchiveWriter(invoke)
  writer.restored(JSON.parse(old).value,slots[0])
  const edited=structuredClone(value)
  edited.records[777].title='Changed event'
  fail=true
  await assert.rejects(writer.write(active,edited,options(1,2)),/interrupted/)
  assert.deepEqual(slots,['rev-1',null])
  assert.equal(files[0].join(''),old)
  fail=false
  await writer.write(active,edited,options(1,2))
  assert.equal(count,2,'only the new generation header and one record are transmitted')
  assert.deepEqual(JSON.parse(files[1].join('')).value,edited)
  assert.equal(files[0].join(''),old)
})

test('a front insertion in 8,000 saved events transmits only new data through foreground and headless writers',async t=>{
  const accountKey='c'.repeat(64),active={name:'fixture'}
  const event=i=>({id:'record-'+i,kind:'event',source:'calendar',title:'Fictional booking '+i,
    remote:{href:'https://cloud.example.test/calendar/'+i+'.ics',raw:'BEGIN:VCALENDAR\nUID:'+i+'\nDESCRIPTION:'+'example '.repeat(60)+'\nEND:VCALENDAR'}})
  const saved={accountKey,collections:[],statuses:[],records:Array.from({length:8000},(_,i)=>event(i))}
  const previous=compactSourceCache(saved),original=Array.from(sections(previous,1),sourceArchivePartText)
  const changed={...saved,records:[event('new'),...saved.records]}
  async function measure(stable){
    let literals=0,bytes=0
    const written=[]
    const host=createSourceArchiveWriter(async({operation,parts})=>{
      if(operation==='archiveBegin')return {token:'stage',reusable:true}
      if(operation==='archiveAppend'){
        for(const piece of parts){
          if(Array.isArray(piece)) written.push(...original.slice(piece[0],piece[0]+piece[1]))
          else {written.push(piece);literals++;bytes+=Buffer.byteLength(piece)}
        }
        return {parts:written.length}
      }
      assert.equal(operation,'archiveCommit')
      return {revision:'verified-new'}
    })
    host.restored(previous,'verified-old')
    const start=performance.now()
    const compact=stable?host.compact(changed):compactSourceCache(changed)
    await host.write(active,compact,{slot:1,generation:2,slots:['verified-old',null],isCurrent:()=>true})
    const ms=Math.round(performance.now()-start)
    assert.deepEqual(checkedSourceCache(JSON.parse(written.join('')).value,accountKey).records,changed.records)
    const headless=headlessArchiveParts(compact,2,1,previous).parts.filter(part=>typeof part==='string')
    assert.equal(headless.length,literals)
    assert.equal(headless.reduce((sum,s)=>sum+Buffer.byteLength(s),0),bytes)
    return {literals,bytes,ms}
  }
  const before=await measure(false),after=await measure(true)
  assert.equal(after.literals,4)
  assert.ok(after.bytes<before.bytes/1000)
  t.diagnostic(JSON.stringify({fixture:'front-insert',events:8000,before,after}))
})

test('removed documents disappear, survivors retain valid slots, and separate edit bases round trip',()=>{
  const source='calendar',accountKey='a'.repeat(64)
  const row=(id,href,raw)=>({source,kind:'event',id,remote:{href,raw}})
  const old=[row('a','1','revoked'),row('b','2','current'),row('c','2','previous edit base'),row('d','3','old d'),row('e','4','old e')]
  const oldValue={records:old,collections:[],statuses:[],accountKey}
  const previous=compactSourceCache(oldValue)
  const records=[old[2],row('n','5','new'),old[1],row('d','3','updated d')]
  const next=compactSourceCache({...oldValue,records},previous)
  assert.deepEqual(next.records.map(r=>r.remote.rawRef),[2,0,1,3])
  assert.deepEqual(next.rawDocuments.map(d=>d.raw),['new','current','previous edit base','updated d'])
  assert.deepEqual(checkedSourceCache(next,accountKey).records,records)
  const smaller=compactSourceCache({...oldValue,records:[old[4],old[1]]},previous)
  assert.deepEqual(smaller.rawDocuments.map(d=>d.raw),['old e','current'])
  const other=compactSourceCache({...oldValue,accountKey:'b'.repeat(64),records},previous)
  assert.deepEqual(other.records.map(r=>r.remote.rawRef),[0,1,2,3])
})
