import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import path from 'node:path'
import {tmpdir} from 'node:os'
import {atomicWriteJson} from '@nextspace/nextcloud-node/workspace.mjs'
import {floatingWindowConfig} from '@nextspace/core/floating-windows.mjs'
import {plannerFixture} from '../../tests/fixtures.mjs'
import {floatingChanges,floatingNeedsContent} from '../electron/floating-changes.mjs'
import {readPriorityHours,savePriorityHours} from '../electron/priority-preferences.mjs'
import {floatingItems} from '../electron/floating-items.mjs'
import {FloatingWorker} from '../electron/floating-worker.mjs'

test('Windows restores the personal urgency window from its own account directory',async()=>{
  const first=await mkdtemp(path.join(tmpdir(),'nextglance-priority-'))
  const second=await mkdtemp(path.join(tmpdir(),'nextglance-priority-'))
  try {
    assert.equal(await readPriorityHours(first),48)
    await savePriorityHours(first,1.5,atomicWriteJson)
    assert.equal(await readPriorityHours(first),1.5)
    assert.equal(await readPriorityHours(second),48)
    await assert.rejects(savePriorityHours(first,-1,atomicWriteJson),/valid urgency window/)
    assert.equal(await readPriorityHours(first),1.5)
    await writeFile(path.join(first,'priority-window.json'),'invalid')
    assert.equal(await readPriorityHours(first),48)
  } finally {await Promise.all([first,second].map(directory=>rm(directory,{recursive:true,force:true})))}
})

test('floating pages and a single popout use their own marker choice and the same inclusive deadline',async()=>{
  const now=Date.parse('2026-03-10T12:00:00Z')
  const state=plannerFixture(new Date(now))
  const task=state.records.find(row=>row.id==='task-today')
  task.due='2026-03-10T15:00:00Z'
  task.priority=2
  state.priorityUrgencyHours=2
  const worker=new FloatingWorker()
  const options={accountKey:'fixture',now,timeZone:'UTC',locale:'en',itemIds:[task.id],itemShowQuadrants:{[task.id]:true}}
  const windows=['list','timeline','board','calendar'].map(page=>floatingWindowConfig({title:page,scopeId:'all',page,
    options:{showPriorityQuadrant:true,kinds:['task','card','event'],dateRange:'week'}},options.accountKey))
  const plain=floatingWindowConfig({title:'Simple list',scopeId:'all',page:'list'},options.accountKey)
  const marker=(view)=>view.rows.find(row=>row.recordId===task.id)?.priorityMarker
  try {
    const first=await worker.run(state,[...windows,plain],options,undefined,'project',1)
    assert.equal(first.items[0].priorityMarker.label,'Important')
    assert.equal(first.items[0].nextPriorityChangeAt,now+3600000)
    for (const [i,view] of first.pages.slice(0,windows.length).entries()) {
      assert.equal(marker(view)?.label,'Important',windows[i].page)
      assert.ok(view.nextPriorityChangeAt<=now+3600000)
    }
    assert.deepEqual(marker(first.pages.at(-1)),{label:'High Priority'})
    assert.equal(first.pages.at(-1).nextPriorityChangeAt,undefined)
    const next=await worker.run(state,windows,{...options,now:now+3600000,itemShowQuadrants:{}},undefined,'project',1)
    for(const view of next.pages)assert.equal(marker(view)?.label,'Focus now')
    assert.deepEqual(next.items[0].priorityMarker,{label:'High Priority'})
  } finally {worker.close()}
})

test('a pinned card becomes the last outstanding prerequisite when a separate task finishes',()=>{
  const state=plannerFixture()
  const [cardId,siblingId,dependentId]=['card-mine','task-today','task-personal']
  state.workspace.relations=[{id:'one',type:'depends_on',fromId:dependentId,toId:cardId},
    {id:'two',type:'depends_on',fromId:dependentId,toId:siblingId}]
  const record=floatingItems(state,[cardId])[0]
  assert.deepEqual(record.dependencies.map(link=>[link.id,link.label]),[[dependentId,'Needed by']])
  const updated=structuredClone(state)
  updated.records.find(row=>row.id===siblingId).completed=true
  assert.equal(floatingNeedsContent(floatingChanges(state,updated),{item:true,recordId:cardId,data:{record}}),true)
  assert.deepEqual(floatingItems(updated,[cardId])[0].dependencies.map(link=>link.label),['Unblocks'])
})
