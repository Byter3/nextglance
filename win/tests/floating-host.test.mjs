import assert from 'node:assert/strict'
import test from 'node:test'
import {EventEmitter} from 'node:events'
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {floatingAcrylicEnabled,installFloatingHost} from '../electron/floating-host.mjs'
import {visibleBounds,FloatingLibrary} from '../electron/floating-library.mjs'
import {FloatingWorker} from '../electron/floating-worker.mjs'
import {atomicWriteJson} from '@nextspace/nextcloud-node/workspace.mjs'
import {plannerFixture} from '../../tests/fixtures.mjs'

test('acrylic requires a supported Windows compositor and enabled transparency',()=>{
  assert.equal(floatingAcrylicEnabled(22621,32,{}),true)
  assert.equal(floatingAcrylicEnabled(22000,50,{}),false)
  assert.equal(floatingAcrylicEnabled(22621,0,{}),false)
  for(const property of ['inForcedColorsMode','shouldUseHighContrastColors','prefersReducedTransparency'])
    assert.equal(floatingAcrylicEnabled(26200,32,{[property]:true}),false)
})

test('work areas remap removed displays and constrain oversized bounds',()=>{
  assert.deepEqual(visibleBounds({x:2800,y:100,width:2400,height:1500},[{x:0,y:0,width:1280,height:750}]),{x:0,y:0,width:1280,height:750})
  const left={x:-1280,y:0,width:1280,height:800}
  const saved={x:-1199,y:30,width:420,height:340}
  assert.deepEqual(visibleBounds(saved,[{x:0,y:0,width:1920,height:1080},left]),saved)
})

test('invalid saved settings remain on disk when the manager rejects changes',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'nextglance-window-'))
  try{
    const file=path.join(dir,'floating-windows.json')
    await writeFile(file,'invalid')
    const lib=new FloatingLibrary(dir,{writeJson:atomicWriteJson,newId:()=>''})
    await assert.rejects(lib.ready,/preserved/)
    await assert.rejects(lib.create({title:'Example',scopeId:'all',page:'list'}),/preserved/)
    assert.equal(await readFile(file,'utf8'),'invalid')
  }finally{await rm(dir,{recursive:true,force:true})}
})

test('a saved 0.6.52 definition can adopt display settings without losing its geometry or identity',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'nextglance-window-'))
  const id='12345678-9123-4123-a123-123456789012'
  const bounds={x:22,y:90,width:610,height:450}
  const record={id,title:'Calendar',scopeId:'all',page:'calendar',open:false,pinned:false,bounds}
  try{
    await writeFile(path.join(dir,'floating-windows.json'),JSON.stringify({version:1,windows:[record]}))
    const load=()=>new FloatingLibrary(dir,{writeJson:atomicWriteJson,newId:()=>''})
    const library=load()
    await library.ready
    assert.deepEqual(library.windows,[{...record,generation:1}])
    await library.configure(id,{...record,title:'Weekly work',options:{sourceMode:'selected',collectionIds:[],calendarLayout:'agenda'}})
    const reopened=load()
    await reopened.ready
    assert.deepEqual(reopened.windows,[{...record,title:'Weekly work',generation:2,options:{sourceMode:'selected',collectionIds:[],calendarLayout:'agenda'}}])
    await assert.rejects(reopened.configure('missing',record),/unavailable/)
    await reopened.configure(id,record)
    assert.deepEqual(reopened.windows,[{...record,generation:3}])
  }finally{await rm(dir,{recursive:true,force:true})}
})

test('List folds survive restart, independent toggles and a rename, and are scoped to this grouping',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'nextglance-window-'))
  const id='12345678-9123-4123-a123-123456789012'
  const read=()=>new FloatingLibrary(dir,{writeJson:atomicWriteJson,newId:()=>id})
  const draft={title:'Week',scopeId:'all',page:'list'}
  try{
    const lib=read()
    await lib.create(draft)
    await Promise.all(['heading:today','heading:undated'].map(heading=>lib.setListGroupCollapsed(id,1,heading,true)))
    await lib.configure(id,{...draft,title:'Review'})
    const reopened=read()
    await reopened.ready
    assert.deepEqual(reopened.windows[0].collapsedListGroups,['heading:today','heading:undated'])
    await assert.rejects(reopened.setListGroupCollapsed(id,1,'heading:today',false),/changed/)
    await reopened.setListGroupCollapsed(id,2,'heading:today',false)
    assert.deepEqual(reopened.windows[0].collapsedListGroups,['heading:undated'])
    await reopened.configure(id,{...draft,scopeId:'space-work'})
    assert.equal(reopened.windows[0].collapsedListGroups,undefined)
  }finally{await rm(dir,{recursive:true,force:true})}
})

test('tray routes its own profile, only the bound main frame can open its projection, and revocation fences a previously visible item',async()=>{
  const dir=await mkdtemp(path.join(tmpdir(),'nextglance-tray-'))
  const fakeApp=new EventEmitter(), nativeTheme=new EventEmitter(), ipc=new Map(), windows=[]
  const fixture=plannerFixture(), displays=[{workArea:{x:0,y:0,width:1000,height:700}}]
  let tray, action, quitting=false, owner, holdNext
  const projections=[]
  fakeApp.getLocale=()=>'en';fakeApp.quit=()=>{quitting=true}
  class Contents extends EventEmitter {
    mainFrame={url:''}
    getURL(){return this.mainFrame.url} setWindowOpenHandler(){} send(name,value){action={name,value}}
  }
  class Window extends EventEmitter {
    webContents=new Contents();visible=false;destroyed=false
    constructor(options){super();windows.push(this);this.options=options}
    setTitle(value){this.title=value}
    setBackgroundMaterial(value){
      if(this.rejectGlass && value==='acrylic')throw Error('Compositor unavailable')
      this.material=value
    }
    setBackgroundColor(value){this.color=value}
    show(){this.visible=true} hide(){this.visible=false} focus(){} showInactive(){this.show()}
    isDestroyed(){return this.destroyed} isMinimized(){return false} isMaximized(){return false}
    removeMenu(){} setAlwaysOnTop(){} getNormalBounds(){return {x:20,y:10,width:400,height:300}}
    async loadURL(url){this.webContents.mainFrame.url=url;this.emit('ready-to-show')}
    destroy(){this.destroyed=true;this.emit('closed')}
  }
  class Tray extends EventEmitter {
    constructor(){super();tray=this}setToolTip(){}setContextMenu(menu){this.menu=menu}destroy(){}
  }
  const main=new Window(), entry='https://example.invalid/index.html'
  main.webContents.mainFrame.url=entry
  const call=(name,win,value,frame=win.webContents.mainFrame)=>ipc.get('nextspace:'+name)({sender:win.webContents,senderFrame:frame},value)
  const setOwner=async(scope)=>{const directory=path.join(dir,scope);await mkdir(directory);owner={directory,scope,value:{}};host.activate(owner);await call('listFloatingWindows',main)}
  function createWorker(){
    const worker=new FloatingWorker(),run=worker.run.bind(worker)
    worker.run=async(...args)=>{
      if (!args[3] && args[4]!=='catalog') projections.push({titles:args[1].map(config=>config.title),items:args[2].itemIds})
      const gate=holdNext
      if(gate && !args[3])holdNext=undefined
      const result=await run(...args)
      if(gate && !args[3]){gate.held.resolve();await gate.release.promise}
      return result
    }
    return worker
  }
  const canonicalCard='canonical-card', aliasSaved=Promise.withResolvers()
  async function writeJson(file,value,options) {
    await atomicWriteJson(file,value,options)
    if(path.basename(file)==='open-item-windows.json' && value.windows.some(row=>row.recordId===canonicalCard))aliasSaved.resolve()
  }
  const host=installFloatingHost({app:fakeApp,BrowserWindow:Window,Tray,Menu:{buildFromTemplate:value=>value},nativeTheme,windowsBuild:26200,screen:{getPrimaryDisplay:()=>displays[0],getAllDisplays:()=>displays},
    ipcMain:{handle:(key,handler)=>ipc.set(key,handler)},dialog:{showErrorBox:(_,why)=>assert.fail(why)},
    getMain:()=>main,getEntryUrl:()=>entry,getStore:()=>owner,getState:()=>fixture,writeJson,createWorker})
  try{
    await setOwner('first')
    const savedAccount=JSON.stringify([fixture.connection.serverUrl,fixture.connection.username])
    const invokeItem=(id,account=savedAccount)=>ipc.get('nextspace:openItemWindow')({sender:main.webContents,senderFrame:main.webContents.mainFrame},id,account)
    await assert.rejects(invokeItem('card-mine','another account'),/unavailable/)
    const card=fixture.records.find(row=>row.id==='card-mine')
    card.identity={source:'deck',key:'synthetic-card'}
    fixture.workspace.properties['task-today']={subtaskParentKey:'synthetic-card'}
    // Keep the child last. Removing it must not rely on a changed position
    // accidentally forcing a second projection of its parent.
    const subtask=fixture.records.find(row=>row.id==='task-today')
    fixture.records=[...fixture.records.filter(row=>row!==subtask),subtask]
    await invokeItem(card.id)
    const sticky=windows.at(-1)
    assert.deepEqual((await call('item:read',sticky)).record.subtasks.map(row=>row.id),['task-today'])
    assert.equal((await call('item:read',sticky)).showPriorityQuadrant,false)
    owner.value={};host.observe(structuredClone(fixture))
    await call('item:setShowPriorityQuadrant',sticky,true)
    const quadrants=await call('item:read',sticky)
    assert.equal(quadrants.showPriorityQuadrant,true)
    assert.equal(quadrants.record.priorityMarker.label,'Handle soon')
    assert.equal(quadrants.record.subtasks[0].priorityMarker.label,'Handle soon')
    const deleted=structuredClone(fixture)
    deleted.records.pop()
    const countBeforeDelete=projections.length
    owner.value={};host.observe(deleted)
    const redacted=await call('item:read',sticky)
    assert.equal(redacted.record?.id,card.id,'a missing subtask must not discard an edited parent')
    assert.deepEqual(redacted.record.subtasks,[])
    for(let i=0;i<100 && projections.length===countBeforeDelete;i++)await new Promise(resolve=>setTimeout(resolve,10))
    assert.ok(projections.length>countBeforeDelete,'removing a child refreshes the pinned parent')
    owner.value={};host.observe(structuredClone(fixture))
    await call('item:setShowPriorityQuadrant',sticky,true)
    assert.deepEqual((await call('item:read',sticky)).record.subtasks.map(row=>row.id),['task-today'])
    await assert.rejects(call('item:setShowPriorityQuadrant',sticky,'false'))
    await assert.rejects(call('item:navigate',sticky,'task-personal'),/unavailable/)
    await assert.rejects(call('item:read',main),/denied/)
    await assert.rejects(call('float:read',sticky),/denied/)
    await call('item:navigate',sticky,'task-today')
    fixture.workspace.properties['task-today']={subtaskParentKey:null}
    assert.equal(await call('takeItemWindowNavigation',main),null)
    const originalCard=card.id
    card.id=canonicalCard;fixture.recordIdAliases={[originalCard]:card.id}
    owner.value={};host.observe(fixture)
    const sessionFile=path.join(owner.directory,'open-item-windows.json')
    // Polling this file can lock the target of an outstanding Windows rename.
    const aliasTimeout=setTimeout(()=>aliasSaved.reject(Error('The canonical window ID was never saved')),5000)
    try{await aliasSaved.promise}finally{clearTimeout(aliasTimeout)}
    assert.equal(JSON.parse(await readFile(sessionFile,'utf8')).windows[0].recordId,card.id)
    const n=windows.length
    await invokeItem(card.id);assert.equal(windows.length,n)
    const heldItem={held:Promise.withResolvers(),release:Promise.withResolvers()}
    holdNext=heldItem
    owner.value={};host.observe(fixture);await heldItem.held.promise
    const deckAccess=fixture.statuses.find(row=>row.source==='deck')
    deckAccess.revokedCollectionIds=[card.collectionId];host.observe(fixture)
    assert.equal((await call('item:read',sticky)).record,null)
    heldItem.release.resolve();await new Promise(resolve=>setTimeout(resolve,90))
    assert.equal((await call('item:read',sticky)).record,null)
    await assert.rejects(invokeItem(card.id),/unavailable/)
    delete deckAccess.revokedCollectionIds;host.observe(fixture)
    const [saved]=await call('createFloatingWindow',main,{title:'Team work',scopeId:'space-work',page:'list'})
    const child=windows.at(-1), originalTray=tray.menu.find(item=>item.label==='Floating windows').submenu[0]
    assert.equal(child.options.backgroundColor,'#00000000')
    assert.equal(child.material,'acrylic')
    assert.equal(originalTray.label,'Team work')
    await assert.rejects(call('listFloatingWindows',child),/denied/)
    await assert.rejects(call('listFloatingWindowOptions',child),/denied/)
    const catalog=await call('listFloatingWindowOptions',main)
    assert.ok(catalog.sources.some(source=>source.id==='deck-work'&&source.stacks.length))
    assert.deepEqual(Object.keys(catalog).sort(),['projects','sources','spaces','statuses','tags'])
    await assert.rejects(call('float:read',main),/denied/)
    await assert.rejects(call('float:read',child,undefined,{url:child.webContents.mainFrame.url}),/denied/)
    const data=await call('float:read',child)
    const row=data.view.rows.find(row=>row.type==='item')
    assert.ok(row)
    const heading=data.view.rows.find(row=>row.type==='heading').id
    const fold=collapsed=>call('float:foldGroup',child,{heading,collapsed,generation:data.config.generation})
    const another=(await call('createFloatingWindow',main,{title:'Calendar',scopeId:'all',page:'calendar'})).find(entry=>entry.id!==saved.id)
    await call('float:read',windows.at(-1))
    for (const collapsed of [true,false]) {
      const before=projections.length
      await fold(collapsed)
      let updated
      for(let i=0;i<100;i++){
        updated=await call('float:read',child)
        if(Boolean(updated.config.collapsedListGroups?.includes(heading))===collapsed)break
        await new Promise(resolve=>setTimeout(resolve,10))
      }
      assert.equal(Boolean(updated.config.collapsedListGroups?.includes(heading)),collapsed)
      const order=updated.view.rows
      const next=order[order.findIndex(row=>row.id===heading)+1]
      assert.equal(next?.type==='item',!collapsed)
      assert.deepEqual(projections.slice(before),[{titles:['Team work'],items:[]}])
    }
    await call('removeFloatingWindow',main,another.id)
    await assert.rejects(call('float:foldGroup',child,{heading:'heading:absent',collapsed:true,generation:data.config.generation}),/changed/)
    const nextConfig=async options=>{
      const [updated]=await ipc.get('nextspace:updateFloatingWindow')({sender:main.webContents,senderFrame:main.webContents.mainFrame},saved.id,{...saved,options})
      assert.equal(updated.id,saved.id)
      assert.equal(updated.open,true)
      let payload
      for(let i=0;i<100;i++){
        payload=await call('float:read',child)
        if(payload.view.state!=='unavailable'||payload.view.message!=='Updating this view…')break
        await new Promise(resolve=>setTimeout(resolve,5))
      }
      return payload
    }
    await call('float:configure',child)
    assert.deepEqual(action,{name:'nextspace:floatingSettings',value:saved.id})
    main.hide()
    await call('float:openCapture',child,{generation:data.config.generation,kind:'task'})
    const composer=windows.at(-1)
    assert.equal(composer.webContents.getURL(),new URL('capture.html',entry).href)
    assert.equal(composer.options.parent,undefined)
    assert.equal(composer.options.modal,undefined)
    assert.equal(child.visible,true)
    await assert.rejects(call('capture:captureOptions',child,{generation:data.config.generation}),/denied/)
    const capture=await call('capture:captureOptions',composer,{generation:data.config.generation})
    assert.ok(capture.availableTypes.includes('task'))
    assert.equal(main.visible,false)
    assert.equal(await call('takeFloatingAction',main),null)
    await assert.rejects(call('capture:captureOptions',composer,{generation:0}),/changed/)
    await assert.rejects(call('float:date',child,'2001-01-01'),/available calendar date/)
    const restricted=await nextConfig({sourceMode:'selected',collectionIds:[],transparency:0})
    assert.equal(restricted.glass,false)
    assert.deepEqual(restricted.view.rows,[])
    assert.deepEqual(restricted.config.collectionIds,[])
    assert.equal(child.material,'none')
    await assert.rejects(call('float:navigate',child,row.recordId),/No sources/)
    child.rejectGlass=true
    assert.equal((await nextConfig({transparency:42})).glass,false)
    assert.equal(child.material,'none')
    assert.equal(child.color,'#172431')
    child.rejectGlass=false
    await nextConfig({transparency:0})
    const restored=await nextConfig({transparency:42})
    assert.equal(restored.glass,true)
    assert.equal(restored.config.transparency,42)
    nativeTheme.inForcedColorsMode=true
    nativeTheme.emit('updated')
    for(let i=0;i<100 && child.material!=='none';i++)await new Promise(resolve=>setTimeout(resolve,5))
    assert.equal((await call('float:read',child)).glass,false)
    assert.equal(child.color,'#172431')
    await assert.rejects(call('float:navigate',child,'out-of-scope'),/visible/)
    const extra=(await call('createFloatingWindow',main,{title:'Second list',scopeId:'space-work',page:'list'})).find(entry=>entry.id!==saved.id)
    await call('float:navigate',windows.at(-1),row.recordId)
    await call('removeFloatingWindow',main,extra.id)
    assert.equal(await call('takeFloatingAction',main),null)
    const gate={held:Promise.withResolvers(),release:Promise.withResolvers()}
    holdNext=gate
    fixture.theme.color='#aa3366'
    host.observe(fixture)
    await gate.held.promise
    fixture.statuses.find(item=>item.source===row.source).permissionDenied=true
    host.observe(fixture)
    assert.deepEqual((await call('float:read',child)).view.rows,[])
    gate.release.resolve()
    let updated
    for(let i=0;i<100;i++){
      updated=await call('float:read',child)
      if(updated.view.state!=='unavailable')break
      await new Promise(resolve=>setTimeout(resolve,5))
    }
    assert.equal(updated.view.state,'empty')
    assert.equal(updated.appearance.color,'#aa3366')
    assert.ok(!updated.view.rows.some(other=>other.recordId===row.recordId))
    await assert.rejects(call('float:navigate',child,row.recordId),/visible/)
    host.closeMain({preventDefault(){}})
    tray.menu.find(item=>item.label==='Show NextGlance').click();assert.ok(main.visible)
    await setOwner('second')
    assert.equal(sticky.destroyed,true)
    await assert.rejects(call('item:read',sticky),/denied/)
    assert.equal(await call('takeItemWindowNavigation',main),null)
    assert.equal(child.destroyed,true)
    assert.deepEqual(await call('listFloatingWindows',main),[])
    assert.equal(tray.menu.some(item=>item.label==='Floating windows'),false)
    originalTray.click()
    await assert.rejects(call('openFloatingWindow',main,saved.id),/unavailable/)
    await assert.rejects(call('float:read',child),/denied/)
    assert.equal(await call('takeFloatingAction',main),null)
    owner={}
    host.activate(owner)
    assert.deepEqual(await call('listFloatingWindows',main),[])
    await assert.rejects(call('createFloatingWindow',main,{title:'Example',scopeId:'all',page:'list'}),/Reconnect/)
    tray.menu.find(item=>item.label==='Quit NextGlance').click()
    assert.equal(quitting,true)
    fakeApp.emit('before-quit',{preventDefault(){assert.fail('The empty recovery profile should quit directly.')}})
    host.closeMain({preventDefault(){assert.fail('Explicit Quit should close the main window.')}})
    assert.ok(action)
  }finally{
    fakeApp.emit('will-quit')
    await rm(dir,{recursive:true,force:true})
  }
})
