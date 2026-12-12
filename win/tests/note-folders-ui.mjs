import assert from 'node:assert/strict'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import path from 'node:path'
import {tmpdir} from 'node:os'
import {randomUUID} from 'node:crypto'
import {chromium} from 'playwright'
import {createServer} from 'vite'
import {plannerFixture} from '../../tests/fixtures.mjs'
import {FloatingLibrary} from '../electron/floating-library.mjs'
import {captureOptions,checkedCapture} from '../electron/floating-capture.mjs'
import {projectFloatingWindows,validateWidgetIntent} from '@nextspace/core/widgets.mjs'
import {floatingWindowConfig} from '@nextspace/core/floating-windows.mjs'

const options={accountKey:'fixture-account',now:Date.UTC(2026,6,6),locale:'en-GB',timeZone:'UTC'}
const state=plannerFixture(), nested='Studio/Design', scoped=['root','design','deep']
state.collections=state.collections.filter(c=>c.source!=='notes')
state.records=state.records.filter(r=>r.kind!=='note')
for(const [id,folder,title] of [['root','','Memo'],['design',nested,'Artwork'],['deep',nested+'/Approved','Colour script'],['private','Other','Hidden note']]){
  state.collections.push({id,source:'notes',title:folder||'Uncategorized (default)',remote:{category:folder}})
  state.records.push({id:'note-'+id,source:'notes',kind:'note',title,body:'Fixture text',collectionId:id,collectionTitle:folder,remote:{category:folder}})
}
for(let n=0;n<405;n++)state.records.push({...state.records.find(r=>r.id==='note-root'),id:'extra-'+n,title:'A memo '+n,updatedAt:'2026-07-07'})
const directory=await mkdtemp(path.join(tmpdir(),'nextglance-notes-'))
const ports={newId:randomUUID,writeJson:(filename,settings)=>writeFile(filename,JSON.stringify(settings))}
const source=()=>new FloatingLibrary(directory,ports)
let library=source()
const id=await library.create({title:'Workspace notes',scopeId:'all',page:'notes',options:{sourceMode:'selected',collectionIds:scoped}})
const payload=()=>{
  const definition=library.windows[0], config=floatingWindowConfig(definition,options.accountKey,definition.generation)
  const [view]=projectFloatingWindows(state,[config],options)
  return {windowId:id,config,view,glass:true,pinned:true,appearance:{mode:'dark'}}
}
const server=await createServer({configFile:path.resolve(import.meta.dirname,'../vite.config.ts'),server:{host:'127.0.0.1',port:0},logLevel:'error'})
let browser
try {
  await server.listen()
  const url='http://127.0.0.1:'+server.httpServer.address().port
  browser=await chromium.launch({channel:'msedge',headless:true})
  const page=await browser.newPage()
  const errors=[];page.on('pageerror',error=>errors.push(error.message))
  await page.exposeFunction('folderPayload',payload)
  await page.exposeFunction('browseFolder',async(folder,generation)=>{
    await library.setNoteFolder(id,generation,folder??undefined)
    return payload()
  })
  let opened,captured
  await page.exposeFunction('openNote',recordId=>{
    const {config}=payload()
    const result=validateWidgetIntent({widgetId:1,accountKey:options.accountKey,generation:config.generation,action:'item',recordId},config,state,options)
    assert.equal(result.ok,true)
    opened=recordId
  })
  await page.exposeFunction('openCapture',(kind,generation)=>{
    assert.equal(kind,'note');assert.equal(generation,payload().config.generation)
    captured=captureOptions(state,{config:payload().config,options})
  })
  await page.addInitScript(()=>{
    let publish
    window.floatingView={read:window.folderPayload,subscribe:fn=>{publish=fn;return ()=>{}},
      setNoteFolder:async(folder,generation)=>publish(await window.browseFolder(folder??null,generation)),
      openSticky:window.openNote,openCapture:window.openCapture,previewNotes:async()=>{}}
  })
  await page.goto(url+'/floating.html')
  const select=page.getByRole('combobox',{name:'Notes folder'})
  await select.waitFor()
  assert.deepEqual(await select.locator('option').allTextContents(),['All notes','Notes root','Studio','Studio/Design','Studio/Design/Approved'])
  assert.equal(await page.locator('.notes-list .item').count(),400)
  await select.selectOption({label:'Studio'})
  await page.getByText('No notes match this widget.').waitFor()
  assert.equal(await page.locator('.notes-list .item').count(),0)
  await select.selectOption({label:nested})
  const tile=page.locator('.notes-list .item')
  await tile.filter({hasText:'Artwork'}).waitFor()
  assert.equal(await tile.count(),1)
  await tile.click();assert.equal(opened,'note-design')
  await page.getByRole('button',{name:'Quick note'}).click()
  assert.equal(captured.destinations.note,'design')
  const composer=await browser.newPage()
  await composer.addInitScript(options=>{
    window.captureWindow={read:async()=>({kind:'note',generation:options.generation,appearance:{mode:'dark'}}),onCloseRequested:()=>()=>{},
      captureOptions:async()=>options,captureTags:async()=>[],captureSave:async(_g,draft)=>{window.savedDraft=draft;return {queued:false}},close:async()=>{}}
  },captured)
  await composer.goto(url+'/capture.html')
  assert.equal(await composer.getByLabel('Folder',{exact:true}).inputValue(),'design')
  await composer.getByLabel('Title',{exact:true}).fill('Layout draft')
  await composer.getByRole('button',{name:'Create note',exact:true}).click()
  const draft=await composer.waitForFunction(()=>window.savedDraft).then(h=>h.jsonValue())
  assert.equal(draft.category,nested);assert.equal(checkedCapture(draft,captured).method,'createNote')
  assert.throws(()=>checkedCapture({...draft,category:'Other',collectionId:'private'},captured))
  await assert.rejects(library.setNoteFolder(id,1,'Other'))
  library=source();await library.ready
  await page.reload();await select.waitFor()
  assert.equal(await select.inputValue(),JSON.stringify(nested))
  await select.selectOption({label:'Notes root'})
  await tile.filter({hasText:'A memo'}).first().waitFor()
  assert.equal(await page.getByText('Artwork',{exact:true}).count(),0)
  await select.selectOption({label:'All notes'})
  await page.waitForFunction(()=>window.folderPayload().then(p=>p.config.noteFolder===undefined))
  assert.deepEqual(errors,[])
  console.log('Passed Notes folder browse, nested and empty parent, root and all, exact rows before truncation, scoped item navigation, quick-create form, revision guard and persisted reload.')
} finally {
  await browser?.close();await server.close()
  assert.ok(path.resolve(directory).startsWith(path.resolve(tmpdir())+path.sep))
  await rm(directory,{force:true,recursive:true})
}
