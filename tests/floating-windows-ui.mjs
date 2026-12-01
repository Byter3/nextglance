import assert from 'node:assert/strict'
import path from 'node:path'
import {chromium} from 'playwright'
import {createServer} from 'vite'
import {plannerFixture} from './fixtures.mjs'
import {widgetCatalog} from '@nextspace/core/widgets.mjs'

const server=await createServer({configFile:path.resolve(import.meta.dirname,'../win/vite.config.ts'),cacheDir:path.resolve(import.meta.dirname,'../.runtime/floating-manager-ui/vite'),server:{host:'127.0.0.1',port:0},logLevel:'error'})
let browser
try {
  await server.listen()
  browser=await chromium.launch({headless:true,channel:'msedge'})
  const page=await browser.newPage({viewport:{width:1440,height:940}})
  const state=plannerFixture()
  state.records[0].tags=['Delivery']
  await page.addInitScript(({state,catalog})=>{
    const definitions=[]
    window.fixtureIntents=[]
    window.fixtureCatalog=catalog
    window.workspaceApi={
      getState:async()=>structuredClone(state),
      listFloatingWindows:async()=>structuredClone(definitions),
      listFloatingWindowOptions:async()=>structuredClone(window.fixtureCatalog),
      createFloatingWindow:async draft=>{
        window.fixtureIntents.push(draft)
        definitions.push({...draft,id:'fixture-window',open:true})
        return structuredClone(definitions)
      },
      updateFloatingWindow:async(id,draft)=>{
        window.fixtureIntents.push({id,draft})
        Object.assign(definitions.find(row=>row.id===id),draft)
        return structuredClone(definitions)
      },
      openFloatingWindow:async id=>{window.fixtureIntents.push(id);return structuredClone(definitions)},
      removeFloatingWindow:async id=>{window.fixtureIntents.push(id);definitions.length=0;return []},
    }
  },{state,catalog:widgetCatalog(state,{accountKey:'fixture'})})
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port)
  await page.getByRole('button',{name:'Open navigation',exact:true}).click()
  await page.getByRole('button',{name:'Floating windows',exact:true}).click()
  const dialog=page.getByRole('dialog',{name:'Floating windows'})
  await dialog.getByRole('combobox',{name:'Space',exact:true}).selectOption('space-work')
  await dialog.getByRole('combobox',{name:'Page',exact:true}).selectOption('calendar')
  for(const name of ['Calendar events','Tasks','Deck cards'])assert.equal(await dialog.getByRole('checkbox',{name,exact:true}).isChecked(),true)
  await dialog.getByLabel('Name',{exact:true}).fill('Delivery week')
  await dialog.getByRole('radio',{name:'Selected sources',exact:true}).check()
  await dialog.getByRole('checkbox',{name:/Freelance tasks/}).check()
  await dialog.getByRole('button',{name:'Filters',exact:true}).click()
  await dialog.getByRole('searchbox',{name:'Search text'}).fill('review')
  await dialog.getByRole('combobox',{name:'Assignment'}).selectOption('me')
  await dialog.getByRole('checkbox',{name:'Include unassigned'}).uncheck()
  await dialog.locator('summary').filter({hasText:'Tags'}).click()
  await dialog.getByRole('checkbox',{name:'Delivery',exact:true}).check()
  await dialog.getByRole('button',{name:'Layout',exact:true}).click()
  await dialog.getByRole('combobox',{name:'Calendar layout'}).selectOption('month')
  await dialog.getByRole('combobox',{name:'Density'}).selectOption('comfortable')
  await dialog.getByRole('combobox',{name:'Theme'}).selectOption('dark')
  await dialog.getByRole('slider',{name:'Background transparency'}).fill('43')
  await dialog.getByRole('button',{name:'Creation',exact:true}).click()
  await dialog.getByRole('combobox',{name:'Task list',exact:true}).selectOption({label:'Freelance tasks'})
  await dialog.getByRole('button',{name:'Create window'}).click()
  await dialog.getByText('Delivery week',{exact:true}).waitFor()
  await dialog.getByRole('button',{name:'Close dialog'}).click()
  // The native gear opens this exact saved definition. A stale selection must
  // stay restricted even when the source has disappeared from the new catalog.
  await page.evaluate(()=>{
    window.fixtureCatalog.sources=window.fixtureCatalog.sources.filter(row=>row.id!=='tasks-work')
    window.dispatchEvent(new CustomEvent('nextspace:floatingSettings',{detail:'fixture-window'}))
  })
  await dialog.getByRole('heading',{name:'Edit window'}).waitFor()
  assert.equal(await dialog.getByRole('checkbox',{name:'Unavailable source'}).isChecked(),true)
  if(process.env.NEXTGLANCE_SETTINGS_SCREENSHOT)await dialog.screenshot({path:process.env.NEXTGLANCE_SETTINGS_SCREENSHOT})
  await dialog.getByRole('checkbox',{name:'Unavailable source'}).click()
  await dialog.getByRole('button',{name:'Creation',exact:true}).click()
  assert.equal(await dialog.getByRole('combobox',{name:'Task list',exact:true}).locator('option:checked').innerText(),'Unavailable destination')
  await dialog.getByRole('button',{name:'Save changes'}).click()
  await dialog.getByRole('button',{name:'Edit Delivery week'}).click()
  assert.equal(await dialog.getByRole('radio',{name:'Selected sources'}).isChecked(),true)
  await dialog.getByText('No sources selected.',{exact:false}).waitFor()
  await dialog.getByRole('button',{name:'Open Delivery week'}).click()
  await dialog.getByRole('button',{name:'Remove Delivery week'}).click()
  await dialog.getByText('Delivery week',{exact:true}).waitFor({state:'detached'})
  const options={sourceMode:'selected',collectionIds:['tasks-work'],query:'review',assignment:'me',includeUnassigned:false,tagNames:['Delivery'],
    calendarLayout:'month',density:'comfortable',theme:'dark',transparency:43,creationDefaults:{task:{collectionId:'tasks-work'}}}
  const original={title:'Delivery week',page:'calendar',scopeId:'space-work',options}
  assert.deepEqual(await page.evaluate(()=>window.fixtureIntents),[original,{id:'fixture-window',draft:{...original,options:{...options,collectionIds:[]}}},'fixture-window','fixture-window'])
  await dialog.getByLabel('Name',{exact:true}).fill('Studio board')
  await dialog.getByRole('combobox',{name:'Page',exact:true}).selectOption('board')
  await dialog.getByRole('button',{name:'Layout',exact:true}).click()
  await dialog.getByRole('combobox',{name:'Board statuses'}).selectOption('native')
  await dialog.getByRole('checkbox',{name:'Group linked tasks with Deck cards'}).uncheck()
  await dialog.getByRole('button',{name:'Creation',exact:true}).click()
  await dialog.getByRole('combobox',{name:'Deck board and stack'}).selectOption({label:'Freelance board · Review'})
  await dialog.getByRole('button',{name:'Create window'}).click()
  await dialog.getByRole('button',{name:'Edit Studio board'}).click()
  await dialog.getByRole('button',{name:'Layout',exact:true}).click()
  assert.equal(await dialog.getByRole('combobox',{name:'Board statuses'}).inputValue(),'native')
  assert.equal(await dialog.getByRole('checkbox',{name:'Group linked tasks with Deck cards'}).isChecked(),false)
  await dialog.getByRole('combobox',{name:'Page',exact:true}).selectOption('timeline')
  await dialog.getByRole('checkbox',{name:'Hide unscheduled work'}).check()
  await dialog.getByRole('button',{name:'Save changes'}).click()
  const updated=await page.evaluate(()=>window.fixtureIntents.at(-1))
  assert.equal(updated.draft.page,'timeline')
  assert.equal(updated.draft.options.hideUnscheduled,true)
  assert.deepEqual(updated.draft.options.creationDefaults.card,{collectionId:'deck-work',stackId:'stack-review'})
  console.log('The Windows manager created, edited from the floating gear, reopened and removed a scoped Calendar and edited Board/Timeline controls. Source restrictions, filters, appearance and creation defaults survived editing.')
} finally {
  await browser?.close()
  await server.close()
}
