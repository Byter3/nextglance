import test from 'node:test'
import assert from 'node:assert/strict'
import {performance} from 'node:perf_hooks'
import {createWorkerSnapshot,publicSnapshot} from '../src/foundation.mjs'

test('public state projection handles thousands of source records without copying their private archive', t => {
  const sources = [['tasks', 2000], ['calendar', 160], ['deck', 40], ['notes', 60], ['collectives', 80]]
  const records = sources.flatMap(([source, count]) => Array.from({length: count}, (_, i) => ({
    id: `${source}:${i}`, source, kind: source === 'notes' ? 'note' : 'task', title: `Fixture ${i}`,
    body: 'Fixture description '.repeat(20), tags: ['Fixture'],
    remote: {raw: 'X'.repeat(4096), etag: `etag-${i}`, href: `/${i}`},
    identity: {source, key: `${i}`, locator: `/${i}`, aliases: [`prior-${i}`]},
  })))
  const state = {records, collections: [], statuses: sources.map(([source]) => ({source, state: 'connected'}))}
  const baseline = () => {
    const copy = structuredClone(state)
    for (const record of copy.records) {
      delete record.remote
      if (record.source === 'tasks' || record.source === 'deck') {
        record.identity = {source: record.source, key: record.identity.key}
      } else {
        delete record.identity
      }
    }
    return copy
  }
  const measure = work => { work(); const times = []; for (let i = 0; i < 20; i++) { const start = performance.now(); work(); times.push(performance.now() - start) } return times.sort((a, b) => a - b)[10] }
  const before = measure(baseline), after = measure(() => publicSnapshot(state))
  assert.equal(publicSnapshot(state).records.length, 2340)
  assert.deepEqual(publicSnapshot(state), baseline())
  // Timing is diagnostic, never a flaky pass/fail threshold or a device-FPS claim.
  t.diagnostic(`2340 synthetic records, 4 KiB private raw each: desktop median full clone ${before.toFixed(2)} ms; public projection ${after.toFixed(2)} ms`)
})

test('9950-row worker status projections reuse detached source arrays until authority or data changes', t => {
  const base = {connection:{serverUrl:'https://example.test',username:'fixture'},metadata:{ready:true,privateMarker:'discarded'},
    workspace:{identities:[{id:'one',key:'fixture-one'}]},recordIdAliases:{old:'one'},
    nativeWriteSources:['tasks','deck'], statuses:[{source:'tasks',state:'connected'}], collections:[
      {id:'list',source:'tasks',title:'Fixture list',readonly:false,remote:{privateMarker:'discarded'}},
      {id:'board',source:'deck',title:'Fixture board',readonly:false},
    ],records:Array.from({length:9950},(_,i)=>({id:`task-${i}`,collectionId:'list',source:'tasks',kind:'task',title:`Fictional task ${i}`,
      tags:['Example'],body:'Fictional task description. '.repeat(18),readonly:false,
      identity:{source:'tasks',key:`task-key-${i}`,locator:`private-${i}`},remote:{raw:'private raw '.repeat(342)}}))}
  const projector=createWorkerSnapshot(),first=projector(base)
  const status={...base,nativeWriteSources:['deck','tasks'],statuses:[{source:'tasks',state:'error',message:'Fictional timeout'}]}
  const next=projector(status)
  assert.equal(next.records,first.records)
  assert.equal(next.collections,first.collections)
  assert.equal(next.workspace,first.workspace)
  assert.equal(next.recordIdAliases,first.recordIdAliases)
  assert.notEqual(next.workspace,base.workspace)
  assert.notEqual(next.recordIdAliases,base.recordIdAliases)
  assert.notEqual(next.statuses,status.statuses)
  assert.deepEqual(next,publicSnapshot(status))
  assert.notEqual(first.records[0].tags,base.records[0].tags)
  assert.equal(first.records[0].remote,undefined)
  const caller=structuredClone(next)
  caller.records[0].tags.push('Caller edit')
  assert.deepEqual(projector(status).records[0].tags,['Example'])

  const measure=work=>{work();const samples=[];for(let i=0;i<15;i++){const started=performance.now();work();samples.push(performance.now()-started)}return samples.sort((a,b)=>a-b)[7]}
  const regularMs=measure(()=>publicSnapshot(status)),workerMs=measure(()=>projector(status))
  t.diagnostic(JSON.stringify({records:9950,scenario:'status-only projection',regularMs,workerMs}))

  const lost=projector({...status,nativeWriteSources:['deck']})
  assert.notEqual(lost.records,next.records)
  assert.equal(lost.records[0].readonly,true)
  assert.equal(lost.collections[0].readonly,true)
  const readonly=projector({...status,collections:[{...base.collections[0],readonly:true},base.collections[1]]})
  assert.equal(readonly.records[0].readonly,true)
  const allowed=projector(status)
  const changed=projector({...status,records:[{...base.records[0],title:'Updated fictional task'},...base.records.slice(1)]})
  assert.equal(changed.records[0].title,'Updated fictional task')
  assert.equal(changed.collections,allowed.collections)
  const otherAccount=projector({...status,connection:{...status.connection,username:'another-fixture'}})
  assert.notEqual(otherAccount.collections,changed.collections)
  assert.notEqual(otherAccount.workspace,changed.workspace)
  const replacement=projector({...status,workspace:{identities:[]},recordIdAliases:{}})
  assert.deepEqual(replacement.workspace,{identities:[]})
  assert.deepEqual(replacement.recordIdAliases,{})
})
