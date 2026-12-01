/** Run against a Vite dev server or the finished unpacked executable. Neither path builds the UI. */
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,rm,readFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {execFileSync} from 'node:child_process'
import path from 'node:path'
import {_electron as electron} from 'playwright'
import {createServer} from 'vite'
import {WorkspaceStore,accountScope,atomicWriteJson} from '@nextspace/nextcloud-node/workspace.mjs'
import {plannerFixture} from '../../tests/fixtures.mjs'

const root=path.resolve(import.meta.dirname,'../..'), runtime=path.join(root,'.runtime')
await mkdir(runtime,{recursive:true})
const profile=await mkdtemp(path.join(runtime,'floating-smoke-'))
const fixture=plannerFixture()
fixture.workspace.appearance.mode='dark'
// Exercise the real hamburger against a saved, offline fixture account.
const username='fixture-user',serverUrl='https://floating.example.invalid',scope=accountScope(serverUrl,username)
await WorkspaceStore.open({dataDir:profile,scope,initialState:fixture})
await atomicWriteJson(path.join(profile,'active-account.json'),{schemaVersion:1,scope,serverUrl,username})
const legacyId='12345678-9123-4123-a123-123456789012'
await atomicWriteJson(path.join(profile,'workspaces',scope,'floating-windows.json'),{version:1,windows:[{
  id:legacyId,title:'Existing calendar',scopeId:'space-work',page:'calendar',open:false,pinned:true,
  bounds:{x:72,y:68,width:570,height:420},
}]})
const require=createRequire(import.meta.url), packaged=process.argv.includes('--packaged')
const env={...process.env,NEXTSPACE_DATA_DIR:profile}
delete env.ELECTRON_RUN_AS_NODE
delete env.NEXTSPACE_DEV_URL
let server,app,main
const errors=[]
async function launch() {
  app=await electron.launch({executablePath:packaged?path.join(root,'win/release/win-unpacked/NextGlance.exe'):require('electron'),
    args:packaged?[]:[path.join(root,'win')],cwd:root,env,timeout:60000})
  const first=await app.firstWindow()
  main=first.url().includes('floating.html')?await app.waitForEvent('window',{predicate:page=>!page.url().includes('floating.html')}):first
  await main.waitForFunction(()=>typeof window.workspaceApi?.listFloatingWindows==='function')
  main.on('pageerror',err=>errors.push(err.message))
}
const call=(method,...args)=>main.evaluate(([name,...values])=>window.workspaceApi[name](...values),[method,...args])
async function childFor(title) {
  let child
  await main.waitForFunction(async name=>(await window.workspaceApi.listFloatingWindows()).some(row=>row.title===name&&row.open),title)
  for(let i=0;i<100&&!child;i++) {
    for (const page of app.windows()) if (page!==main && (await page.title().catch(()=>''))===title+' — NextGlance') child=page
    if(!child)await new Promise(resolve=>setTimeout(resolve,100))
  }
  assert.ok(child,'Floating renderer opened')
  child.on('pageerror',err=>errors.push(err.message))
  await child.getByRole('heading',{name:title,exact:true}).waitFor()
  return child
}
async function verifyDesktopBackdrop(panel) {
  const {glass}=await panel.evaluate(()=>window.floatingView.read())
  if (!glass) {console.log('Native transparency is unavailable on this system.');return}
  // Sample only one pixel in our own empty widget, with a solid synthetic
  // window behind it. Renderer screenshots omit the DWM composition.
  const handles=await app.evaluate(async({BrowserWindow,screen})=>{
    const front=BrowserWindow.getAllWindows().find(win=>win.webContents.getURL().includes('floating.html'))
    const area=screen.getPrimaryDisplay().workArea
    front.setBounds({x:area.x+Math.round(area.width/2)-250,y:area.y+Math.round(area.height/2)-180,width:500,height:360})
    const back=new BrowserWindow({...front.getBounds(),frame:false,show:false})
    await back.loadURL('data:text/html,<body style="background:rgb(235,50,45)">')
    globalThis.fixtureMaterialBacking=back
    back.show();front.show();front.focus()
    const handle=win=>Number(win.getNativeWindowHandle().readBigUInt64LE())
    return {front:handle(front),back:handle(back)}
  })
  // Test windows may run on a scaled display, and Electron's DIP rectangles
  // aren't physical capture coordinates. Get the rectangle and z-order from DWM.
  const sample=()=>{
    assert.ok(Number.isSafeInteger(handles.front)&&Number.isSafeInteger(handles.back))
    const command=`Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @"
using System;
using System.Drawing;
using System.Runtime.InteropServices;
public static class FixtureGlass {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out Rectangle r);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint flags);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(Point p);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x,int y,int w,int height,uint flags);
}
"@
[void][FixtureGlass]::SetProcessDPIAware()
$front=[IntPtr]::new(${handles.front})
$back=[IntPtr]::new(${handles.back})
[void][FixtureGlass]::SetWindowPos($back,[IntPtr]::new(-1),0,0,0,0,19)
[void][FixtureGlass]::SetWindowPos($front,[IntPtr]::new(-1),0,0,0,0,19)
$rect=[Drawing.Rectangle]::Empty
[void][FixtureGlass]::GetWindowRect($front,[ref]$rect)
# Win32 RECT stores right and bottom in the fields represented by Width and Height.
$x=[int]($rect.X+($rect.Width-$rect.X)*.65)
$y=[int]($rect.Y+($rect.Height-$rect.Y)*.65)
Start-Sleep -Milliseconds 150
$hit=[FixtureGlass]::GetAncestor([FixtureGlass]::WindowFromPoint([Drawing.Point]::new($x,$y)),2)
if($front -ne $hit) { throw "Fixture surface is occluded (point $x,$y)" }
$b=[Drawing.Bitmap]::new(1,1)
$g=[Drawing.Graphics]::FromImage($b)
$g.CopyFromScreen($x,$y,0,0,$b.Size)
$b.GetPixel(0,0).ToArgb().ToString("X8")
$g.Dispose()
$b.Dispose()`
    return Number.parseInt(execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{windowsHide:true,encoding:'utf8'}).trim(),16)
  }
  try{
    await new Promise(done=>setTimeout(done,400))
    const red=sample()
    await app.evaluate(()=>globalThis.fixtureMaterialBacking.webContents.executeJavaScript('document.body.style.background="rgb(40,70,230)"'))
    await new Promise(done=>setTimeout(done,400))
    const blue=sample()
    assert.ok(((red>>>16)&255)>((blue>>>16)&255)+3 && (blue&255)>(red&255)+3,
      'Desktop underlay must show through the widget tint ('+red.toString(16)+' → '+blue.toString(16)+')')
    console.log('Verified native acrylic over red and blue fixture backgrounds:',red.toString(16),blue.toString(16))
  }finally{await app.evaluate(()=>{globalThis.fixtureMaterialBacking.destroy();delete globalThis.fixtureMaterialBacking})}
}
try {
  if(!packaged) {
    server=await createServer({configFile:path.join(root,'win/vite.config.ts'),server:{host:'127.0.0.1',port:5187,strictPort:false},logLevel:'error'})
    await server.listen()
    env.NEXTSPACE_DEV_URL='http://127.0.0.1:'+server.httpServer.address().port+'/'
  }
  await launch()
  await call('openFloatingWindow',legacyId)
  const legacy=await childFor('Existing calendar')
  const readLegacy=()=>legacy.evaluate(()=>window.floatingView.read())
  assert.deepEqual((await readLegacy()).config.kinds,['event','task','card'])
  assert.ok((await readLegacy()).view.calendarGrid.timed.some(block=>block.kind==='task'))
  await legacy.getByRole('button',{name:'Configure window'}).click()
  const preferences=main.getByRole('dialog',{name:'Floating windows'})
  await preferences.getByRole('heading',{name:'Edit window'}).waitFor()
  assert.equal(await preferences.getByRole('textbox',{name:'Name'}).inputValue(),'Existing calendar')
  await preferences.getByRole('textbox',{name:'Name'}).fill('Edited calendar')
  await preferences.getByRole('button',{name:'Save changes'}).click()
  await legacy.getByRole('heading',{name:'Edited calendar',exact:true}).waitFor()
  const [updated]=await call('listFloatingWindows')
  assert.equal(updated.id,legacyId);assert.ok(updated.open)
  await call('updateFloatingWindow',legacyId,{...updated,options:{sourceMode:'selected',collectionIds:[],transparency:50}})
  await legacy.getByText('No sources are selected.',{exact:false}).waitFor()
  if(process.argv.includes('--check-glass'))await verifyDesktopBackdrop(legacy)
  await call('removeFloatingWindow',legacyId)
  await main.keyboard.press('Escape')
  await preferences.waitFor({state:'hidden'})
  await main.getByRole('button',{name:'Open navigation',exact:true}).click()
  await main.getByRole('button',{name:'Floating windows',exact:true}).click()
  const manager=main.getByRole('dialog',{name:'Floating windows'})
  await manager.getByRole('combobox',{name:/^Page/}).selectOption('list',{timeout:5000}).catch(async cause=>{throw Error((await manager.ariaSnapshot()).slice(0,2000),{cause})})
  await manager.getByRole('textbox',{name:/^Name/}).fill('Today’s tasks')
  await main.getByRole('button',{name:'Create window',exact:true}).click()
  await main.getByRole('button',{name:'Open Today’s tasks',exact:true}).waitFor()
  const rows=await call('listFloatingWindows')
  assert.equal(rows.length,1);const id=rows[0].id
  let child=await childFor('Today’s tasks')
  assert.equal(await child.evaluate(()=>typeof window.workspaceApi),'undefined')
  assert.equal(await child.evaluate(()=>typeof window.require),'undefined')
  assert.equal(await main.evaluate(()=>typeof window.floatingView),'undefined')
  const firstTask=await child.locator('.item strong').first().textContent()
  assert.ok(fixture.records.some(row=>row.title===firstTask))
  await child.locator('.item').first().click()
  await main.getByRole('complementary',{name:'Item details'}).getByText(firstTask,{exact:true}).first().waitFor()
  const firstGroup=child.locator('.list-group-heading button').first()
  const groupName=await firstGroup.textContent()
  await firstGroup.click()
  await child.waitForFunction(()=>window.floatingView.read().then(p=>p.config.collapsedListGroups?.length===1))
  assert.equal(await firstGroup.getAttribute('aria-expanded'),'false')
  await child.getByRole('button',{name:'Unpin window'}).click()
  await child.getByRole('button',{name:'Pin window on top'}).waitFor()
  await app.evaluate(({BrowserWindow})=>{
    const floating=BrowserWindow.getAllWindows().find(win=>win.webContents.getURL().includes('floating.html'))
    if (floating.isAlwaysOnTop())throw Error('The native window was still pinned.')
    floating.setBounds({x:40,y:48,width:420,height:340})
  })
  await call('openFloatingWindow',id)
  assert.equal(app.windows().length,2)
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().find(win=>!win.webContents.getURL().includes('floating.html')).close())
  assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().find(win=>!win.webContents.getURL().includes('floating.html')).isVisible()),false)
  await child.getByRole('button',{name:'Open in NextGlance'}).click()
  assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().find(win=>!win.webContents.getURL().includes('floating.html')).isVisible()),true)
  await app.close();app=undefined
  await launch();child=await childFor('Today’s tasks')
  const restoredGroup=child.locator('.list-group-heading button').first()
  assert.equal(await restoredGroup.textContent(),groupName)
  assert.equal(await restoredGroup.getAttribute('aria-expanded'),'false')
  await restoredGroup.click()
  await child.locator('.item strong').filter({hasText:firstTask}).first().waitFor()
  await child.getByRole('button',{name:'Pin window on top'}).waitFor()
  const bounds=await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().find(win=>win.webContents.getURL().includes('floating.html')).getBounds())
  assert.equal(bounds.width,420);assert.equal(bounds.height,340)
  await child.getByRole('button',{name:'Close window',exact:true}).click()
  await main.waitForFunction(async()=>(await window.workspaceApi.listFloatingWindows()).every(row=>!row.open))
  await call('openFloatingWindow',id);child=await childFor('Today’s tasks')
  await call('removeFloatingWindow',id);assert.deepEqual(await call('listFloatingWindows'),[])
  for(const kind of ['timeline','overview','board','calendar']){
    const title={timeline:'Production timeline',overview:'Studio overview',board:'Production board',calendar:'Studio calendar'}[kind]
    const [window]=await call('createFloatingWindow',{title,page:kind,scopeId:'space-work'})
    const panel=await childFor(title), data=await panel.evaluate(()=>window.floatingView.read())
    assert.ok(data.view.rows.length,kind+' has work')
    if(['timeline','overview'].includes(kind))await panel.locator('.track button').first().waitFor()
    if(['calendar','overview'].includes(kind))await panel.locator('.calendar').waitFor()
    if(kind==='board')await panel.locator('.board .item').first().waitFor()
    if(kind==='timeline'){
      const dir=path.join(runtime,'floating-windows-verification')
      await mkdir(dir,{recursive:true})
      await panel.screenshot({path:path.join(dir,'floating-timeline.png')})
    }
    await call('removeFloatingWindow',window.id)
  }
  const disk=JSON.parse(await readFile(path.join(profile,'workspaces',scope,'floating-windows.json'),'utf8'))
  assert.deepEqual(disk.windows,[])
  assert.deepEqual(errors,[])
  console.log('Passed Windows floating projection, separate sandbox, scoped item action, close to tray, foreground, pin, restart, geometry and removal.')
} finally {
  await app?.close().catch(()=>{})
  await server?.close()
  assert.equal(path.dirname(path.resolve(profile)),runtime)
  await rm(profile,{recursive:true,force:true,maxRetries:3}).catch(()=>{})
}
