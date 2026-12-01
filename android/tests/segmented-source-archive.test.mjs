import test from 'node:test'
import assert from 'node:assert/strict'
import {createSourceArchiveWriter} from '../src/segmented-source-archive.mjs'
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
