import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'vite'
import vue from '@vitejs/plugin-vue'
import {chromium} from 'playwright'
import {fileURLToPath} from 'node:url'
import {createRequire} from 'node:module'
import {mkdir} from 'node:fs/promises'
import {plannerFixture} from './fixtures.mjs'
import {formattingNote} from './fixtures/note-formatting.mjs'
import {markdownEquivalent} from '@nextspace/core/markdown.mjs'

test('native Deck creation works during partial refresh and tablet inspector stays above Board layers',async()=>{
  const operations=['createCard','updateDescription','readDeckCommentAvatar'],fixture=plannerFixture()
  Object.assign(fixture.records.find(record=>record.id==='card-mine'),{
    body:formattingNote, assigneeIds:['fixture-user','Sam Lee'], assignmentCount:2,
  })
  fixture.nativeOperations=operations;fixture.nativeWriteSources=['deck'];fixture.metadata={ready:true}
  fixture.statuses=fixture.statuses.map(status=>({...status,state:'error'}))
  fixture.workspace.planner.view='board';fixture.workspace.appearance.mode='dark'
  const entry=`import {mountNextspace} from '/src/index.ts'; mountNextspace(window.workspaceApi,'#app',{mobileHost:true,canMutateNative:false,nativeOperations:${JSON.stringify(operations)},subscribe:listener=>{window.__publishState=listener;return ()=>{}}})`
  const uiRequire=createRequire(new URL('../packages/ui/package.json',import.meta.url))
  const server=await createServer({root:fileURLToPath(new URL('../packages/ui',import.meta.url)),cacheDir:fileURLToPath(new URL('../.runtime/edit14-vite',import.meta.url)),configFile:false,resolve:{alias:{vue:uiRequire.resolve('vue/dist/vue.runtime.esm-bundler.js')}},plugins:[vue(),{name:'deck-edit-fixture',resolveId:id=>id==='virtual:deck-edit-fixture'?'\0deck-edit-fixture':undefined,load:id=>id==='\0deck-edit-fixture'?entry:undefined}],appType:'custom',server:{host:'127.0.0.1',port:0,watch:null},logLevel:'error',optimizeDeps:{noDiscovery:true,include:['vue',...Object.keys(uiRequire('./package.json').dependencies).filter(name=>!name.startsWith('@nextspace/'))]}})
  server.middlewares.use((req,res,next)=>{if(req.url==='/edit14'){res.setHeader('Content-Type','text/html');res.end('<html><meta name="viewport" content="width=device-width, initial-scale=1"><body><div id="app"></div><script type="module" src="/@id/__x00__deck-edit-fixture"></script></body></html>')}else next()})
  let browser
  try{
    await server.listen();browser=await chromium.launch({headless:true,channel:'msedge'})
    const page=await browser.newPage({viewport:{width:900,height:1200},hasTouch:true})
    page.setDefaultTimeout(15000)
    const errors=[];page.on('pageerror',error=>errors.push(error.message))
    await page.addInitScript(({fixture})=>{
      const state=structuredClone(fixture);window.__writes=[];window.__avatarReads=[]
      const read=async()=>structuredClone(state)
      window.__deckReachable=reachable=>{
        const deck=state.statuses.find(status=>status.source==='deck')
        Object.assign(deck,{state:reachable?'connected':'error',errorCode:reachable?undefined:'NETWORK'})
        window.__publishState(structuredClone(state))
      }
      window.workspaceApi={getState:read,refresh:read,openExternal:async()=>{},resumeSync:async()=>{},
        readDeckCommentAvatar:async ({id,actorId})=>{
          window.__avatarReads.push({id,actorId})
          const png=actorId==='Sam Lee'?'iVBORw0KGgo=':'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC'
          return {dataUrl:'data:image/png;base64,'+png}
        },
        updateDescription:async input=>{window.__writes.push(input);state.records.find(item=>item.id===input.id).body=input.description;return read()},
        createCard:async input=>{window.__writes.push(input);const record={id:'created-fixture-card',source:'deck',kind:'card',collectionId:input.collectionId,stackId:input.stackId,title:input.title,body:input.description,assigneeIds:['fixture-user'],assignmentKnown:true,assignmentCount:1};state.records.push(record);return {...await read(),createdRecordId:record.id}},
      }
    },{fixture})
    const port=server.httpServer.address().port
    await page.goto(`http://127.0.0.1:${port}/edit14`)
    await page.locator('.board-view').waitFor()
    assert.deepEqual(await page.evaluate(()=>window.__avatarReads),[])
    await page.getByRole('button',{name:'New item',exact:true}).click()
    await page.getByLabel('Item type',{exact:true}).selectOption('card')
    assert.equal(await page.getByLabel('Item type',{exact:true}).inputValue(),'card')
    await page.getByRole('button',{name:'Cancel',exact:true}).click()
    await page.locator('.page-options-toggle').click()
    await page.getByRole('combobox',{name:'Board source',exact:true}).selectOption('deck-work')
    await page.getByRole('button',{name:'Create card',exact:true}).click()
    await page.getByLabel('Item type',{exact:true}).waitFor()
    assert.equal(await page.getByRole('combobox',{name:'Deck board',exact:true}).inputValue(),'deck-work')
    await page.getByLabel('Title',{exact:true}).fill('Fixture assignment')
    await page.locator('.create-item-form').getByRole('button',{name:'Create card',exact:true}).click()
    await page.locator('.inspector').waitFor()
    assert.equal(await page.evaluate(()=>window.__writes.filter(input=>input.title==='Fixture assignment').length),1)
    assert.equal(await page.locator('.inspector h2').first().innerText(),'Fixture assignment')
    assert.equal(await page.locator('.inspector .description-section').getByRole('button',{name:'Edit',exact:true}).isEnabled(),true)
    // Close the page-options overlay if still open, then verify the actual
    // rendered inspector intercepts clicks wherever its surface overlaps cards.
    if(await page.locator('.page-controls.open').count())await page.locator('.page-options-heading button').click()
    const layers=await page.evaluate(()=>{
      const inspector=document.querySelector('.inspector'),body=document.querySelector('.workspace-body'),box=inspector.getBoundingClientRect()
      const samples=[.2,.5,.8].map(fraction=>document.elementFromPoint(box.left+40,box.top+box.height*fraction))
      const close=inspector.querySelector('[aria-label="Close item details"]'),closeBox=close.getBoundingClientRect()
      const closeHit=document.elementFromPoint(closeBox.left+closeBox.width/2,closeBox.top+closeBox.height/2)?.closest('button')
      return {position:getComputedStyle(inspector).position,isolation:getComputedStyle(body).isolation,hits:samples.map(element=>Boolean(element?.closest('.inspector'))),closeHit:closeHit?.getAttribute('aria-label')}
    })
    assert.equal(layers.position,'fixed');assert.equal(layers.isolation,'isolate');assert.deepEqual(layers.hits,[true,true,true])
    assert.equal(layers.closeHit,'Close item details')
    await mkdir(new URL('../.runtime',import.meta.url),{recursive:true})
    await page.screenshot({path:fileURLToPath(new URL('../.runtime/edit14-tablet-inspector.png',import.meta.url))})
    await page.locator('.inspector .description-section').getByRole('button',{name:'Edit',exact:true}).click()
    assert.equal(await page.locator('.inspector .note-editor').count(),1)
    await page.locator('.inspector .note-editor').locator('.markdown-rich-text').fill('Review the fixture')
    await page.locator('.inspector .note-editor').getByRole('button',{name:'Save description',exact:true}).click()
    await page.locator('.inspector .note-editor').waitFor({state:'detached'})
    assert.equal(await page.evaluate(()=>window.__writes.find(input=>input.id==='created-fixture-card')?.description),'Review the fixture')
    await page.getByRole('button',{name:'Close item details',exact:true}).click()
    await page.locator('.inspector').waitFor({state:'detached'})
    await page.locator('.board-card[data-record-id="card-mine"] .board-card-main').click()
    const description=page.locator('.inspector .description-section')
    await description.getByRole('button',{name:'Edit',exact:true}).click()
    const formatted=description.getByRole('textbox',{name:/formatted text/})
    await formatted.getByRole('heading',{level:6,name:'Delivery'}).waitFor()
    await formatted.getByRole('checkbox').first().check()
    await formatted.getByRole('heading',{level:4,name:'Resources'}).dblclick({position:{x:8,y:8}})
    await page.waitForFunction(()=>document.querySelector('.description-section select[aria-label="Paragraph or heading"]')?.value==='4')
    await description.getByRole('combobox',{name:'Paragraph or heading'}).selectOption('3')
    await description.getByRole('button',{name:'Save description',exact:true}).click()
    await page.waitForFunction(()=>window.__writes.some(input=>input.id==='card-mine'))
    const expected=formattingNote.replace('#### Resources','### Resources').replace('- [ ] Share','- [x] Share')
    const saved=await page.evaluate(()=>window.__writes.find(input=>input.id==='card-mine').description)
    assert.ok(markdownEquivalent(saved,expected),saved)
    const assigned=page.getByRole('list',{name:'Assigned users'})
    const ownAvatar=assigned.getByRole('listitem').filter({hasText:'You'}).locator('.assignee-avatar')
    await ownAvatar.locator('img').evaluate(image=>image.decode())
    await assigned.getByRole('listitem').filter({hasText:'Sam Lee'}).locator('.assignee-avatar').filter({hasText:'SL'}).waitFor()
    const avatarReads=()=>page.evaluate(()=>window.__avatarReads.filter(read=>read.id==='card-mine').map(read=>read.actorId))
    assert.deepEqual(await avatarReads(),['fixture-user','Sam Lee'])
    const network=connected=>page.evaluate(connected=>window.dispatchEvent(new CustomEvent('nextspace:network',{detail:{connected}})),connected)
    await network(false)
    await ownAvatar.filter({hasText:/^F$/}).waitFor()
    await page.getByRole('tab',{name:'Schedule'}).click()
    await network(true)
    assert.deepEqual(await avatarReads(),['fixture-user','Sam Lee'])
    await page.getByRole('tab',{name:'Details'}).click()
    await ownAvatar.locator('img').evaluate(image=>image.decode())
    assert.equal(await page.evaluate(()=>navigator.onLine),true)
    await page.evaluate(()=>window.__deckReachable(false))
    await ownAvatar.filter({hasText:/^F$/}).waitFor()
    const callsBeforeRecovery=await avatarReads()
    await page.evaluate(()=>window.__deckReachable(true))
    await ownAvatar.locator('img').evaluate(image=>image.decode())
    assert.deepEqual(await avatarReads(),[...callsBeforeRecovery,'fixture-user','Sam Lee'])
    assert.deepEqual(errors,[])
  }finally{await browser?.close();await server.close()}
})
