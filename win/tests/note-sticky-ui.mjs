import assert from 'node:assert/strict'
import path from 'node:path'
import {chromium} from 'playwright'
import {createServer} from 'vite'
import {plannerFixture} from '../../tests/fixtures.mjs'
import {defaultStatusMapping} from '@nextspace/core/status-mapping.mjs'
import {formattingNote} from '../../tests/fixtures/note-formatting.mjs'
import {mkdir} from 'node:fs/promises'
import {floatingItems} from '../electron/floating-items.mjs'
import {projectFloatingWindows} from '@nextspace/core/widgets.mjs'
import {floatingWindowConfig} from '@nextspace/core/floating-windows.mjs'

const server=await createServer({configFile:path.resolve(import.meta.dirname,'../vite.config.ts'),server:{host:'127.0.0.1',port:0,strictPort:false},logLevel:'error'})
const state=plannerFixture(), original=state.records.find(r=>r.kind==='note')
original.body=formattingNote
const card=state.records.find(record=>record.kind==='card')
card.identity={source:'deck',key:'fixture-parent'}
const [one,two,approval]=state.records.filter(record=>record.kind==='task')
for(const task of [two,one])state.workspace.properties[task.id]={...state.workspace.properties[task.id],subtaskParentKey:'fixture-parent'}
one.status='CANCELLED';one.completed=false
two.status='COMPLETED';two.completed=true
two.title='Prepare the review package with the revised art direction and the latest delivery notes'
two.color='#9658a7';delete one.color
state.workspace.appearance.calendarColors[one.collectionId]='#689879'
state.workspace.relations.push({id:'approval-fixture',fromId:card.id,toId:approval.id,type:'depends_on'})
const next=state.records.find(record=>record.id==='task-personal')
state.workspace.relations.push({id:'dependent-fixture',fromId:next.id,toId:card.id,type:'depends_on'})
const mapping=defaultStatusMapping(state.collections)
mapping.columns.find(column=>column.id==='done').title='Ready for delivery'
state.workspace.spaces[0].statusMapping=mapping
const artifacts=path.resolve(import.meta.dirname,'../../.runtime')
await mkdir(artifacts,{recursive:true})
const alpha=node=>{
  const ctx=document.createElement('canvas').getContext('2d')
  ctx.fillStyle=getComputedStyle(node).backgroundColor
  ctx.fillRect(0,0,1,1)
  return ctx.getImageData(0,0,1,1).data[3]
}
state.workspace.properties[original.id]={noteColor:'#347a58'}
original.readonly=false
original.etag='"fixture-v1"'
state.connection.connected=true
const data=id=>({record:floatingItems(state,[id],{[id]:state.workspace.spaces[0].id})[0],appearance:{mode:'dark'},pinned:true,glass:true})
const note=data(original.id)
note.record.editable=true
let browser
try {
  await server.listen()
  const url='http://127.0.0.1:'+server.httpServer.address().port
  browser=await chromium.launch({channel:'msedge',headless:true})
  const page=await browser.newPage({viewport:{width:540,height:590},reducedMotion:'reduce'})
  page.setDefaultTimeout(5000)
  page.setDefaultNavigationTimeout(45000)
  const errors=[]
  page.on('pageerror',err=>errors.push(err.message))
  await page.addInitScript(payload=>{
    let update,closing,detail={id:payload.record.id,title:payload.record.title,content:payload.record.body,category:'Design',etag:payload.record.etag,readonly:false}
    window.itemActions=[]
    window.itemWindow={
      subscribe:fn=>{update=fn;return ()=>{}},read:async()=>payload,readNote:async()=>detail,
      readNoteTags:async()=>[{id:'12',title:'Review'},{id:'13',title:'High Priority',color:'#118855'}],onCloseRequested:fn=>{closing=fn;return ()=>{}},
      saveNote:async draft=>{window.itemActions.push(['save',draft]);detail={...detail,...draft,etag:'"v2"'};return detail},
      openInPlanner:async id=>window.itemActions.push(['open',id]),
      saveDescription:async draft=>window.itemActions.push(['description',draft]),
      completeTask:async draft=>window.itemActions.push(['complete',draft]),close:async()=>window.itemActions.push(['close']),
    }
    window.publishItem=value=>update(value)
    window.closeSticky=()=>closing()
  },note)
  await page.goto(url+'/item.html')
  const text=page.getByRole('textbox',{name:'Note text formatted text'})
  await text.waitFor()
  for(const [tag,title] of [['h2','Field notes'],['h4','Resources'],['h5','Review'],['h6','Delivery']])assert.equal(await text.locator(tag).innerText(),title)
  assert.equal(await text.locator('strong').innerText(),'rough cut')
  assert.equal(await text.locator('em').innerText(),'captions')
  assert.equal(await text.locator('a').first().getAttribute('href'),'https://example.invalid/path')
  assert.equal(await text.locator('a').last().getAttribute('href'),'mailto:team@example.invalid')
  assert.equal(await text.locator('li[data-type=taskItem]').count(),2)
  await page.addStyleTag({content:'html{background:linear-gradient(125deg,#476d77,#60547a 60%,#324b61)}'})
  for(const selector of ['.float.note','.sticky','.note-text','.markdown-editor-toolbar','.markdown-rich-text'])assert.ok(await page.locator(selector).evaluate(alpha)<255,selector)
  assert.equal(await page.locator('.note-text').evaluate(node=>getComputedStyle(node).borderStyle),'none')
  await page.screenshot({path:path.join(artifacts,'release62-note-glass.png')})
  await page.evaluate(value=>window.publishItem({...value,record:{...value.record,color:undefined},appearance:{mode:'light'}}),note)
  assert.equal(await page.locator('.float.note').evaluate(node=>node.style.getPropertyValue('--item')),'')
  assert.ok(await page.locator('.float.note').evaluate(alpha)<255)
  await page.evaluate(value=>window.publishItem({...value,glass:false,appearance:{mode:'light'}}),note)
  assert.equal(await page.locator('.float.note').evaluate(alpha),255)
  await page.evaluate(value=>window.publishItem(value),note)
  assert.equal(await page.locator('.note').evaluate(node=>getComputedStyle(node).getPropertyValue('--item').trim()),'#347a58')
  await page.locator('.chips').getByText('Review',{exact:true}).waitFor()
  const priorityDot=page.locator('.chips span').filter({hasText:'High Priority'}).locator('i')
  assert.equal(await priorityDot.evaluate(dot=>getComputedStyle(dot).backgroundColor),'rgb(215, 74, 74)','note')
  await text.press('Control+a')
  await text.press('Backspace')
  await text.press('Control+Alt+0')
  await text.pressSequentially('A new draft that survives publication.')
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
    record.tags=['High Priority']
    if(kind==='card')record.tagDetails=[{id:'14',title:'High Priority',color:'#0082c9'}]
    const current=data(record.id)
    if(kind==='card'){current.record.descriptionEditable=true;current.record.etag='"card-v1"';current.record.body='- **Review**'}
    await page.evaluate(value=>window.publishItem(value),current)
    await page.locator('.detail-'+kind).getByRole('heading',{name:record.title,exact:true}).waitFor()
    assert.equal(await priorityDot.evaluate(dot=>getComputedStyle(dot).backgroundColor),'rgb(215, 74, 74)',kind)
    assert.equal(await page.locator('.sticky').count(),0)
    if(kind==='card'){
      await page.locator('.item-description strong').filter({hasText:'Review'}).waitFor()
      const spacing=await page.locator('.item-description .body').evaluate(body=>{
        const ul=body.querySelector('ul'),li=ul.querySelector('li'),heading=body.previousElementSibling
        return {body:body.offsetHeight,ul:ul.offsetHeight,li:li.offsetHeight,headingToItem:li.getBoundingClientRect().top-heading.getBoundingClientRect().bottom}
      })
      assert.ok(spacing.body<=spacing.li+2 && spacing.ul<=spacing.li+2 && spacing.headingToItem<25,JSON.stringify(spacing))
      console.log('Single-line card description in CSS pixels:',spacing)
      const dependencies=page.locator('details').filter({hasText:'Dependencies'})
      await dependencies.locator('summary').click()
      for (const [direction,relationship,related] of [['incoming','Waiting for',approval],['outgoing','Unblocks',next]]) {
        const label=relationship+' '+related.title
        const button=dependencies.getByRole('button',{name:(direction==='incoming'?'Incoming':'Outgoing')+' · '+label,exact:true})
        assert.equal(await button.getAttribute('title'),label)
        assert.equal(await button.locator('.dependency-icon').getAttribute('data-direction'),direction)
        assert.equal((await button.innerText()).trim(),related.title)
        await button.click()
        assert.deepEqual(await page.evaluate(()=>window.itemActions.at(-1)),['open',related.id])
      }
      await dependencies.locator('summary').click()
      const tiles=page.locator('.subtask-list button.board-task-layer')
      assert.equal(await tiles.count(),2)
      assert.deepEqual(await tiles.evaluateAll(nodes=>nodes.map(el=>el.dataset.taskId)),[two.id,one.id])
      assert.notEqual(await tiles.first().locator('.task-title svg').innerHTML(),await tiles.last().locator('.task-title svg').innerHTML())
      assert.match(await tiles.first().locator('.task-detail').innerText(),/Ready for delivery/)
      assert.match(await tiles.last().locator('.task-detail').innerText(),/Cancelled/)
      assert.ok(await tiles.first().evaluate(el=>getComputedStyle(el.querySelector('strong')).whiteSpace==='normal' && el.style.getPropertyValue('--item-color')!==el.style.getPropertyValue('--source-color')))
      assert.equal(await tiles.first().evaluate(el=>el.style.getPropertyValue('--item-color')),'#9658a7')
      assert.equal(await tiles.last().evaluate(el=>el.style.getPropertyValue('--item-color')),'#689879')
      await tiles.first().click()
      assert.deepEqual(await page.evaluate(()=>window.itemActions.at(-1)),['open',two.id])
      const toggle=page.getByRole('button',{name:'Collapse subtasks for '+card.title,exact:true})
      await toggle.focus();await toggle.press('Enter')
      assert.equal(await page.locator('.board-task-layers.expanded').count(),0)
      await page.getByRole('button',{name:'Expand subtasks for '+card.title}).press('Space')
      await page.locator('.board-task-layers.expanded').waitFor()
      const positions=await tiles.evaluateAll(nodes=>nodes.map(el=>({top:el.getBoundingClientRect().top,bottom:el.getBoundingClientRect().bottom,width:getComputedStyle(el).borderInlineStartWidth,status:el.querySelector('.task-detail').textContent})))
      assert.ok(positions[1].top>positions[0].bottom&&positions.every(tile=>tile.width==='3px'&&tile.status))
      await page.setViewportSize({width:540,height:765})
      await tiles.last().scrollIntoViewIfNeeded()
      await page.screenshot({path:path.join(artifacts,'release62-deck-subtasks.png')})
      const lines='First line\nSecond line\n\n~~~\ncode line\n  indented code line\n~~~'
      await page.evaluate(value=>window.publishItem(value),{...current,record:{...current.record,body:lines}})
      await page.locator('.item-description pre').waitFor()
      assert.equal(await page.locator('.item-description p br').count(),1)
      assert.equal(await page.locator('.item-description pre code').evaluate(el=>getComputedStyle(el).whiteSpace),'pre')
      assert.match(await page.locator('.item-description pre code').textContent(),/code line\n  indented code line/)
      await page.evaluate(value=>window.publishItem(value),current)
      await page.getByRole('button',{name:'Edit',exact:true}).click()
      await page.getByRole('textbox',{name:'Description formatted text'}).fill('Updated description')
      await page.getByRole('button',{name:'Save',exact:true}).click()
      assert.equal((await page.evaluate(()=>window.itemActions.at(-1)))[1].baseDescription,'- **Review**')
    }
  }
  await page.evaluate(value=>window.publishItem({...value,record:null}),note)
  await page.getByText('This item is unavailable.').waitFor()
  assert.equal(await page.getByText(original.body).count(),0)
  const config=floatingWindowConfig({title:'Workspace notes',scopeId:'all',page:'notes'},'fixture',4)
  const [view]=projectFloatingWindows(state,[config],{accountKey:'fixture',now:Date.now(),locale:'en-GB',timeZone:'UTC'})
  await page.addInitScript(payload=>{
    window.intents=[]
    window.floatingView={read:async()=>payload,subscribe:()=>()=>{},openCapture:async(kind,generation)=>window.intents.push([kind,generation]),openSticky:async id=>window.intents.push(id)}
  },{windowId:'fixture',config,view,glass:true,appearance:{mode:'dark'}})
  await page.goto(url+'/floating.html')
  const tile=page.locator('.notes-list .item').filter({hasText:original.title})
  await tile.locator('.excerpt').getByText('Field notes',{exact:false}).first().waitFor()
  assert.doesNotMatch(await tile.locator('.excerpt').innerText(),/## Field notes/)
  const opacity=await tile.evaluate(alpha)
  assert.ok(opacity>0&&opacity<255)
  await page.screenshot({path:path.join(artifacts,'release62-note-collection.png')})
  await page.getByRole('button',{name:'Quick note'}).click()
  assert.equal(await page.getByRole('dialog').count(),0)
  await tile.click()
  assert.deepEqual(await page.evaluate(()=>window.intents),[['note',4],original.id])
  assert.deepEqual(errors,[])
  console.log('Passed Windows Notes collection, quick capture and sticky editing, guarded draft version, close, access revocation and typed task/event/card rendering.')
} finally {await browser?.close();await server.close()}
