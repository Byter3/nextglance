import assert from 'node:assert/strict'
import path from 'node:path'
import {chromium} from 'playwright'
import {createServer,preview} from 'vite'
import {plannerFixture} from './fixtures.mjs'

const configFile=path.resolve(import.meta.dirname,'../win/vite.config.ts')
const local={host:'127.0.0.1',port:0,strictPort:false}
const packaged=process.argv.includes('--packaged')
const server=packaged?await preview({configFile,preview:local}):await createServer({configFile,server:local,logLevel:'error'})
let browser
try {
  if(!packaged)await server.listen()
  browser=await chromium.launch({channel:'msedge',headless:true})
  const page=await browser.newPage({viewport:{width:1540,height:960},timezoneId:'America/New_York'})
  const now=new Date('2026-03-05T16:00:00Z')
  await page.clock.setFixedTime(now)
  const fixture=plannerFixture(now)
  const task=fixture.records.find(record=>record.kind==='task' && !record.completed)
  const today='2026-03-05'
  fixture.records=Array.from({length:135},(_,i)=>({...task,id:'deadline-'+i,title:'Deadline '+i,due:today}))
  fixture.records.push({...task,id:'draft',title:'Prepare draft',due:undefined,start:today})
  fixture.workspace.planner={...fixture.workspace.planner,view:'list',scopeId:'all',assignment:'all'}
  await page.addInitScript(state=>{
    window.workspaceApi={getState:async()=>structuredClone(state),saveWorkspace:async workspace=>({workspace,revision:++state.revision,storage:state.storage})}
  },fixture)
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port)
  await page.getByRole('tab',{name:'List',exact:true}).click()
  const list=page.getByRole('region',{name:'Items list'})
  const fold=list.getByRole('button',{name:'Today 135',exact:true})
  await fold.waitFor()
  assert.equal(await list.locator('.list-table-row').count(),120)
  await fold.click()
  assert.equal(await fold.getAttribute('aria-expanded'),'false')
  assert.equal(await list.locator('.list-table-row').count(),1)
  await list.getByRole('button',{name:/Prepare draft/}).waitFor()
  await list.getByRole('button',{name:'Not scheduled 1',exact:true}).click()
  assert.equal(await list.locator('.list-table-row').count(),0)
  await fold.click()
  await list.getByRole('button',{name:/Show 120 more/}).click()
  assert.equal(await list.locator('.list-table-row').count(),135)
  await page.getByRole('combobox',{name:'List grouping'}).selectOption('none')
  assert.equal(await list.locator('.list-group-heading').count(),0)
  await page.getByRole('combobox',{name:'List grouping'}).selectOption('due')
  await page.setViewportSize({width:412,height:860})
  await fold.click()
  await list.getByRole('button',{name:'Not scheduled 1',exact:true}).click()
  await list.getByRole('button',{name:/Prepare draft/}).click()
  await page.getByRole('complementary',{name:'Item details'}).waitFor()
  console.log('Passed grouped and flat Lists, due vs start, collapse, pagination, and opening an item at phone width.')
} finally {
  await browser?.close()
  if(packaged)await new Promise(resolve=>server.httpServer.close(resolve))
  else await server.close()
}
