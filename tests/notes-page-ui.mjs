import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {plannerFixture} from './fixtures.mjs'

const state=plannerFixture(new Date(2026,10,2,9))
const note=state.records.find(record=>record.kind==='note')
delete note.body
Object.assign(note,{favorite:true,localEdit:true,remote:{category:'Reviews'},fileTags:[{id:'4',title:'Review',assignable:true}]})
note.noteExcerpt='Work on <mark data-color="green">**delivery**</mark>'
state.workspace.relations.push({id:'note-review',type:'reference',fromId:'task-today',toId:note.id})
const browser=await chromium.launch({channel:'msedge',headless:true})
try {
  const page=await browser.newPage({viewport:{width:1450,height:950}})
  page.setDefaultTimeout(10000)
  const errors=[]
  page.on('pageerror',err=>errors.push(err.message))
  await page.addInitScript(saved=>{
    const read=async()=>structuredClone(saved)
    window.noteCreates=[];window.tagRetries=[];window.folderCreates=[];window.removals=[]
    window.workspaceApi={getState:read,syncWorkspace:read,refresh:read,subscribe(){return()=>{}},
      async listNoteFolders({category}){return category==='Reviews'?[{id:'empty',source:'notes',title:'Reviews/Empty'}]:[]},
      async createNoteFolder(input){window.folderCreates.push(input);return read()},
      async deleteNote(input){window.removals.push(input);saved.records=saved.records.filter(row=>row.id!==input.id);return read()},
      async readNote({id}){return {id,title:'Client brief',content:'Fictional details loaded on open.',category:'Reviews',etag:'note-v1',readonly:false}},
      async listNoteTags(){return [{id:'4',title:'Review',assignable:true}]},
      async readNoteTags(){return {tags:[],availableTags:[]}},
      async readNoteTagMembers(){return ['note-brief']},
      async createNote(input){window.noteCreates.push(input);return {...await read(),createdRecordId:'new-note',creationWarning:'The note was created. Its tags still need to be applied.',pendingNoteTags:{tagIds:input.tagIds,newTags:[]}}},
      async addNoteTags(input){window.tagRetries.push(input);return {tags:[],availableTags:[]}},
      async saveWorkspace(workspace){saved.workspace=structuredClone(workspace);return{workspace,revision:++saved.revision,storage:saved.storage}}}
  },state)
  await page.goto(process.env.NEXTGLANCE_UI_URL||'http://127.0.0.1:5173/')
  await page.getByRole('tab',{name:'Notes',exact:true}).click()
  const notes=page.getByRole('region',{name:'Notes',exact:true})
  await notes.getByRole('button',{name:'Reviews',exact:true}).click()
  await notes.getByRole('button',{name:'Reviews/Empty'}).waitFor()
  await notes.getByRole('button',{name:'New folder'}).click()
  const name=notes.getByRole('textbox',{name:'Folder name'})
  await name.fill('../bad')
  const createFolder=notes.getByRole('button',{name:'Create folder'})
  assert.equal(await createFolder.isDisabled(),true)
  await name.fill('Design')
  await createFolder.click()
  await notes.getByRole('button',{name:'Reviews/Design'}).waitFor()
  assert.equal(await page.evaluate(()=>window.folderCreates[0].category),'Reviews/Design')
  await notes.getByRole('button',{name:'Reviews',exact:true}).click()
  await notes.getByLabel('Tag',{exact:true}).selectOption('4')
  await notes.getByRole('button',{name:'Favorites'}).click()
  const tile=notes.getByRole('button',{name:/Client brief/})
  assert.equal(await tile.locator('mark.bold[data-color="green"]').textContent(),'delivery')
  assert.equal(await tile.locator('.note-attachments').isVisible(),true)
  const alpha=await tile.evaluate(element=>{const context=document.createElement('canvas').getContext('2d');context.fillStyle=getComputedStyle(element).backgroundColor;context.fillRect(0,0,1,1);return context.getImageData(0,0,1,1).data[3]})
  assert.equal(alpha,255,'A note tile has an opaque surface')
  const borders=()=>tile.evaluate(element=>{const p=document.createElement('span');p.style.color='var(--primary)';element.append(p);const primary=getComputedStyle(p).color;p.remove();return [getComputedStyle(element).borderTopColor,primary]})
  const [unset,primary]=await borders()
  assert.notEqual(unset,primary,'An uncoloured note has a neutral border')
  await tile.click()
  await page.getByLabel('Note color',{exact:true}).fill('#993344')
  await page.waitForFunction(()=>document.querySelector('.note-tile')?.style.getPropertyValue('--note-color')==='#993344')
  assert.equal((await borders())[0],'rgb(153, 51, 68)')
  await page.getByRole('button',{name:'Reset color'}).click()
  await page.waitForFunction(()=>!document.querySelector('.note-tile')?.style.getPropertyValue('--note-color'))
  assert.equal((await borders())[0],unset)
  await page.getByText('Fictional details loaded on open.',{exact:true}).waitFor()
  await notes.getByRole('button',{name:'Quick note'}).click()
  const form=page.locator('.create-item-form')
  assert.equal(await form.getByLabel('Folder').inputValue(),'Reviews')
  await form.getByLabel('Folder').fill('Production/Reviews')
  await form.getByRole('textbox',{name:'Note formatted text'}).fill('Approval checklist')
  await page.keyboard.press('Enter');await page.keyboard.insertText('Confirm the delivery date.')
  await form.getByRole('button',{name:'Edit note tags'}).click()
  await form.getByRole('checkbox',{name:'Review'}).check()
  await form.getByRole('button',{name:'Close note tags'}).click()
  await form.getByRole('button',{name:'Create note',exact:true}).click()
  await page.waitForFunction(()=>window.noteCreates.length===1)
  const [created]=await page.evaluate(()=>window.noteCreates)
  assert.equal(created.title,'Approval checklist')
  assert.equal(created.category,'Production/Reviews')
  assert.deepEqual(created.tagIds,['4'])
  await page.getByRole('button',{name:'Retry tags'}).click()
  assert.deepEqual(await page.evaluate(()=>window.tagRetries),[{id:'new-note',tagIds:['4'],newTags:[]}])
  assert.equal(await page.evaluate(()=>window.noteCreates.length),1)
  await page.reload()
  await page.getByRole('region',{name:'Notes',exact:true}).waitFor()
  await tile.click()
  const remove=page.getByRole('button',{name:'Delete note',exact:true})
  await remove.click()
  const dialog=page.getByRole('dialog',{name:'Delete note'})
  await dialog.getByRole('button',{name:'Cancel'}).click()
  assert.equal(await page.evaluate(()=>window.removals.length),0)
  await remove.click()
  await dialog.getByRole('button',{name:'Delete note'}).click()
  await tile.waitFor({state:'detached'})
  assert.deepEqual(await page.evaluate(()=>window.removals),[{id:note.id,etag:'note-v1',expectedAccount:{username:state.connection.username,serverUrl:state.connection.serverUrl}}])
  assert.deepEqual(errors,[])
  console.log('Notes page, folder and tag filters, native favorite, detail load, and tagged quick capture passed.')
} finally {await browser.close()}
