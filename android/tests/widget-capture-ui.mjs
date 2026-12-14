/** Real Android-mode shared composer with a held restore and no live account. */
import assert from 'node:assert/strict'
import path from 'node:path'
import {chromium} from 'playwright'
import {createServer} from 'vite'
import {normalizeWidgetConfig} from '@nextspace/core/widgets.mjs'
import {plannerFixture} from '../../tests/fixtures.mjs'

const root=path.resolve(import.meta.dirname,'../..')
const server=await createServer({configFile:path.join(root,'win/vite.config.ts'),server:{host:'127.0.0.1',port:0,strictPort:false,hmr:false},logLevel:'error',optimizeDeps:{noDiscovery:true}})
let browser,page
try {
  await server.listen()
  const origin='http://127.0.0.1:'+server.httpServer.address().port
  browser=await chromium.launch({headless:true,channel:'msedge'})
  page=await browser.newPage({viewport:{width:430,height:940},hasTouch:true})
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  page.setDefaultTimeout(7500)
  const state=plannerFixture()
  const calendar=state.collections.find(row=>row.id==='calendar-work')
  assert.ok(calendar)
  state.workspace.planner.scopeId='all'
  Object.assign(state,{
    connection:{connected:false,serverUrl:'https://cloud.example.test',username:'fixture',authorizationMethod:'direct'},
    metadata:{ready:false},deviceSync:{...state.deviceSync,restoring:true,online:false},
    nativeWriteSources:[],nativeOperations:[],queuedNativeOperations:['createEvent'],
    statuses:[{source:'calendar',state:'connected',cached:true}],records:[],
    collections:[{...calendar,readonly:true,localEdit:true},{...calendar,id:'other-calendar',title:'Other',readonly:true,localEdit:true}],
  })
  const config=normalizeWidgetConfig({widgetId:4,accountKey:'fixture',page:'calendar',scopeId:'all',sourceMode:'selected',
    collectionIds:[calendar.id],kinds:['event'],creationDefaults:{event:{collectionId:calendar.id}}})
  const launch={action:{widgetId:4,accountKey:'fixture',generation:config.generation,action:'create',kind:'event'},config,accountKey:'fixture'}
  await page.addInitScript(({state,launch})=>{
    Object.defineProperty(navigator,'onLine',{value:false})
    window.__creates=[]
    window.__takeWidget=async()=>{const result=launch;launch=null;return result}
    window.workspaceApi={
      getState:async()=>structuredClone(state),
      refresh:()=>new Promise(()=>{}),syncWorkspace:()=>new Promise(()=>{}),
      createEvent:async value=>{
        window.__creates.push(structuredClone(value))
        const row={...value,id:'local-event',kind:'event',source:'calendar',readonly:true}
        return structuredClone({...state,createdRecordId:row.id,records:[row],revision:state.revision+1})
      },
    }
  },{state,launch})
  const entry=JSON.stringify('/@fs/'+path.join(root,'packages/ui/src/index.ts').replaceAll('\\','/'))
  await page.route('**/*',route=>{
    if(route.request().url()===origin+'/src/main.ts')return route.fulfill({contentType:'application/javascript',body:
      'import {mountNextspace} from '+entry+';window.__vm=mountNextspace(window.workspaceApi,"#app",{mobileHost:true,nativeConnection:true,nativeActivityLifecycle:true,canMutateNative:false,nativeOperations:["createEvent"],takeWidgetAction:window.__takeWidget});'})
    return route.request().url().startsWith(origin)?route.continue():route.abort()
  })
  await page.goto(origin,{waitUntil:'domcontentloaded',timeout:60000})
  const form=page.locator('.create-item-form')
  await form.waitFor()
  assert.equal(await form.getByLabel('Item type',{exact:true}).inputValue(),'event')
  const destination=form.getByRole('combobox',{name:'Calendar',exact:true})
  assert.equal(await destination.inputValue(),calendar.id)
  assert.deepEqual(await destination.locator('option').evaluateAll(rows=>rows.map(row=>row.value)),['',calendar.id])
  await form.getByLabel('Title',{exact:true}).fill('Quick booking')
  await form.getByRole('button',{name:'Create event',exact:true}).click()
  await form.waitFor({state:'hidden'})
  const output=await page.evaluate(()=>({creates:window.__creates,restoring:window.__vm.$.setupState.state.deviceSync.restoring}))
  assert.equal(output.restoring,true)
  assert.equal(output.creates.length,1)
  assert.equal(output.creates[0].collectionId,calendar.id)
  assert.equal(output.creates[0].requireRemote,false)
  assert.deepEqual(errors,[])
  console.log('PASS Android Calendar widget creates one local event during offline indexed restore')
}catch(error){
  if(page)console.error(await page.locator('body').innerText().then(text=>text.slice(-1200)))
  throw error
}finally{await browser?.close();await server.close()}
