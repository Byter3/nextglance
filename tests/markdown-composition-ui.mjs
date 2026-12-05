/** Exercise browser composition against the actual shared editors with a fictional draft. */
import assert from 'node:assert/strict'
import path from 'node:path'
import {chromium} from 'playwright'
import {createServer} from 'vite'

const root=path.resolve(import.meta.dirname,'..')
const entry='virtual:markdown-composition-fixture'
const source=path.join(root,'packages/ui/src/MarkdownEditor.vue').replaceAll('\\','/')
const dialog=path.join(root,'packages/ui/src/NoteEditorDialog.vue').replaceAll('\\','/')
const fixture={name:'markdown-composition-fixture',
  resolveId:id=>id===entry?`\0${entry}`:undefined,
  load:id=>id===`\0${entry}`?`
    import {createApp,h,ref} from 'vue'
    import MarkdownEditor from ${JSON.stringify(source)}
    import NoteEditorDialog from ${JSON.stringify(dialog)}
    const draft=ref('Starting text')
    const expanded=ref(null)
    window.fixtureUpdates=[]
    window.fixtureSetDraft=value=>{draft.value=value}
    window.fixtureExpand=kind=>{expanded.value=kind}
    createApp({setup:()=>()=>h('main',[
      expanded.value
        ?h(NoteEditorDialog,{kind:expanded.value,modelValue:{id:'fixture',title:'Fictional editor',content:draft.value,category:''},error:'Fixture error',canReview:true})
        :h(MarkdownEditor,{label:'Description',allowHighlight:true,modelValue:draft.value,pinToolbar:true,'onUpdate:modelValue':value=>{draft.value=value;window.fixtureUpdates.push(value)}}),
      h('button','Outside editor'),
    ])}).mount('#fixture')`:undefined,
}
const server=await createServer({configFile:path.join(root,'win/vite.config.ts'),plugins:[fixture],server:{host:'127.0.0.1',port:5183,strictPort:false,hmr:false},logLevel:'error',optimizeDeps:{noDiscovery:true}})
await server.listen()
const origin=`http://127.0.0.1:${server.httpServer.address().port}`
let browser,resumeEditorLoad
try{
  browser=await chromium.launch({headless:true,channel:'msedge'})
  const context=await browser.newContext({viewport:{width:420,height:825},isMobile:true,hasTouch:true})
  const page=await context.newPage(),cdp=await context.newCDPSession(page),errors=[]
  const editorLoad=new Promise(resolve=>{resumeEditorLoad=resolve})
  page.on('pageerror',error=>errors.push(error.message))
  await page.route(`${origin}/ime-fixture`,route=>route.fulfill({contentType:'text/html',body:`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="fixture"></div><script type="module" src="/@id/__x00__${entry}"></script>`}))
  await page.route(url=>url.pathname.endsWith('/RichMarkdownEditor.vue'),async route=>{await editorLoad;await route.continue()})
  await page.goto(`${origin}/ime-fixture`,{waitUntil:'domcontentloaded'})
  const updates=()=>page.evaluate(()=>window.fixtureUpdates)
  const composing=async text=>cdp.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length})
  const commit=async text=>cdp.send('Input.insertText',{text})
  const endOf=async target=>{await target.focus();await page.keyboard.press('End')}
  const fallback=page.locator('.deferred-markdown-source textarea')
  await fallback.waitFor()
  assert.equal(await fallback.getAttribute('autocapitalize'),'off')
  await endOf(fallback)
  await composing(' a');await composing(' ár')
  assert.deepEqual(await updates(),[],'fallback does not publish unfinished composition')
  const chunk=page.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/RichMarkdownEditor.vue'))
  resumeEditorLoad();await chunk
  await page.waitForFunction(()=>document.querySelector('.deferred-content')?.getAttribute('aria-busy')==='false')
  assert.ok(await fallback.evaluate(element=>element===document.activeElement),'formatted editor load does not steal keyboard focus')
  await commit(' árvíz');await page.waitForFunction(()=>window.fixtureUpdates.length===1)
  assert.deepEqual(await updates(),['Starting text árvíz'])
  await page.getByRole('button',{name:'Outside editor'}).focus()
  const formatted=page.getByRole('textbox',{name:'Description formatted text'})
  await formatted.waitFor();assert.equal(await formatted.getAttribute('autocapitalize'),'off')
  assert.equal(await formatted.textContent(),'Starting text árvíz')
  await endOf(formatted)
  await composing(' b');await composing(' bé')
  assert.equal((await updates()).length,1,'formatted editor does not serialize intermediate DOM composition')
  await commit(' béka');await page.waitForFunction(()=>window.fixtureUpdates.length===2)
  assert.equal((await updates())[1],'Starting text árvíz béka')
  assert.equal(await page.getByRole('tablist').count(),0)
  await formatted.focus()
  await page.keyboard.press('Control+a')
  await page.getByRole('button',{name:'Text highlighter'}).click()
  await page.getByRole('button',{name:'Highlight pink',exact:true}).click()
  const marked='<mark data-color="pink">Starting text árvíz béka</mark>'
  await page.waitForFunction(value=>window.fixtureUpdates.at(-1)===value,marked)
  await page.evaluate(value=>window.fixtureSetDraft(value),marked+' and **bold**')
  await formatted.locator('mark[data-color="pink"]').waitFor()
  assert.equal(await formatted.locator('strong').innerText(),'bold')
  await formatted.focus()
  await page.keyboard.press('Control+a')
  await page.getByRole('button',{name:'Text highlighter'}).click()
  await page.getByRole('button',{name:'Remove highlight'}).click()
  assert.equal(await formatted.locator('mark').count(),0)
  const unsupported='---\ntitle: Brief\n---\n\nKeep original'
  await page.evaluate(value=>window.fixtureSetDraft(value),unsupported)
  const markdown=page.getByRole('textbox',{name:'Description',exact:true})
  await markdown.waitFor();assert.equal(await markdown.inputValue(),unsupported)
  const count=(await updates()).length
  await endOf(markdown)
  await composing(' c');await composing(' cs')
  assert.equal((await updates()).length,count,'literal fallback preserves unfinished composition')
  await commit(' recorded')
  await page.waitForFunction(value=>window.fixtureUpdates.length===value,count+1)
  assert.equal((await updates()).at(-1),unsupported+' recorded')
  await page.getByRole('button',{name:'Outside editor'}).focus()
  const longDraft=Array.from({length:80},(_,index)=>`Line ${index+1}`).join('\n\n')
  await page.evaluate(value=>window.fixtureSetDraft(value),longDraft)
  async function verifyPinnedFormatting(){
    const toolbar=page.getByRole('toolbar',{name:'Markdown formatting'})
    await page.getByRole('textbox',{name:'Description formatted text'}).waitFor()
    assert.equal((await formatted.textContent()).includes('Line 80'),true)
    const top=(await toolbar.boundingBox()).y
    const content=page.locator('.markdown-editor-body')
    assert.ok(await content.evaluate(element=>{element.scrollTop=element.scrollHeight;return element.scrollTop}),'the document scrolls within the editing panel')
    assert.equal((await toolbar.boundingBox()).y,top,'formatting stays above scrolling content')
    assert.equal(await toolbar.getByRole('button',{name:'Heading',exact:true}).isEnabled(),true)
    assert.equal(await toolbar.getByRole('button',{name:'Task list',exact:true}).isEnabled(),true)
  }
  await verifyPinnedFormatting()
  await page.evaluate(()=>window.fixtureExpand('card'))
  await page.getByRole('heading',{name:'Edit Deck description',exact:true}).waitFor()
  assert.equal(await page.getByRole('textbox',{name:'Note title',exact:true}).count(),0)
  assert.equal(await page.locator('#expanded-note-tags').count(),0)
  assert.equal(await page.getByRole('button',{name:'Review Nextcloud version',exact:true}).count(),0)
  await page.setViewportSize({width:825,height:440})
  await verifyPinnedFormatting()
  await page.evaluate(()=>window.fixtureExpand('note'))
  await page.getByRole('heading',{name:'Edit note',exact:true}).waitFor()
  assert.equal(await page.getByRole('textbox',{name:'Note title',exact:true}).inputValue(),'Fictional editor')
  assert.equal(await page.locator('#expanded-note-tags').count(),1)
  assert.equal(await page.getByRole('button',{name:'Review Nextcloud version',exact:true}).count(),1)
  assert.deepEqual(errors,[])
  console.log('PASS: exact composition, pinned formatting on a touch viewport, and expanded Deck and Notes controls.')
}finally{resumeEditorLoad?.();await browser?.close();await server.close()}
