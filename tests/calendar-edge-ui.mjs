import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {chromium} from 'playwright'
import {createServer} from 'vite'
import {plannerFixture} from './fixtures.mjs'

// Use the Windows renderer entry point and real hit testing. The bridge only
// accepts conditional writes against fictional records in this browser page.
const fixture = plannerFixture(new Date(2026, 10, 2, 9))
fixture.workspace.planner.view = 'calendar'
fixture.workspace.planner.assignment = 'all'
fixture.metadata = {ready:true}
fixture.nativeWriteSources = ['calendar','tasks','deck']
fixture.nativeOperations = ['updateRecordDates']
const find = id => fixture.records.find(record => record.id === id)
Object.assign(find('event-review'), {start:'2026-11-02T10:00:00Z',end:'2026-11-02T11:00:00Z'})
Object.assign(find('event-other'), {readonly:true})
Object.assign(find('card-mine'), {start:'2026-11-02T08:00:00Z',due:'2026-11-05T19:00:00Z',etag:'deck-v1'})
Object.assign(find('task-personal'), {start:'2026-11-03T09:00:00Z',due:'2026-11-03T10:00:00Z'})
fixture.records.push({...find('event-review'),id:'overnight',start:'2026-11-02T22:00:00Z',end:'2026-11-03T09:00:00Z'})
fixture.records.push({...find('event-review'),id:'long',allDay:true,start:'2026-10-29',end:'2026-11-20'})
fixture.workspace.plans = [{id:'session',recordId:'task-today',start:'2026-11-04T11:00:00Z',end:'2026-11-04T12:00:00Z'}]
const server = await createServer({configFile:fileURLToPath(new URL('../win/vite.config.ts',import.meta.url)),server:{port:0,strictPort:false},logLevel:'error'})
let browser
try {
  await server.listen()
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port
  browser = await chromium.launch({channel:'msedge',headless:true})
  const page = await browser.newPage({viewport:{width:1700,height:1200},timezoneId:'UTC'})
  await page.clock.setFixedTime(new Date('2026-11-02T09:00:00Z'))
  await page.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort())
  await page.addInitScript(initial => {
    const state = structuredClone(initial), read = async () => structuredClone(state)
    window.fixtureState = state
    window.edits = []
    window.workspaceApi = {
      getState:read, refresh:read, syncWorkspace:read,
      subscribe(listener){window.publish = () => listener(structuredClone(state));return () => {}},
      async saveWorkspace(workspace) {
        state.workspace = structuredClone(workspace)
        return {workspace:structuredClone(workspace),revision:++state.revision,storage:state.storage}
      },
      async updateRecordDates(edit) {
        const record = state.records.find(item => item.id === edit.id)
        window.edits.push(structuredClone(edit))
        assertVersion(record,edit)
        Object.assign(record,edit,{etag:'saved-'+window.edits.length})
        return read()
      },
    }
    function assertVersion(record, edit) {
      if (record.readonly || record.etag !== edit.etag) throw new Error('Rejected fixture edit')
    }
  },fixture)
  await page.goto(origin)
  const view = page.locator('.calendar-view')
  await page.setViewportSize({width:411,height:860})
  const narrow = await view.evaluate(el=>{
    const pane = selector=>el.querySelector(selector).getBoundingClientRect().width
    const timed = el.querySelector('.calendar-times-scroll')
    return {visible:pane('.calendar-main'),timed:pane('.calendar-times-scroll'),
      allDay:pane('.calendar-all-day-viewport'),heading:pane('.calendar-heading-viewport'),
      canvas:timed.scrollWidth}
  })
  assert.ok(narrow.visible<=411 && narrow.visible>0)
  assert.ok(Math.abs(narrow.timed-narrow.visible)<1)
  assert.ok(narrow.heading<=narrow.timed+1 && Math.abs(narrow.allDay-narrow.heading)<1)
  assert.ok(narrow.canvas>narrow.timed,'Dates outside the phone viewport remain reachable by panning')
  await page.setViewportSize({width:1700,height:1200})
  const item = (id,kind='.calendar-event') => view.locator(kind+'[data-record-id="'+id+'"]')
  const grip = (id,edge,kind) => item(id,kind).locator('.calendar-grip.'+edge)
  const width = () => view.locator('.calendar-day-track').first().evaluate(el => el.getBoundingClientRect().width)
  const edits = () => page.evaluate(() => window.edits)
  const mode = page.getByLabel('Calendar view',{exact:true})
  async function drag(handle,dx,dy,beforeRelease) {
    await handle.scrollIntoViewIfNeeded()
    const box = await handle.boundingBox()
    assert.ok(box && box.width > 0 && box.height > 0)
    const x = box.x + box.width/2, y = box.y + box.height/2
    assert.equal(await handle.evaluate((el,p) => el.contains(document.elementFromPoint(p.x,p.y)),{x,y}),true,'target must win hit testing')
    await page.mouse.move(x,y)
    await page.mouse.down()
    await page.mouse.move(x+dx,y+dy,{steps:5})
    if (beforeRelease) await beforeRelease()
    await page.mouse.up()
  }
  async function nextWrite(handle,dx,dy) {
    const before = (await edits()).length
    await drag(handle,dx,dy,async () => {
      assert.equal((await edits()).length,before,'preview must not save')
      await view.locator('[role=status]').filter({hasText:'Release to resize'}).waitFor()
    })
    await page.waitForFunction(count => window.edits.length === count+1,before)
    return (await edits()).at(-1)
  }
  await mode.selectOption('week')
  const calendarDate = page.getByLabel('Choose calendar date')
  await calendarDate.fill('2026-11-02')
  await calendarDate.dispatchEvent('change')
  await grip('event-review','end').waitFor()
  assert.equal(await grip('task-today','start','.all-day-event').count(),0)
  assert.equal(await item('event-other').locator('.calendar-grip').count(),0)
  assert.equal(await item('overnight').count(),2)
  assert.equal(await item('overnight').first().locator('.calendar-grip.end').count(),0)
  assert.equal(await item('overnight').last().locator('.calendar-grip.start').count(),0)
  const resized = await nextWrite(grip('event-review','end'),0,24)
  assert.deepEqual(resized,{id:'event-review',etag:'event-v1',start:'2026-11-02T10:00:00Z',end:'2026-11-02T11:30:00.000Z',allDay:false})
  const work = await nextWrite(grip('card-mine','start','.all-day-event'),await width(),0)
  assert.deepEqual(work,{id:'card-mine',etag:'deck-v1',start:'2026-11-03T08:00:00.000Z',due:'2026-11-05T19:00:00Z'})
  const allDay = await nextWrite(grip('event-all-day','end','.all-day-event'),-await width(),0)
  assert.equal(allDay.start,'2026-11-04')
  assert.equal(allDay.end,'2026-11-05')
  const task = await nextWrite(grip('task-personal','end'),0,12)
  assert.equal(task.due,'2026-11-03T10:15:00.000Z')
  assert.equal(task.start,'2026-11-03T09:00:00Z')
  const beforePlan = (await edits()).length
  await drag(grip('task-today','end','.planned'),0,24)
  await page.waitForFunction(() => window.fixtureState.workspace.plans[0].end === '2026-11-04T12:30:00.000Z')
  assert.equal((await edits()).length,beforePlan)
  await mode.selectOption('day')
  const day = await nextWrite(grip('event-review','start'),0,-12)
  assert.equal(day.start,'2026-11-02T09:45:00.000Z')
  assert.equal(day.end,resized.end)
  const count = (await edits()).length
  const end = grip('event-review','end')
  await drag(end,0,3)
  await drag(end,0,-120)
  await drag(end,0,24,() => page.keyboard.press('Escape'))
  await drag(end,0,24,() => view.dispatchEvent('pointercancel'))
  await drag(end,0,-1500)
  await drag(end,0,24,async () => {
    await page.evaluate(() => {
      window.fixtureState.records.find(r => r.id === 'event-review').etag = 'collaborator'
      window.publish()
    })
  })
  assert.equal((await edits()).length,count)
  await drag(end,0,24,async () => {
    await page.evaluate(() => {
      window.fixtureState.records.find(r => r.id === 'event-review').readonly = true
      window.publish()
    })
    await end.waitFor({state:'detached'})
  })
  assert.equal((await edits()).length,count)
  await page.evaluate(() => {
    window.fixtureState.records.find(r => r.id === 'event-review').readonly = false
    window.publish()
  })
  await mode.selectOption('month')
  const segments = item('long','.month-item')
  assert.ok(await segments.count()>2)
  assert.equal(await segments.nth(1).locator('.calendar-grip').count(),0)
  const dayWidth = await view.locator('.month-cell').first().evaluate(el => el.getBoundingClientRect().width)
  const month = await nextWrite(grip('event-review','end','.month-item'),dayWidth,0)
  assert.equal(month.end,'2026-11-03T11:30:00.000Z')
  assert.equal(month.start,day.start)
  await page.getByRole('tab',{name:'Overview',exact:true}).click()
  const overviewEdit = await nextWrite(grip('event-review','start'),0,12)
  assert.equal(overviewEdit.start,'2026-11-02T10:00:00.000Z')
  assert.equal(overviewEdit.end,month.end)
  await drag(item('task-personal'),0,24)
  await page.waitForFunction(() => window.edits.at(-1)?.id==='task-personal')
  const bodyMove = (await edits()).at(-1)
  assert.equal(Date.parse(bodyMove.start)-Date.parse(task.start),1800000)
  assert.equal(Date.parse(bodyMove.due)-Date.parse(task.due),1800000)
  console.log('Windows Calendar boundary gestures passed in Week, Day, Month and Overview.')
} finally {
  await browser?.close()
  await server.close()
}
