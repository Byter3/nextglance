import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {plannerFixture} from './fixtures.mjs'

const state=plannerFixture(new Date(2026,10,2,9))
const note=state.records.find(record=>record.kind==='note')
delete note.body
Object.assign(note,{favorite:true,remote:{category:'Reviews'},fileTags:[{id:'4',title:'Review',assignable:true}]})
const browser=await chromium.launch({channel:'msedge',headless:true})
try {
  const page=await browser.newPage({viewport:{width:1450,height:950}})
  page.setDefaultTimeout(10000)
  const errors=[]
  page.on('pageerror',err=>errors.push(err.message))
  await page.addInitScript(saved=>{
    const read=async()=>structuredClone(saved)
    window.noteCreates=[];window.tagRetries=[]
    window.workspaceApi={getState:read,syncWorkspace:read,refresh:read,subscribe(){return()=>{}},
      async readNote({id}){return {id,title:'Client brief',content:'Fictional details loaded on open.',category:'Reviews',etag:'note-v1',readonly:false}},
      async listNoteTags(){return [{id:'4',title:'Review',assignable:true}]},
      async readNoteTags(){return {tags:[],availableTags:[]}},
      async readNoteTagMembers(){return ['note-brief']},
      async createNote(input){window.noteCreates.push(input);return {...await read(),createdRecordId:'new-note',creationWarning:'The note was created. Its tags still need to be applied.',pendingNoteTags:{tagIds:input.tagIds,newTags:[]}}},
      async addNoteTags(input){window.tagRetries.push(input);return {tags:[],availableTags:[]}},
      async saveWorkspace(workspace){return{workspace,revision:++saved.revision,storage:saved.storage}}}
  },state)
  await page.goto(process.env.NEXTGLANCE_UI_URL||'http://127.0.0.1:5173/')
  await page.getByRole('tab',{name:'Notes',exact:true}).click()
  const notes=page.getByRole('region',{name:'Notes',exact:true})
  await notes.getByLabel('Folder').selectOption({label:'Reviews'})
  await notes.getByLabel('Tag',{exact:true}).selectOption('4')
  await notes.getByRole('button',{name:'Favorites'}).click()
  await notes.getByRole('button',{name:/Client brief/}).click()
  await page.getByText('Fictional details loaded on open.',{exact:true}).waitFor()
  await notes.getByRole('button',{name:'Quick note'}).click()
  const form=page.locator('.create-item-form')
  assert.equal(await form.getByLabel('Folder').inputValue(),'Reviews')
  await form.getByLabel('Folder').fill('Production/Reviews')
  await form.getByPlaceholder('Write a note…').fill('Approval checklist\nConfirm the delivery date.')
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
  assert.deepEqual(errors,[])
  console.log('Notes page, folder and tag filters, native favorite, detail load, and tagged quick capture passed.')
} finally {await browser.close()}
