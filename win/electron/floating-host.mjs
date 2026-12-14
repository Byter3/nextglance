import {fileURLToPath} from 'node:url'
import {randomUUID} from 'node:crypto'
import {release} from 'node:os'
import {widgetAppearance} from '@nextspace/core/theme-cache.mjs'
import {floatingWindowConfig,normalizeFloatingWindowDraft} from '@nextspace/core/floating-windows.mjs'
import {FloatingLibrary,ItemWindowSession,visibleBounds} from './floating-library.mjs'
import {FloatingWorker} from './floating-worker.mjs'
import {captureOptions} from './floating-capture.mjs'
import {floatingItems} from './floating-items.mjs'
import {floatingChanges,floatingFreshness,floatingNeedsContent} from './floating-changes.mjs'
import security from './security.cjs'

const icon = fileURLToPath(new URL('./icon.ico',import.meta.url))
const preload = fileURLToPath(new URL('./floating-preload.cjs',import.meta.url))
const capturePreload = fileURLToPath(new URL('./capture-preload.cjs',import.meta.url))
const itemPreload = fileURLToPath(new URL('./item-preload.cjs',import.meta.url))
const itemKey = id => 'item:'+id
const itemAccount = snapshot => JSON.stringify([snapshot.connection?.serverUrl,snapshot.connection?.username])

// DWM's background material API is available from Windows 11 22H2.
export function floatingAcrylicEnabled(windowsBuild,transparency,nativeTheme) {
  return windowsBuild>=22621 && transparency>0 && !nativeTheme?.inForcedColorsMode &&
    !nativeTheme?.shouldUseHighContrastColors && !nativeTheme?.prefersReducedTransparency
}

export function installFloatingHost({app,BrowserWindow,Tray,Menu,screen,nativeTheme,ipcMain,dialog,getMain,getEntryUrl,getStore,getState,writeJson,itemOperation,captureOperation,hydrateNotes,createWorker=()=>new FloatingWorker(),windowsBuild=Number(release().split('.')[2])}) {
  const children = new Map(), composers = new Map()
  let items, pendingItem
  let library, owner, tray, pendingAction, lastState, publishTimer, midnightTimer, quitting = false, quitReady = false
  let worker, publication, version=0, snapshotVersion=0, seenCache, seenPresentation, seenDenials, pendingDelta
  const current = lib => lib && library === lib && owner === getStore()
  const sessionEnding=()=>{quitting=quitReady=true}
  const report = error => dialog.showErrorBox('Floating windows',error?.message?.startsWith('Saved floating') ? error.message : 'The window settings could not be saved or opened. Check your local storage and try again.')
  const showMain = () => {
    const main = getMain()
    if (!main || main.isDestroyed()) return
    if (main.isMinimized()) main.restore()
    main.show()
    main.focus()
  }
  const definitions = () => library.windows.map(({id,title,page,scopeId,options}) => ({id,title,page,scopeId,...(options ? {options} : {}),open:children.has(id)}))
  const options = () => ({accountKey:owner.scope,now:Date.now(),timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone,locale:app.getLocale()})
  const config = row => ({...floatingWindowConfig(row,owner.scope,row.generation),
    ...(row.page==='list' && row.collapsedListGroups?.length ? {collapsedListGroups:row.collapsedListGroups} : {})})
  const useGlass = cfg => floatingAcrylicEnabled(windowsBuild,cfg.transparency,nativeTheme)
  let noteTimer, noteReading=false, noteCheck=false
  const requestedNotes=new Set()
  function scheduleNotes(ids=[]) {
    if (!hydrateNotes) return
    for (const id of ids) requestedNotes.add(id)
    noteCheck=true
    if (!noteReading && !noteTimer)noteTimer=setTimeout(()=>void prepareNotes(),70)
  }
  async function prepareNotes() {
    noteTimer=undefined
    if (!noteCheck || !current(library))return
    const lib=library,account=owner,ids=[...requestedNotes]
    requestedNotes.clear();noteCheck=false
    const openNotes=()=>lib.windows.filter(row=>row.page==='notes' && children.has(row.id))
    const chosen=openNotes()
    if (!chosen.length)return
    const key=rows=>JSON.stringify(rows.map(row=>[row.id,row.generation]))
    const stamp=key(chosen)
    const active=()=>current(lib) && key(openNotes())===stamp
    noteReading=true
    try {await hydrateNotes(account,lastState||getState(),chosen.map(config),options(),ids,active)}
    catch { /* Saved previews stay available when Notes or Files is offline. */ }
    finally {noteReading=false;if(noteCheck)scheduleNotes()}
  }
  const entry = (item=false) => new URL(item?'item.html':'floating.html',getEntryUrl()).href
  function readable(snapshot) {
    if (!snapshot.statuses.some(status=>status.permissionDenied || status.revokedCollectionIds?.length)) return snapshot
    const allowed = row => !security.deniedSource(snapshot.statuses,row.source,row.collectionId ?? row.id)
    return {...snapshot,records:snapshot.records.filter(allowed),collections:snapshot.collections.filter(allowed)}
  }
  const projector = () => worker && !worker.closed ? worker : (worker=createWorker())
  function availableRecord(snapshot,id,index) {
    const alias=Object.hasOwn(snapshot.recordIdAliases || {},id) ? snapshot.recordIdAliases[id] : undefined
    const lookup=key=>index ? index.get(key) : snapshot.records.find(row=>row.id===key)
    const record=lookup(id) || (alias && lookup(alias))
    return record && !security.deniedSource(snapshot.statuses,record.source,record.collectionId) ? record : null
  }
  function applyBackdrop(child,cfg) {
    const requested = useGlass(cfg)
    if (child.requestedGlass !== requested) {
      child.requestedGlass = requested
      child.glass = false
      if (requested) {
        try {
          child.window.setBackgroundMaterial('acrylic')
          child.window.setBackgroundColor('#00000000')
          child.glass = true
        } catch { /* The compositor may be unavailable even on supported Windows. */ }
      }
      if (!child.glass) {
        try {child.window.setBackgroundMaterial('none')} catch { /* Unsupported compositor. */ }
        child.window.setBackgroundColor('#172431')
      }
    }
    return child.glass
  }
  function stopProjection(){
    clearTimeout(publishTimer);clearTimeout(midnightTimer);clearTimeout(noteTimer)
    noteTimer=undefined;noteCheck=false;requestedNotes.clear()
    publishTimer=midnightTimer=lastState=publication=seenCache=seenPresentation=seenDenials=pendingDelta=undefined
    version++
    worker?.close();worker=undefined
  }
  function trayMenu() {
    if (!tray) return
    const lib = library, saved = lib?.windows || []
    tray.setContextMenu(Menu.buildFromTemplate([
      {label:'Show NextGlance',click:showMain},
      ...(saved.length ? [{label:'Floating windows',submenu:saved.map(row => ({label:row.title.replaceAll('&','&&'),click:() => {if(current(lib))void open(row.id).catch(report)}}))}] : []),
      {type:'separator'},{label:'Quit NextGlance',click:() => app.quit()},
    ]))
  }
  function scheduleClockUpdate() {
    clearTimeout(midnightTimer)
    if (!children.size) return
    const midnight = new Date()
    midnight.setHours(24,0,0,0)
    const boundary = child => child.item ? child.data?.record?.nextPriorityChangeAt : child.data?.view?.nextPriorityChangeAt
    let next = midnight.getTime()
    for (const child of children.values()) {
      const at = boundary(child)
      if (Number.isFinite(at)) next = Math.min(next,at)
    }
    midnightTimer = setTimeout(()=>{
      const now = Date.now()
      if (now>=midnight.getTime()) return invalidate()
      let expired = false
      for (const child of children.values()) {
        const at = boundary(child)
        if (Number.isFinite(at) && at<=now) {
          invalidateChild(child)
          expired = true
        }
      }
      if (!expired) scheduleClockUpdate()
    },Math.max(1,next-Date.now()))
    midnightTimer.unref()
  }
  async function publish() {
    clearTimeout(publishTimer); publishTimer = undefined
    if(publication)return publication
    if (!current(library) || !children.size) return
    // getState can synchronously publish the first snapshot and revise every
    // window. Take the revision fence afterwards to avoid a second first pass.
    const snapshot=readable(lastState || getState())
    const lib=library,stampVersion=version
    // Capture only windows needing a projection and fence each result against
    // its own requested revision, including close/reopen of the same ID.
    const requested=new Map()
    for (const [id,child] of children) if (child.prepared!==child.revision) requested.set(id,child.revision)
    if (!requested.size) return
    const rows=lib.windows.filter(row=>requested.has(row.id))
    const appearance = widgetAppearance(snapshot)
    const configs = rows.map(config)
    const openItems=items.windows.filter(row=>requested.has(itemKey(row.id)))
    const delta=pendingDelta
    pendingDelta=undefined
    const work=projector().run(snapshot,configs,{...options(),itemIds:openItems.map(row=>row.recordId||row.id),itemScopes:Object.fromEntries(openItems.map(row=>[row.recordId||row.id,row.scopeId])),
      itemShowQuadrants:Object.fromEntries(openItems.map(row=>[row.recordId||row.id,row.showPriorityQuadrant===true]))},undefined,'project',lastState ? snapshotVersion : undefined,delta).then(result=>{
      if (!current(lib)) return
      const projections=openItems.length ? result.pages : result
      openItems.forEach((row,index)=>{
        const child=children.get(itemKey(row.id))
        if (!child || child.window.isDestroyed() || child.revision!==requested.get(itemKey(row.id))) return
        const record=result.items[index]
        if (record && record.id!==(row.recordId || row.id)) {
          child.recordId=record.id
          void items.update(row.id,{recordId:record.id}).catch(report)
        }
        const glass=applyBackdrop(child,{transparency:32})
        const data={record,appearance,pinned:row.pinned,glass,showPriorityQuadrant:row.showPriorityQuadrant===true}
        const stamp=JSON.stringify(data)
        child.prepared=child.revision
        if (stamp===child.stamp) return
        child.stamp=stamp; child.data=data
        child.window.setTitle(record?.title || 'Item unavailable')
        if(child.window.webContents.getURL()===entry(true)) child.window.webContents.send('nextspace:itemUpdated',data)
      })
      rows.forEach((row,index)=>{
        const child=children.get(row.id),view=projections[index]
        if(!child || child.window.isDestroyed() || child.revision!==requested.get(row.id))return
        const glass=applyBackdrop(child,configs[index])
        const stamp=JSON.stringify([view.fingerprint,view.nextPriorityChangeAt,appearance,row.pinned,row.generation,glass,row.collapsedListGroups])
        child.prepared=child.revision
        if(row.page==='notes'){
          const noteStamp=JSON.stringify([row.generation,snapshot.statuses.find(status=>status.source==='notes')])
          if (child.noteStamp!==noteStamp){child.noteStamp=noteStamp;scheduleNotes()}
        }
        if(child.stamp===stamp)return
        child.stamp=stamp; child.data={windowId:row.id,view,config:configs[index],appearance,pinned:row.pinned,glass}
        if(child.window.webContents.getURL()===entry())child.window.webContents.send('nextspace:floatUpdated',child.data)
      })
      scheduleClockUpdate()
    })
    publication=work
    try {await work}
    finally{
      if(publication===work){
        publication=undefined
        if(stampVersion!==version && children.size)schedule()
      }
    }
  }
  function schedule(){
    if(!publication&&!publishTimer)publishTimer=setTimeout(()=>{void publish().catch(()=>{})},50)
  }
  function invalidate(){version++;for(const child of children.values())child.revision=version;schedule()}
  function invalidateChild(child){child.revision=++version;schedule()}
  function observe(snapshot) {
    if (!current(library) || !children.size) return
    // The store replaces its envelope on every source or Space commit. The
    // public queue, verification flags and theme can also change independently.
    const presentation=JSON.stringify([snapshot.revision,snapshot.workspace.updatedAt,snapshot.statuses,snapshot.storage?.lastSyncedAt,snapshot.connection?.connected,snapshot.priorityUrgencyHours,
      snapshot.queuedNativeOperations,snapshot.pendingNativeEdits?.map(edit=>[edit.id,edit.status]),widgetAppearance(snapshot)])
    if(owner.value && seenCache===owner.value && seenPresentation===presentation) return
    seenCache=owner.value; seenPresentation=presentation
    const denials=JSON.stringify(snapshot.statuses.filter(status=>status.permissionDenied||status.revokedCollectionIds?.length)
      .map(status=>[status.source,status.permissionDenied,status.revokedCollectionIds]))
    let recordIndex
    for (const child of children.values()) {
      if (!child.data || child.window.isDestroyed()) continue
      if (child.item) {
        const record=child.data.record
        recordIndex ??= new Map(snapshot.records.map(record=>[record.id,record]))
        const unavailable=record && ((denials!=='[]' && denials!==seenDenials) || !availableRecord(snapshot,record.id,recordIndex))
        const visible=task=>availableRecord(snapshot,task.id,recordIndex)
        if (record && (unavailable || !record.subtasks.every(visible) || record.dependencies?.every(visible)===false)) {
          // Remove missing links immediately. Clearing the parent would discard
          // its draft and erase the IDs needed to invalidate its projection.
          const retained=unavailable ? null : {...record,subtasks:record.subtasks.filter(visible),dependencies:record.dependencies?.filter(visible)}
          child.stamp=child.prepared=undefined
          child.data={...child.data,record:retained}
          if(!retained)child.window.setTitle('Item unavailable')
          if (child.window.webContents.getURL()===entry(true)) child.window.webContents.send('nextspace:itemUpdated',child.data)
        }
      } else if(denials!=='[]' && denials!==seenDenials){
        child.stamp=undefined
        const old=child.data.view
        child.data={...child.data,view:{title:old.title,page:old.page,state:'unavailable',message:'Updating available items…',rows:[]}}
        if(child.window.webContents.getURL()===entry())child.window.webContents.send('nextspace:floatUpdated',child.data)
      }
    }
    seenDenials=denials
    const change=floatingChanges(lastState,snapshot)
    // Coalesce edits that arrive within the publish delay. A skipped version,
    // a replaced worker, or any unsafe baseline automatically gets a full copy.
    if(change?.delta) {
      const rows=pendingDelta ? [...new Map([...pendingDelta.rows,...change.delta.rows])] : change.delta.rows
      pendingDelta=rows.length<=256 ? {...change.delta,baseVersion:pendingDelta?.baseVersion??snapshotVersion,rows} : undefined
    } else pendingDelta=undefined
    lastState = snapshot
    snapshotVersion++
    const nextVersion=++version
    for (const [id,child] of children) {
      if (floatingNeedsContent(change,child,child.data?.config?.page) || child.prepared!==child.revision) {
        child.revision=nextVersion
      } else if (!child.item) {
        const view=child.data.view, stamps=floatingFreshness(snapshot,view)
        if (stamps && (view.sourceVerifiedAt!==stamps.sourceVerifiedAt || view.metadataVerifiedAt!==stamps.metadataVerifiedAt)) {
          child.data={...child.data,view:{...view,...stamps}}
          if (child.window.webContents.getURL()===entry()) child.window.webContents.send('nextspace:floatFreshness',{windowId:id,...stamps})
          if(view.page==='notes' && view.sourceVerifiedAt!==stamps.sourceVerifiedAt)scheduleNotes()
        }
      }
    }
    if ([...children.values()].some(child=>child.prepared!==child.revision)) schedule()
  }
  const workAreas = () => [screen.getPrimaryDisplay().workArea,...screen.getAllDisplays().map(display => display.workArea)]
  async function open(id,{focus=true,item=false}={}) {
    const lib = library
    const store = item ? items : lib
    const key = item ? itemKey(id) : id
    await store.ready
    if (!current(lib)) throw Error('The active account changed.')
    const existing = children.get(key)
    if (existing) {
      if (focus) { if (existing.window.isMinimized()) existing.window.restore(); existing.window.show(); existing.window.focus() }
      return
    }
    const row = store.windows.find(item => item.id === id)
    if (!row) throw Error('This saved floating window is unavailable.')
    const areas=workAreas()
    // Stagger newly opened sticky notes so each header remains reachable.
    const offset=item && !row.bounds ? [...children.values()].filter(child=>child.item).length%8*24 : 0
    const initial=visibleBounds(row.bounds,areas)
    const bounds=offset ? visibleBounds({...initial,x:initial.x+offset,y:initial.y+offset},areas) : initial
    const win = new BrowserWindow({...bounds,minWidth:Math.min(300,bounds.width),minHeight:Math.min(180,bounds.height),show:false,
      icon,title:row.title||'NextGlance',frame:false,backgroundColor:'#00000000',autoHideMenuBar:true,alwaysOnTop:row.pinned,
      webPreferences:{preload:item?itemPreload:preload,contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true,devTools:!app.isPackaged}})
    const child = {window:win,item,id,recordId:row.recordId || id,revision:++version}
    applyBackdrop(child,item?{transparency:32}:config(row))
    children.set(key,child)
    win.removeMenu()
    win.webContents.setWindowOpenHandler(() => ({action:'deny'}))
    win.webContents.on('will-attach-webview',event => event.preventDefault())
    const guardNavigation=(event,url)=>{if(url!==entry(item))event.preventDefault()}
    win.webContents.on('will-navigate',guardNavigation)
    win.webContents.on('will-redirect',guardNavigation)
    win.once('ready-to-show',() => {if (current(lib)) { if(focus)win.show();else win.showInactive() }})
    const saveBounds = () => {
      if (current(lib) && !win.isDestroyed() && !win.isMaximized() && !win.isMinimized())
        void store.update(id,{bounds:win.getNormalBounds()}).catch(report)
    }
    win.on('moved',saveBounds); win.on('resized',saveBounds)
    win.on('query-session-end',sessionEnding)
    win.on('session-end',sessionEnding)
    win.on('close',event => {
      if (!current(lib) || quitting) return
      if (item) {
        // A dismissed sticky must stay dismissed even if the program exits immediately.
        event.preventDefault()
        if (!child.closeAccepted && win.webContents.getURL()===entry(true)) {
          win.webContents.send('nextspace:itemCloseRequested')
          return
        }
        void store.remove(id).then(()=>{if(!win.isDestroyed())win.destroy()}).catch(report)
      } else if(!child.closeAccepted && win.webContents.getURL()===entry()) {
        event.preventDefault()
        win.webContents.send('nextspace:floatCloseRequested')
      } else void store.update(id,{bounds:win.getNormalBounds(),open:false}).catch(report)
    })
    win.on('closed',() => {
      if (children.get(key) !== child) return
      children.delete(key); if(!children.size)stopProjection()
    })
    try {
      if (!item) await lib.update(id,{open:true})
      if (!current(lib) || win.isDestroyed()) return
      await win.loadURL(entry(item))
    } catch (error) {
      if (!win.isDestroyed()) win.destroy()
      if (current(lib) && !item) await lib.update(id,{open:false})
      throw error
    }
  }
  function activate(next) {
    if (owner === next) return
    owner = next
    pendingAction = pendingItem = lastState = undefined
    stopProjection()
    for (const session of composers.values()) session.window.destroy()
    composers.clear()
    for (const {window} of [...children.values()]) window.destroy()
    children.clear()
    if (!next?.directory || !next.scope) {items=library=undefined;trayMenu();return}
    const lib = new FloatingLibrary(next.directory,{writeJson,newId:randomUUID})
    library = lib
    items = new ItemWindowSession(next.directory,{writeJson})
    void items.ready.then(()=>current(lib) && Promise.all(items.windows.map(row=>open(row.id,{item:true,focus:false})))).catch(report)
    trayMenu()
    void lib.ready.then(async () => {
      if (!current(lib)) return
      trayMenu()
      await Promise.all(lib.windows.filter(row=>row.open).map(row=>open(row.id,{focus:false})))
    }).catch(report)
  }
  async function manage(event,action,value,input,scopeId) {
    if (!security.trustedSender(event,getMain()?.webContents,getEntryUrl())) throw Error('Window access denied.')
    const lib = library
    if (!lib) {
      if(action === 'list')return []
      if(action === 'take' || action === 'takeItem')return null
      throw Error('Reconnect the saved account to manage floating windows.')
    }
    await (action==='openItem'||action==='takeItem'?items:lib).ready
    if (!current(lib)) throw Error('The active account changed.')
    if (action === 'openItem') {
      const session=items
      await session.ready
      if (!current(lib)) throw Error('The active account changed.')
      const snapshot=getState()
      const record=availableRecord(snapshot,value)
      if (itemAccount(snapshot)!==input || !record) throw Error('This item is unavailable.')
      const existing=session.windows.find(row=>row.recordId===record.id || snapshot.recordIdAliases?.[row.recordId || row.id]===record.id)
      const id=existing?.id || record.id
      await session.add(id,scopeId)
      if (current(lib)) await open(id,{item:true})
      return
    }
    if (action === 'takeItem') {
      const request=pendingItem
      pendingItem=undefined
      if (!request) return null
      const snapshot=getState()
      const result=checkItemNavigation(request.child,request.recordId,snapshot)
      return result ? {recordId:result.id,account:itemAccount(snapshot)} : null
    }
    if (action === 'take') {
      const request = pendingAction
      pendingAction = undefined
      return request && lib.windows.some(row=>row.id === request.id && row.generation===request.payload.config.generation) ? request.payload : null
    }
    if (action === 'catalog') {
      const state = getState(), access = JSON.stringify(state.statuses)
      const reader = children.size ? projector() : createWorker()
      try {
        const catalog = await reader.run(readable(state),[],options(),undefined,'catalog')
        if (!current(lib) || access!==JSON.stringify(getState().statuses)) throw Error('Available sources changed. Reopen the floating window settings.')
        return catalog
      } finally {if (reader!==worker) reader.close()}
    }
    if (action === 'create') {
      const draft = normalizeFloatingWindowDraft(value)
      if (!draft || draft.scopeId !== 'all' && !getState().workspace.spaces.some(space=>space.id===draft.scopeId)) throw Error('Choose an available Space and page.')
      const id = await lib.create(draft)
      if(current(lib)) { trayMenu(); await open(id) }
    } else if (action === 'update') {
      const original=lib.windows.find(row=>row.id===value)
      const draft=normalizeFloatingWindowDraft(input)
      if (!original || !draft) throw Error('This saved floating window is unavailable.')
      if (draft.scopeId!==original.scopeId && draft.scopeId!=='all' && !getState().workspace.spaces.some(space=>space.id===draft.scopeId)) throw Error('Choose an available Space.')
      await lib.configure(value,draft)
      if (current(lib)) {
        if (pendingAction?.id===value) pendingAction=undefined
        const child=children.get(value)
        if (child) {
          child.window.setTitle(draft.title)
          const cfg=config(lib.windows.find(row=>row.id===value))
          const glass=applyBackdrop(child,cfg)
          if (child.data) {
            child.stamp=undefined
            child.data={...child.data,config:cfg,glass,view:{title:draft.title,page:draft.page,state:'unavailable',message:'Updating this view…',rows:[]}}
            if (child.window.webContents.getURL()===entry()) child.window.webContents.send('nextspace:floatUpdated',child.data)
          }
          invalidateChild(child)
        }
        trayMenu()
      }
    } else if (action === 'open') await open(value)
    else if (action === 'remove') {
      await lib.remove(value)
      if(current(lib)){if(pendingAction?.id===value)pendingAction=undefined;children.get(value)?.window.destroy();trayMenu()}
    }
    if (!current(lib)) throw Error('The active account changed.')
    return definitions()
  }
  for (const [name,act] of Object.entries({listFloatingWindows:'list',listFloatingWindowOptions:'catalog',createFloatingWindow:'create',updateFloatingWindow:'update',openFloatingWindow:'open',removeFloatingWindow:'remove',takeFloatingAction:'take',openItemWindow:'openItem',takeItemWindowNavigation:'takeItem'}))
    ipcMain.handle('nextspace:'+name,(event,value,input,scopeId)=>manage(event,act,value,input,scopeId))
  function captureContext(origin,lib,generation) {
    const row=origin.item?items.windows.find(row=>row.id===origin.id):lib.windows.find(row=>row.id===origin.id)
    if(!row || (!origin.item && generation!==row.generation))throw Error('This window changed. Reopen the create form.')
    const scopeId=row.scopeId
    return ()=>{
      if(!current(lib))throw Error('The active account changed.')
      const snapshot=readable(getState())
      const configRow=!origin.item && lib.windows.find(row=>row.id===origin.id)
      const item=origin.item && availableRecord(snapshot,origin.recordId)
      if(origin.item?!item:!configRow || configRow.generation!==generation)throw Error('This window changed. Review its current settings and reopen the form.')
      return captureOptions(snapshot,{config:configRow?config(configRow):null,item,scopeId,options:options()})
    }
  }
  async function openCapture(origin,lib,{generation,kind}={}) {
    const currentOptions=captureContext(origin,lib,generation)
    if(!['task','event','card','note'].includes(kind))throw Error('Invalid item type.')
    const key=origin.item?itemKey(origin.id):origin.id
    const existing=composers.get(key)
    if(existing&&!existing.window.isDestroyed()){
      if(existing.window.isMinimized())existing.window.restore()
      existing.window.show();existing.window.focus()
      return
    }
    const bounds=origin.window.getNormalBounds(),areas=workAreas()
    const position=visibleBounds({...bounds,x:bounds.x+24,y:bounds.y+24,width:560,height:720},areas)
    const win=new BrowserWindow({...position,minWidth:Math.min(360,position.width),minHeight:Math.min(280,position.height),show:false,
      icon,title:'Create an item — NextGlance',autoHideMenuBar:true,alwaysOnTop:Boolean(origin.data?.pinned),
      webPreferences:{preload:capturePreload,contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true,devTools:!app.isPackaged}})
    const session={window:win,currentOptions,lib,kind,generation,origin}
    composers.set(key,session)
    const url=new URL('capture.html',getEntryUrl()).href
    win.removeMenu()
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
    win.webContents.on('will-attach-webview',event=>event.preventDefault())
    const guard=(event,target)=>{if(target!==url)event.preventDefault()}
    win.webContents.on('will-navigate',guard);win.webContents.on('will-redirect',guard)
    win.once('ready-to-show',()=>{if(current(lib))win.show()})
    win.on('close',event=>{
      if(!quitting && !session.closeAccepted && win.webContents.getURL()===url){
        event.preventDefault();win.webContents.send('nextspace:captureCloseRequested')
      }
    })
    win.on('closed',()=>{if(composers.get(key)===session)composers.delete(key)})
    try {await win.loadURL(url)} catch(error){win.destroy();throw error}
  }
  for(const action of ['read','captureOptions','captureSave','captureTags','captureRetryTags','external','close']){
    ipcMain.handle('nextspace:capture:'+action,async(event,input)=>{
      const url=new URL('capture.html',getEntryUrl()).href
      const session=[...composers.values()].find(s=>security.trustedSender(event,s.window.webContents,url))
      if(!session || !current(session.lib))throw Error('Creation window access denied.')
      const {origin,generation,kind}=session
      if(action==='read')return {generation,kind,appearance:widgetAppearance(getState()),theme:origin.data?.config?.theme}
      if(action==='close'){if(!session.captureSaving){session.closeAccepted=true;session.window.close()}return}
      if(input?.generation!==generation)throw Error('The creation window changed.')
      const result=await handleCapture(session,session.currentOptions,action,input)
      if((action==='captureSave'||action==='captureRetryTags') && current(session.lib) && !origin.window.isDestroyed()){
        const message=action==='captureRetryTags'?'Note tags saved.':result.warning||(result.queued?'Saved locally. Syncing to Nextcloud.':'Created in Nextcloud.')
        origin.window.webContents.send('nextspace:captureNotice',message)
      }
      return result
    })
  }
  function handleCapture(child,currentOptions,action,input) {
    if(action==='captureOptions')return currentOptions()
    if(action==='captureRetryTags') {
      const selection=child.tagRetries?.get(input?.id)
      if(!selection)throw Error('This tag retry is unavailable.')
      return captureOperation(action,{id:input.id,selection},currentOptions).then(()=>{child.tagRetries.delete(input.id)})
    }
    if(action==='captureSave'){
      if(child.captureSaving)throw Error('This window is already saving an item.')
      child.captureSaving=true
      return Promise.resolve().then(()=>captureOperation(action,input,currentOptions)).then(result=>{
        const {pendingNoteTags,...receipt}=result
        if(pendingNoteTags&&receipt.createdRecordId){
          child.tagRetries??=new Map()
          child.tagRetries.set(receipt.createdRecordId,pendingNoteTags)
          receipt.retryTags=true
        }
        return receipt
      }).finally(()=>{child.captureSaving=false})
    }
    return captureOperation(action,input,currentOptions)
  }
  async function childAction(event,action,value) {
    const lib = library
    const found = [...children.entries()].find(([,child]) => !child.item && security.trustedSender(event,child.window.webContents,entry()))
    if (!current(lib) || !found) throw Error('Floating window access denied.')
    const [id,child] = found, row = lib.windows.find(item => item.id===id)
    if (!row) throw Error('This floating window was removed.')
    if(action==='openCapture')return openCapture(child,lib,value)
    if(action==='external')return captureOperation(action,value,captureContext(child,lib,value?.generation))
    if (action === 'configure') {
      showMain(); getMain()?.webContents.send('nextspace:floatingSettings',id)
      return
    }
    if (action === 'close') {child.closeAccepted=true;child.window.close(); return}
    if (action === 'read') {
      while(current(lib) && children.get(id)===child && !child.data)await publish()
      if(!current(lib) || !child.data)throw Error('The active window changed.')
      return child.data
    }
    if (action === 'pin') {
      if (typeof value !== 'boolean') throw Error('Invalid pin setting.')
      await lib.update(id,{pinned:value})
      if (!current(lib) || child.window.isDestroyed()) return
      child.window.setAlwaysOnTop(value)
      if(child.data){child.data={...child.data,pinned:value};child.window.webContents.send('nextspace:floatUpdated',child.data)}
      invalidateChild(child);return
    }
    if (action==='previews') {
      if (row.page!=='notes' || row.generation!==value?.generation || child.data?.config.generation!==row.generation ||
        !Array.isArray(value.ids) || value.ids.length>24) throw Error('This Notes window changed.')
      const visible=new Set(child.data.view.rows.filter(item=>item.kind==='note').map(item=>item.recordId))
      if(value.ids.every(id=>visible.has(id)))scheduleNotes(value.ids)
      return
    }
    if(action==='setNoteFolder'){
      const {folder,generation}=value||{}
      if(row.page!=='notes'||row.options?.noteId||row.generation!==generation||child.data?.config.generation!==generation ||
          child.data.view.state==='unavailable'||folder!==undefined && folder!=='' && !child.data.view.noteFolders?.includes(folder))throw Error('This Notes folder is unavailable.')
      await lib.setNoteFolder(id,generation,folder)
      if(current(lib)&&children.get(id)===child)invalidateChild(child)
      return
    }
    if (action === 'foldGroup') {
      if (row.page !== 'list' || child.data?.config.generation !== value?.generation ||
          !child.data?.view.rows.some(item=>item.type==='heading' && item.id===value.heading)) {
        throw Error('This List changed. Choose the group again.')
      }
      await lib.setListGroupCollapsed(id,value.generation,value.heading,value.collapsed)
      if (current(lib) && children.get(id)===child) invalidateChild(child)
      return
    }
    const checked = config(row), opts = options(), snapshot = readable(getState())
    const requested = action==='date' ? {action:'date',date:value} :
      value===undefined ? {action:'open'} : {action:'item',recordId:value}
    const intent = {widgetId:checked.widgetId,generation:checked.generation,accountKey:opts.accountKey,...requested}
    const started=child.revision
    const navigation = await projector().run(snapshot,[checked],opts,intent)
    if(!current(lib) || children.get(id)!==child || started!==child.revision)throw Error('The window changed. Select the item again.')
    if (!navigation.ok) throw Error(navigation.message || 'This item is unavailable.')
    if (action==='sticky') {
      if (row.page!=='notes' || availableRecord(getState(),value)?.kind!=='note') throw Error('This note is unavailable.')
      const session=items
      await session.ready
      if (!current(lib) || children.get(id)!==child || started!==child.revision) throw Error('This window changed.')
      const existing=session.windows.find(row=>row.recordId===value || row.id===value)
      const noteId=existing?.id || value
      await session.add(noteId,row.scopeId)
      if (current(lib)) await open(noteId,{item:true})
      return
    }
    pendingAction = {id,payload:{action:intent,config:checked,accountKey:opts.accountKey}}
    showMain(); getMain()?.webContents.send('nextspace:floatingNavigation')
  }
  for (const act of ['read','pin','close','navigate','sticky','previews','date','configure','foldGroup','setNoteFolder','openCapture','external']) ipcMain.handle('nextspace:float:'+act,(event,value)=>childAction(event,act,value))
  function checkItemNavigation(child,recordId,snapshot) {
    if (children.get(itemKey(child.id))!==child) return null
    const card=availableRecord(snapshot,child.recordId)
    if (!card) return null
    if (recordId===card.id) return card
    // Revalidate the parent assignment at the time of this action.
    const record=availableRecord(snapshot,recordId)
    if (!record || card.kind!=='card') return null
    const view=floatingItems(readable(snapshot),[card.id])[0]
    return [...view?.subtasks||[],...view?.dependencies||[]].some(row=>row.id===record.id) ? record : null
  }
  async function itemAction(event,action,value) {
    const lib=library
    const child=[...children.values()].find(child=>child.item && security.trustedSender(event,child.window.webContents,entry(true)))
    if (!current(lib) || !child) throw Error('Item window access denied.')
    if(action==='openCapture')return openCapture(child,lib,value)
    if(action==='external')return captureOperation(action,value,captureContext(child,lib,value?.generation))
    if(action==='setShowPriorityQuadrant') {
      if(typeof value!=='boolean'||!['task','card'].includes(child.data?.record?.kind)) throw Error('This item cannot display a priority quadrant.')
      await items.update(child.id,{showPriorityQuadrant:value})
      if(current(lib)&&children.get(itemKey(child.id))===child){
        invalidateChild(child)
        while(current(lib)&&children.get(itemKey(child.id))===child&&child.prepared!==child.revision) await publish()
      }
      return
    }
    if (action==='close') {child.closeAccepted=true;child.window.close(); return}
    if (action==='pin') {
      if (typeof value!=='boolean') throw Error('Invalid pin setting.')
      await items.update(child.id,{pinned:value})
      if (current(lib) && !child.window.isDestroyed()) {child.window.setAlwaysOnTop(value);invalidateChild(child)}
      return
    }
    if (action==='read') {
      while(current(lib) && children.get(itemKey(child.id))===child && !child.data) await publish()
      if (!current(lib) || children.get(itemKey(child.id))!==child || !child.data) throw Error('This item window closed.')
      return child.data
    }
    if (['readNote','readNoteTags','saveNote','completeTask','saveChecklist','saveDescription'].includes(action)) {
      const expected=action==='completeTask'?'task':action==='saveChecklist'?'card':'note'
      const guard=()=>{
        if (!current(lib) || children.get(itemKey(child.id))!==child || child.window.isDestroyed()) throw Error('This item window closed.')
        const record=availableRecord(getState(),child.recordId)
        if (!record || record.id!==value?.id || (action==='saveDescription'?!['card','event','task'].includes(record.kind):record.kind!==expected)) throw Error('This item is unavailable.')
        return record.id
      }
      guard()
      if (!itemOperation) throw Error('This item cannot be edited in this window.')
      return itemOperation(action,value,guard)
    }
    const snapshot=getState()
    const record=checkItemNavigation(child,value,snapshot)
    if (!record) throw Error('This item is unavailable.')
    pendingItem={child,recordId:record.id}
    showMain();getMain()?.webContents.send('nextspace:itemWindowNavigation')
  }
  for (const act of ['read','pin','close','navigate','readNote','readNoteTags','saveNote','completeTask','saveChecklist','saveDescription','setShowPriorityQuadrant','openCapture','external']) ipcMain.handle('nextspace:item:'+act,(event,value)=>itemAction(event,act,value))
  tray = new Tray(icon)
  tray.setToolTip('NextGlance'); tray.on('click',showMain); trayMenu()
  app.on('before-quit',event=>{
    if (quitReady || !library) {quitting=true;return}
    event.preventDefault()
    if (quitting) return
    quitting = true
    const bounds = new Map([...children].map(([id,child])=>[id,child.window.getNormalBounds()]))
    // Close and resize saves can still be queued when the tray Quit is clicked.
    // Wait for their atomic writes and capture the final geometry before exit.
    const saveBounds=(store,key)=>store.change(rows=>rows.some(row=>bounds.has(key(row.id))) ? rows.map(row=>bounds.has(key(row.id))?{...row,bounds:bounds.get(key(row.id))}:row) : rows)
    void Promise.all([saveBounds(library,id=>id),saveBounds(items,itemKey)])
      .catch(report).finally(()=>{quitReady=true;app.quit()})
  })
  const themeChanged=()=>{if(children.size)invalidate()}
  nativeTheme?.on('updated',themeChanged)
  app.on('will-quit',()=>{nativeTheme?.off('updated',themeChanged);stopProjection();tray.destroy()})
  return {activate,observe,showMain,noteTagsChanged(){if([...children.values()].some(child=>child.data?.view?.page==='notes'))scheduleNotes()},
    async confirmItemIdentity(account,provisionalId,id) {
      if (account!==owner || !items) throw Error('The active account changed.')
      const session=items
      await session.ready
      if (account!==owner || items!==session) throw Error('The active account changed.')
      const row=session.windows.find(row=>(row.recordId || row.id)===provisionalId)
      if (!row) return
      await session.update(row.id,{recordId:id})
      const child=account===owner && children.get(itemKey(row.id))
      if (child) {child.recordId=id;invalidateChild(child)}
    },
    closeMain(event){if (!quitting){event.preventDefault();getMain().hide()}},
    cancelQuit(){quitting=quitReady=false;showMain()},
    sessionEnding,
    plannerSaved(){if (children.size)observe(getState())},
  }
}
