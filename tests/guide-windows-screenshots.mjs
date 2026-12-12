/** Capture the production Electron windows with a disposable, offline account. */
import assert from 'node:assert/strict'
import {copyFile, mkdir, mkdtemp, rm} from 'node:fs/promises'
import {createRequire} from 'node:module'
import path from 'node:path'
import {_electron as electron} from 'playwright'
import {createServer} from 'vite'
import {WorkspaceStore, accountScope, atomicWriteJson} from '@nextspace/nextcloud-node/workspace.mjs'
import {plannerFixture} from './fixtures.mjs'

const root = path.resolve(import.meta.dirname, '..')
const output = path.join(root, 'docs/images/windows')
const runtime = path.join(root, '.runtime')
await mkdir(runtime, {recursive:true})
const temporary = await mkdtemp(path.join(runtime, 'guide-demo-'))
const account = path.join(temporary, 'account')
const username = 'studio', serverUrl = 'https://studio.example.invalid'
const scope = accountScope(serverUrl, username)
const data = plannerFixture(new Date(2026, 5, 15, 9))
const card = data.records.find(record => record.id === 'card-mine')
card.identity = {source:'deck', key:'opening-sequence'}
card.body = 'Assemble the first cut for the studio review.'
for (const [id, title, done] of [
  ['task-today', 'Choose the opening shot', true],
  ['task-undated', 'Trim the first transition', false],
]) {
  const task = data.records.find(record => record.id === id)
  Object.assign(task, {title, completed:done, status:done?'COMPLETED':'NEEDS-ACTION'})
  delete task.due
  data.workspace.properties[id] = {subtaskParentKey:'opening-sequence'}
}
delete card.due
data.workspace.appearance.mode = 'light'
const folder = 'Studio/Review'
data.records = data.records.filter(record => record.kind !== 'note')
const notes = data.collections.find(collection => collection.source === 'notes')
Object.assign(notes, {title:folder, remote:{category:folder}})
for (const [id, title, body, color] of [
  ['screening', 'Screening notes', 'Keep the **wide shot** through the first beat.', '#af743a'],
  ['sound', 'Sound pass', 'Bring up the room tone before the cut.', '#507c75'],
  ['handoff', 'Review handoff', 'Send the reference still with the next cut.', '#786393'],
]) {
  data.records.push({id, title, body, noteExcerpt:body, noteExcerptFormat:'markdown', kind:'note', source:'notes',
    collectionId:notes.id, collectionTitle:folder, remote:{category:folder}, etag:'"1"', updatedAt:'2026-06-15T09:00:00Z'})
  data.workspace.properties[id] = {noteColor:color}
}
data.workspace.relations = data.workspace.relations.filter(link => link.toId !== 'note-brief')

let app, server
try {
  await WorkspaceStore.open({dataDir:account, scope, initialState:data})
  await atomicWriteJson(path.join(account,'active-account.json'), {schemaVersion:1,scope,username,serverUrl})
  server = await createServer({configFile:path.join(root,'win/vite.config.ts'), cacheDir:path.join(temporary,'vite'), server:{host:'127.0.0.1',port:0,strictPort:false,hmr:false,watch:null}, logLevel:'error'})
  await server.listen()
  const env = {...process.env, NEXTSPACE_TEST_MODE:'1', NEXTSPACE_DATA_DIR:account, NEXTSPACE_DEV_URL:'http://127.0.0.1:'+server.httpServer.address().port}
  delete env.ELECTRON_RUN_AS_NODE
  const appPath = path.join(root,'win')
  app = await electron.launch({executablePath:createRequire(import.meta.url)('electron'),
    args:[appPath,'--user-data-dir='+path.join(temporary,'chromium')],cwd:root,env})
  const main = await app.firstWindow()
  main.context().setDefaultTimeout(12000)
  await main.waitForFunction(()=>window.workspaceApi)
  const state = await main.evaluate(()=>window.workspaceApi.getState())
  assert.equal(state.connection.serverUrl,serverUrl)
  assert.equal(state.connection.connected,false)
  const profilePaths = await app.evaluate(({app})=>['userData','sessionData'].map(key=>app.getPath(key)))
  for (const profile of profilePaths) assert.equal(path.resolve(profile),account)
  assert.ok(path.resolve(state.storage.localPath).startsWith(account+path.sep))
  const savedCard = state.records.find(record=>record.title===card.title)
  const [item] = await Promise.all([
    app.waitForEvent('window'),
    main.evaluate(([id,key])=>window.workspaceApi.openItemWindow(id,key,'space-work'),[savedCard.id,JSON.stringify([serverUrl,username])]),
  ])
  await item.getByText('Choose the opening shot',{exact:true}).waitFor()
  await item.getByText('Trim the first transition',{exact:true}).waitFor()
  async function capture(page, file, width, height, rows, expectedCount) {
    const handle = await app.browserWindow(page)
    await handle.evaluate((win,[w,h])=>win.setContentSize(w,h),[width,height])
    await page.evaluate(()=>document.fonts.ready)
    await page.waitForFunction(({rows,expectedCount})=>{
      const items = [...document.querySelectorAll(rows)]
      return items.length===expectedCount && items.every(item=>{
        const bounds = item.getBoundingClientRect()
        return bounds.height>0 && bounds.top>=0 && bounds.bottom<=innerHeight-4
      })
    },{rows,expectedCount})
    await page.screenshot({path:path.join(temporary,file),animations:'disabled',scale:'css'})
    console.log('Captured '+file)
  }
  await capture(item,'deck-card.png',470,580,'.subtask-list [data-task-id]',2)
  const [collection] = await Promise.all([
    app.waitForEvent('window'),
    main.evaluate(folder=>window.workspaceApi.createFloatingWindow({title:'Review notebook',scopeId:'all',
      page:'notes',options:{sourceMode:'selected',collectionIds:['notes'],noteFolder:folder,theme:'light',transparency:0}}),folder),
  ])
  await collection.getByRole('combobox',{name:'Notes folder'}).waitFor()
  assert.equal(await collection.getByRole('combobox',{name:'Notes folder'}).locator('option:checked').innerText(),folder)
  await collection.getByText('Screening notes',{exact:true}).waitFor()
  assert.equal(await collection.locator('.notes-list .item').count(),3)
  await capture(collection,'notes-folder.png',460,470,'.notes-list .item',3)
  await mkdir(output,{recursive:true})
  for (const file of ['deck-card.png','notes-folder.png']) {
    await copyFile(path.join(temporary,file),path.join(output,file))
  }
  console.log('Captured the Deck item and Notes collection from the Windows host.')
} finally {
  await app?.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(win=>win.destroy())).catch(()=>{})
  await app?.close()
  await server?.close()
  assert.equal(path.dirname(temporary),runtime)
  await rm(temporary,{recursive:true,force:true,maxRetries:4,retryDelay:150})
}
