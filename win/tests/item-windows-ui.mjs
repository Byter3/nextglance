/** Test the real Windows session lifecycle with a private, offline account. */
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,readFile,rm} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {once} from 'node:events'
import path from 'node:path'
import {_electron as electron} from 'playwright'
import {createServer} from 'vite'
import {WorkspaceStore,accountScope,atomicWriteJson} from '@nextspace/nextcloud-node/workspace.mjs'
import {plannerFixture} from '../../tests/fixtures.mjs'

const root=path.resolve(import.meta.dirname,'../..'), runtime=path.join(root,'.runtime')
await mkdir(runtime,{recursive:true})
const profile=await mkdtemp(path.join(runtime,'item-window-test-'))
const fixture=plannerFixture()
fixture.workspace.planner.scopeId='space-work'
const username='fixture-user',serverUrl='https://item-window.example.invalid',scope=accountScope(serverUrl,username)
fixture.records.push({id:'guide',source:'collectives',kind:'page',title:'Studio guide',body:'Shared directions',collectionId:'studio'})
fixture.collections.push({id:'studio',source:'collectives',title:'Studio'})
const cardTitle='Edit the opening sequence', taskTitle='Prepare review notes'
const card=fixture.records.find(row=>row.title===cardTitle),task=fixture.records.find(row=>row.title===taskTitle)
card.identity={source:'deck',key:'example-board-card'}
fixture.workspace.properties[task.id]={subtaskParentKey:'example-board-card'}
await WorkspaceStore.open({dataDir:profile,scope,initialState:fixture})
await atomicWriteJson(path.join(profile,'active-account.json'),{schemaVersion:1,scope,serverUrl,username})
const sessionFile=path.join(profile,'workspaces',scope,'open-item-windows.json')
const env={...process.env,NEXTSPACE_DATA_DIR:profile}, require=createRequire(import.meta.url)
delete env.ELECTRON_RUN_AS_NODE
delete env.NEXTSPACE_DEV_URL
let app,server,main
const packaged=process.argv.includes('--packaged'), errors=[]
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))
async function launch() {
  app=await electron.launch({executablePath:packaged?path.join(root,'win/release/win-unpacked/NextGlance.exe'):require('electron'),
    args:packaged?[]:[path.join(root,'win')],cwd:root,env})
  const first=await app.firstWindow()
  main=first.url().includes('item.html')?app.windows().find(page=>!page.url().includes('item.html')):first
  if(!main)main=await app.waitForEvent('window',{predicate:page=>!page.url().includes('item.html')})
  await main.waitForFunction(()=>typeof window.workspaceApi?.openItemWindow==='function')
  main.on('pageerror',err=>errors.push(err.message))
}
async function panelFor(title) {
  for(let i=0;i<150;i++){
    for (const page of app.windows().filter(page=>page.url().includes('item.html'))) {
      if((await page.locator('.headline>h1,.sticky>h1').allTextContents()).includes(title))return page
    }
    await pause(80)
  }
  throw Error('Item window did not appear: '+title)
}
try {
  if(!packaged){
    server=await createServer({configFile:path.join(root,'win/vite.config.ts'),server:{host:'127.0.0.1',port:5188,strictPort:false},logLevel:'error'})
    await server.listen();env.NEXTSPACE_DEV_URL='http://127.0.0.1:'+server.httpServer.address().port+'/'
  }
  await launch()
  const snapshot=await main.evaluate(()=>window.workspaceApi.getState())
  const account=JSON.stringify([snapshot.connection.serverUrl,snapshot.connection.username])
  assert.ok(!snapshot.workspace.spaces.find(row=>row.id==='space-work').collectionIds.includes('notes'))
  const records=['card','task','event','note','page'].map(kind=>{
    const record=snapshot.records.find(row=>row.kind===kind && (kind!=='task'||row.title===taskTitle))
    assert.ok(record);return record
  })
  await main.keyboard.press('Escape')
  for(const record of records) {
    await main.evaluate(([id,account,scope])=>window.workspaceApi.openItemWindow(id,account,scope),[record.id,account,record.kind==='card'?'space-work':undefined])
    const page=await panelFor(record.title)
    assert.equal(await page.evaluate(()=>typeof window.workspaceApi),'undefined')
    assert.equal(await page.evaluate(()=>typeof window.require),'undefined')
    page.on('pageerror',err=>errors.push(err.message))
  }
  const cardPanel=await panelFor(cardTitle)
  const [composer]=await Promise.all([
    app.waitForEvent('window'),
    cardPanel.getByRole('button',{name:'New item',exact:true}).click(),
  ])
  await composer.waitForURL('**/capture.html')
  const form=composer.getByRole('dialog',{name:'Create an item'})
  await form.waitFor()
  assert.equal(await composer.evaluate(()=>typeof window.workspaceApi),'undefined')
  await Promise.all([composer.waitForEvent('close'),form.getByRole('button',{name:'Cancel',exact:true}).click()])
  assert.equal(cardPanel.isClosed(),false)
  assert.equal(await cardPanel.getByRole('region',{name:'Subtasks'}).getByRole('button').count(),1)
  await cardPanel.getByRole('button',{name:taskTitle}).click()
  const inspector=main.getByRole('complementary',{name:'Item details'})
  await inspector.getByText(taskTitle,{exact:true}).first().waitFor({timeout:8000})
  await inspector.getByRole('button',{name:'Pop out item'}).click()
  assert.equal(app.windows().length,6)
  // A manually closed item is forgotten; restored windows retain the current pin and geometry.
  const closed=await panelFor('Studio guide')
  await closed.getByRole('button',{name:'Close item window'}).click()
  await cardPanel.getByRole('button',{name:'Unpin window'}).click()
  await cardPanel.getByRole('button',{name:'Pin window on top'}).waitFor()
  await app.evaluate(({BrowserWindow},title)=>BrowserWindow.getAllWindows().find(w=>w.title===title+' — NextGlance'||w.title===title).setBounds({x:58,y:71,width:490,height:380}),cardTitle)
  const readSession=async()=>JSON.parse(await readFile(sessionFile,'utf8')).windows
  for(let i=0;i<50 && (await readSession()).length!==4;i++)await pause(60)
  assert.equal((await readSession()).length,4)
  assert.ok((await readSession()).every(row=>Object.keys(row).every(key=>['id','bounds','pinned','scopeId'].includes(key))))
  assert.equal((await readSession()).find(row=>row.id===records.find(record=>record.kind==='card').id).scopeId,'space-work')
  assert.deepEqual(await main.evaluate(()=>window.workspaceApi.listFloatingWindows()),[])
  await app.close();app=undefined
  await launch()
  for (const record of records.filter(row=>row.kind!=='page'))await panelFor(record.title)
  assert.equal(app.windows().length,5)
  const reopened=await panelFor(cardTitle)
  await reopened.getByRole('button',{name:'Pin window on top'}).waitFor()
  const bounds=await app.evaluate(({BrowserWindow},title)=>BrowserWindow.getAllWindows().find(w=>w.title===title+' — NextGlance'||w.title===title).getBounds(),cardTitle)
  assert.equal(bounds.width,490);assert.equal(bounds.height,380)
  const dir=path.join(runtime,'release54-windows-verification')
  await mkdir(dir,{recursive:true})
  await reopened.screenshot({path:path.join(dir,'card-item.png')})
  // Deliver Windows' shutdown callbacks to this fixture's child, then terminate
  // the fixture process without Electron's before-quit flush. Never log off the machine.
  await app.evaluate(({BrowserWindow},title)=>{
    const child=BrowserWindow.getAllWindows().find(w=>w.title===title+' — NextGlance'||w.title===title)
    child.emit('query-session-end',{});child.emit('session-end',{});child.close()
  },cardTitle)
  await pause(150)
  const childProcess=app.process()
  const exited=once(childProcess,'exit')
  assert.ok(childProcess.kill('SIGKILL'));await exited
  await app.close().catch(()=>{});app=undefined
  assert.equal((await readSession()).length,4)
  await launch()
  for (const record of records.filter(row=>row.kind!=='page'))await panelFor(record.title)
  assert.equal(app.windows().length,5)
  assert.deepEqual(errors,[])
  console.log('Verified five Windows item kinds, scoped subtasks, inspector action, deduplication, manual close, pin, geometry, Windows session callbacks, abrupt process exit and restore.')
} finally {
  await app?.close().catch(()=>{})
  await server?.close()
  assert.equal(path.dirname(path.resolve(profile)),runtime)
  await rm(profile,{recursive:true,force:true,maxRetries:3}).catch(()=>{})
}
