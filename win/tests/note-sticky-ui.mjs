import assert from 'node:assert/strict'
import path from 'node:path'
import {chromium} from 'playwright'
import {createServer} from 'vite'
import {plannerFixture} from '../../tests/fixtures.mjs'
import {captureOptions} from '../electron/floating-capture.mjs'
import {floatingItems} from '../electron/floating-items.mjs'
import {projectFloatingWindows} from '@nextspace/core/widgets.mjs'
import {floatingWindowConfig} from '@nextspace/core/floating-windows.mjs'

const server=await createServer({configFile:path.resolve(import.meta.dirname,'../vite.config.ts'),server:{host:'127.0.0.1',port:0,strictPort:false},logLevel:'error'})
const state=plannerFixture(), original=state.records.find(r=>r.kind==='note')
original.body='A **fictional sticky** for this test.'
state.workspace.properties[original.id]={noteColor:'#347a58'}
original.readonly=false
original.etag='"fixture-v1"'
state.connection.connected=true
const data=id=>({record:floatingItems(state,[id])[0],appearance:{mode:'dark'},pinned:true,glass:true})
const note=data(original.id)
note.record.editable=true
let browser
try {
  await server.listen()
  const url='http://127.0.0.1:'+server.httpServer.address().port
  browser=await chromium.launch({channel:'msedge',headless:true})
  const page=await browser.newPage()
  page.setDefaultTimeout(5000)
  const errors=[]
  page.on('pageerror',err=>errors.push(err.message))
  await page.addInitScript(payload=>{
    let update,closing,detail={id:payload.record.id,title:payload.record.title,content:payload.record.body,category:'Design',etag:payload.record.etag,readonly:false}
    window.itemActions=[]
    window.itemWindow={
      subscribe:fn=>{update=fn;return ()=>{}},read:async()=>payload,readNote:async()=>detail,
      readNoteTags:async()=>[{id:'12',title:'Review'}],onCloseRequested:fn=>{closing=fn;return ()=>{}},
      saveNote:async draft=>{window.itemActions.push(['save',draft]);detail={...detail,...draft,etag:'"v2"'};return detail},
      saveDescription:async draft=>window.itemActions.push(['description',draft]),
      completeTask:async draft=>window.itemActions.push(['complete',draft]),close:async()=>window.itemActions.push(['close']),
    }
    window.publishItem=value=>update(value)
    window.closeSticky=()=>closing()
  },note)
  await page.goto(url+'/item.html')
  const text=page.getByRole('textbox',{name:'Note text formatted text'})
  await text.waitFor()
  assert.equal(await text.innerText(),'A fictional sticky for this test.')
  assert.equal(await text.locator('strong').innerText(),'fictional sticky')
  assert.equal(await page.locator('.note').evaluate(node=>getComputedStyle(node).getPropertyValue('--item').trim()),'#347a58')
  await page.getByText('Review',{exact:true}).waitFor()
  await text.fill('A new draft that survives publication.')
  await page.evaluate(value=>window.publishItem(value),{...note,record:{...note.record,etag:'"server-v2"'}})
  await text.press('Control+Enter')
  await page.waitForFunction(()=>window.itemActions.length===1)
  const write=await page.evaluate(()=>window.itemActions[0][1])
  assert.equal(write.etag,original.etag)
  assert.equal(write.content.replaceAll('**',''),'A new draft that survives publication.')
  await page.evaluate(()=>window.closeSticky())
  await page.waitForFunction(()=>window.itemActions.at(-1)?.[0]==='close')
  for (const kind of ['card','event','task']) {
    const record=state.records.find(r=>r.kind===kind)
    const current=data(record.id)
    if(kind==='card'){current.record.descriptionEditable=true;current.record.etag='"card-v1"';current.record.body='- **Review**'}
    await page.evaluate(value=>window.publishItem(value),current)
    await page.locator('.detail-'+kind).getByRole('heading',{name:record.title,exact:true}).waitFor()
    assert.equal(await page.locator('.sticky').count(),0)
    if(kind==='card'){
      await page.locator('.item-description strong').filter({hasText:'Review'}).waitFor()
      await page.getByRole('button',{name:'Edit',exact:true}).click()
      await page.getByRole('textbox',{name:'Description formatted text'}).fill('Updated description')
      await page.getByRole('button',{name:'Save',exact:true}).click()
      assert.equal((await page.evaluate(()=>window.itemActions.at(-1)))[1].baseDescription,'- **Review**')
    }
  }
  await page.evaluate(value=>window.publishItem({...value,record:null}),note)
  await page.getByText('This item is unavailable.').waitFor()
  assert.equal(await page.getByText(original.body).count(),0)
  const config=floatingWindowConfig({title:'Workspace notes',scopeId:'all',page:'notes'},'fixture')
  const [view]=projectFloatingWindows(state,[config],{accountKey:'fixture',now:Date.now(),locale:'en-GB',timeZone:'UTC'})
  await page.addInitScript(payload=>{
    window.intents=[]
    window.floatingView={read:async()=>payload,subscribe:()=>()=>{},captureOptions:()=>payload.capture,captureTags:async()=>[],captureSave:async(_g,draft)=>{window.intents.push(draft.title);return {queued:true}},openSticky:async id=>window.intents.push(id)}
  },{windowId:'fixture',config,view,glass:true,appearance:{mode:'dark'},capture:captureOptions(state,{config,options:{accountKey:'fixture',now:Date.now(),locale:'en-GB',timeZone:'UTC'}})})
  await page.goto(url+'/floating.html')
  await page.locator('.notes-list .excerpt .bold').filter({hasText:'fictional sticky'}).waitFor()
  const tile=page.locator('.notes-list .item').filter({hasText:original.title})
  const fill=await tile.evaluate(node=>{const style=getComputedStyle(node);const ctx=document.createElement('canvas').getContext('2d');ctx.fillStyle=style.backgroundColor;ctx.fillRect(0,0,1,1);return ctx.getImageData(0,0,1,1).data[3]})
  assert.equal(fill,255)
  await page.getByRole('button',{name:'Quick note'}).click()
  const composer=page.getByRole('dialog',{name:'Create an item'})
  await composer.getByLabel('Title',{exact:true}).fill('Fixture capture')
  await composer.getByRole('button',{name:'Create note',exact:true}).click()
  await composer.waitFor({state:'hidden'})
  await page.getByRole('button').filter({hasText:original.title}).click()
  assert.deepEqual(await page.evaluate(()=>window.intents),['Fixture capture',original.id])
  assert.deepEqual(errors,[])
  console.log('Passed Windows Notes collection, quick capture and sticky editing, guarded draft version, close, access revocation and typed task/event/card rendering.')
} finally {await browser?.close();await server.close()}
