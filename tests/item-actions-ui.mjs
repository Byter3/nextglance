import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {plannerFixture} from './fixtures.mjs'

const browser=await chromium.launch({channel:'msedge',headless:true})
const page=await browser.newPage({viewport:{width:1540,height:940},timezoneId:'UTC'})
const errors=[]
page.on('pageerror',error=>errors.push(error.message))
page.setDefaultTimeout(7500)
try{
  const now=new Date('2026-11-02T09:00:00Z')
  const fixture=plannerFixture(now)
  Object.assign(fixture.records.find(r=>r.id==='card-mine'),{localEdit:true,etag:'deck-v1'})
  Object.assign(fixture.records.find(r=>r.id==='event-review'),{
    start:'2026-11-02T10:00:00Z',end:'2026-11-02T11:00:00Z',etag:'"event-1"',
    eventScheduling:{role:'none',attendees:[]},eventAccess:{editDetails:true,delete:false},
    eventSeries:{repeat:'weekly',occurrenceId:'2026-11-02T10:00:00Z',start:'2026-11-02T10:00:00Z',end:'2026-11-02T11:00:00Z',allDay:false}
  })
  await page.clock.install({time:now})
  await page.addInitScript(saved=>{
    const read=async()=>structuredClone(saved)
    window.edits=[]
    const remove=async input=>{
      window.edits.push(input)
      saved.records=saved.records.filter(r=>r.id!==input.id)
      return read()
    }
    window.workspaceApi={getState:read,syncWorkspace:read,refresh:read,subscribe(){return()=>{}},
      async moveCard(input){
        window.edits.push(input)
        Object.assign(saved.records.find(row=>row.id===input.id),{stackId:input.stackId,etag:'deck-v2'})
        return read()
      },
      archiveCard:remove,deleteEvent:remove,
      async saveWorkspace(workspace){saved.workspace=structuredClone(workspace);return {workspace,revision:++saved.revision,storage:saved.storage}}
    }
  },fixture)
  await page.goto(process.env.NEXTSPACE_TEST_URL||'http://127.0.0.1:5173/')
  await page.locator('.overview-split').waitFor()
  const button=(name,root=page)=>root.getByRole('button',{name,exact:true})
  const modal=page.getByRole('dialog')
  const actions=async()=>page.evaluate(()=>window.edits)
  await page.locator('.timeline-row-label[data-record-id="card-mine"]').click()
  await button('Move to Done').click()
  await modal.getByLabel('Destination stack').selectOption('stack-review')
  await button('Move card',modal).click()
  await page.waitForFunction(()=>window.edits.length===1)
  assert.deepEqual((await actions())[0],{id:'card-mine',stackId:'stack-review'})
  await button('Mark done').waitFor()
  await button('Archive card').click()
  await button('Cancel',modal).click()
  assert.equal((await actions()).length,1)
  await button('Archive card').click()
  await button('Archive card',modal).click()
  await modal.waitFor({state:'hidden'})
  assert.equal((await actions())[1].etag,'deck-v2')
  await page.getByRole('tab',{name:'Calendar',exact:true}).click()
  await page.locator('.calendar-event[data-record-id="event-review"]').first().click()
  await button('Delete event').click()
  await modal.locator('time[datetime="2026-11-02T10:00:00Z"]').waitFor()
  await modal.getByLabel('Entire series').check()
  await button('Delete entire series',modal).waitFor()
  await modal.getByLabel('This occurrence').check()
  await button('Delete occurrence',modal).click()
  await modal.waitFor({state:'hidden'})
  const result=(await actions())[2]
  assert.equal(result.recurrenceScope,'occurrence')
  assert.equal(result.etag,'"event-1"')
  assert.equal(result.expectedAccount.username,'fixture-user')
  assert.deepEqual(errors,[])
  console.log('Independent stack move, archive cancellation and confirmation, scoped recurrence deletion passed')
}finally{await browser.close()}
