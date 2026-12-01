import assert from 'node:assert/strict'
import path from 'node:path'
import {chromium} from 'playwright'
import {createServer} from 'vite'
import {plannerFixture} from './fixtures.mjs'

const server=await createServer({configFile:path.resolve(import.meta.dirname,'../win/vite.config.ts'),server:{host:'127.0.0.1',port:0},logLevel:'error'})
let browser
try {
  await server.listen()
  browser=await chromium.launch({headless:true,channel:'msedge'})
  const origin='http://127.0.0.1:'+server.httpServer.address().port
  for (const width of [393,1440]) {
    const page=await browser.newPage({viewport:{width,height:850}})
    const initial=plannerFixture()
    initial.pendingNativeEdits=[
      {id:'edit-1',recordId:'card-mine',title:'Draft card',operation:'updateDescription',status:'review',message:'Review the saved description.'},
      {id:'edit-2',recordId:'task-undated',title:'Saved task',operation:'setTaskCompleted',status:'waiting'},
    ]
    await page.addInitScript(state=>{
      const read=async()=>structuredClone(state)
      window.workspaceApi={getState:read,refresh:read,syncWorkspace:read,
        retryNativeEdit:async({id})=>{
          state.pendingNativeEdits=state.pendingNativeEdits.filter(edit=>edit.id!==id)
          return read()
        }}
    },initial)
    await page.goto(origin)
    const cloud=page.getByRole('button',{name:/Sync status:/})
    const badge=cloud.locator('.cloud-upload-count')
    await badge.waitFor()
    assert.equal(await badge.textContent(),'2!')
    assert.match(await cloud.getAttribute('aria-label'),/2 edits saved on this device/)
    assert.equal(await page.getByRole('region',{name:'Pending uploads'}).count(),0)
    await cloud.click()
    const uploads=page.getByRole('region',{name:'Pending uploads'})
    await uploads.getByText('Review the saved description.').waitFor()
    assert.ok(await uploads.getByText('Needs review',{exact:false}).isVisible())
    await uploads.locator('.native-pending-row').filter({hasText:'Draft card'}).getByRole('button',{name:'Check and retry'}).click()
    await uploads.getByRole('heading',{name:'1 edit saved on this device',exact:true}).waitFor()
    assert.equal(await badge.textContent(),'1!')
    await uploads.getByRole('button',{name:'Check and retry'}).click()
    await badge.waitFor({state:'detached'})
    await uploads.waitFor({state:'detached'})
    await page.close()
  }
  console.log('Pending upload count, popup, review text, retry and empty state passed at phone and desktop widths.')
} finally {
  await browser?.close()
  await server.close()
}
