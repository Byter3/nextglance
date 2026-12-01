import test from 'node:test'
import assert from 'node:assert/strict'
import {NextcloudClient} from '../packages/nextcloud/src/nextcloud.mjs'

const SERVER = 'https://calendar.example.test/nextcloud'
const CALENDAR = `${SERVER}/remote.php/dav/calendars/fixture/work/`
const RANGE = {from: Date.parse('2026-11-20T00:00:00Z'), to: Date.parse('2026-11-27T00:00:00Z'), collectionIds: null}
const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const row = (href, props) => `<d:response><d:href>${escape(href)}</d:href><d:propstat><d:prop>${props}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`
const multi = rows => new Response(`<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">${rows.join('')}</d:multistatus>`, {status: 207})
const book = (id, etag, start, title = id) => ({
  href:`${CALENDAR}${id}.ics`, etag, start,
  body:`BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:${id}\r\nSUMMARY:${title}\r\nDTSTART:${new Date(start).toISOString().replace(/[-:]|\.\d{3}/g,'')}\r\nDURATION:PT1H\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`,
})

function server(historyCount = 0) {
  const items = new Map([['one',book('one','"1"',RANGE.from + 3_600_000)],['two',book('two','"1"',RANGE.to - 3_600_000)]])
  for (let index = 0; index < historyCount; index++) items.set(`old-${index}`, book(`old-${index}`,'"1"',Date.UTC(2000,0,1)+index*8_000))
  const requests = [], downloaded = [], diagnostics = [], entries = new Map()
  const resourceCache = {
    get: async ({href}) => entries.get(href) || null,
    put: async entry => entries.set(entry.href, entry),
    remove: async ({href}) => entries.delete(href),
    prune: async ({hrefs}) => { for (const href of entries.keys()) if (!hrefs.includes(href)) entries.delete(href) },
    retainCollections: async ({collections}) => {if (!collections.includes(CALENDAR)) entries.clear()},
    clear: async () => entries.clear(),
  }
  const control = {items,requests,downloaded,diagnostics,deny:false,unsupportedListing:false,changeAfterListing:false,token:'token:1'}
  const version = item => `<d:getetag>${escape(item.etag)}</d:getetag>`
  const withBody = item => {downloaded.push(item.href);return row(item.href,`${version(item)}<c:calendar-data>${escape(item.body)}</c:calendar-data>`)}
  control.connect = (durable = false) => {
    const client = new NextcloudClient({serverUrl: SERVER, username:'fixture'}, {
      authentication:'delegated', accountKey:'fixture', now:()=>new Date(RANGE.from), includeTheme:false, onDiagnostic:value=>diagnostics.push(value),
      ...(durable?{resourceCache}:{}),
      fetch: async (url, input) => {
        requests.push({url,method:input.method,body:input.body})
        if (input.method === 'PROPFIND') return multi([row(CALENDAR,'<d:resourcetype><d:collection/></d:resourcetype>'),...[...items.values()].map(item=>row(item.href,version(item)))])
        if (input.body.includes('calendar-query')) {
          if (control.deny) return new Response('',{status:403})
          assert.match(input.body,/time-range start="20261120T000000Z" end="20261127T000000Z"/)
          const includeBodies = input.body.includes('<c:calendar-data/>')
          if (!includeBodies && control.unsupportedListing) return new Response('',{status:405})
          const visible = [...items.values()].filter(item=>item.start < RANGE.to && item.start + 3_600_000 > RANGE.from)
          const result = multi(visible.map(item=>includeBodies ? withBody(item) : row(item.href,version(item))))
          if (!includeBodies && control.changeAfterListing) items.set('one',book('one','"3"',RANGE.from+3_600_000,'Racing edit'))
          return result
        }
        if (input.body.includes('calendar-multiget')) return multi([...items.values()].filter(item=>input.body.includes(`>${new URL(item.href).pathname}<`)).map(withBody))
        assert.fail(`Unexpected fixture request ${input.method}`)
      },
    })
    client.discovered = true
    client.refreshCapabilities = async () => false
    client.discoverCalendars = async () => [{href:CALENDAR,title:'Fixture calendar',components:['VEVENT'],readonly:false,token:{kind:'sync-token',value:control.token}}]
    return client
  }
  return control
}

const read = client => client.readTimeline(RANGE,{sources:['calendar']})

test('bounded Calendar reads request visible bodies first, then zero unchanged bodies and only the edited event',async()=>{
  const fixture = server(10_000), client = fixture.connect()
  fixture.items.set('boundary',book('boundary','"1"',RANGE.to))
  assert.deepEqual((await read(client)).records.map(item=>item.title),['one','two'])
  assert.equal(fixture.requests.length,1,'first range uses a single bounded REPORT')
  assert.deepEqual(fixture.downloaded,[`${CALENDAR}one.ics`,`${CALENDAR}two.ics`])
  fixture.downloaded.length=0
  const unchanged = await client.readAll({sources:['calendar'],calendarWindow:RANGE})
  assert.equal(unchanged.statuses[0].state,'connected')
  assert.deepEqual(unchanged.records.map(item=>item.title),['one','two'])
  assert.deepEqual(fixture.downloaded,[])
  assert.doesNotMatch(fixture.requests.at(-1).body,/<c:calendar-data\/>/)
  fixture.items.set('one',book('one','"2"',RANGE.from+3_600_000,'Renamed'))
  fixture.items.set('two',book('two','"2"',RANGE.to,'Moved outside this range'))
  const changed=await read(client)
  assert.deepEqual(changed.records.map(item=>item.title),['Renamed'])
  assert.deepEqual(fixture.downloaded,[`${CALENDAR}one.ics`])
  assert.match(fixture.requests.at(-1).body,/calendar-multiget/)
  assert.deepEqual(fixture.diagnostics.filter(item=>item.stage==='download').map(item=>[item.total,item.downloads]),[[2,2],[2,0],[1,1]])
})

test('a new reader can reuse a validated durable baseline without downloading visible bodies',async()=>{
  const fixture=server(), first=fixture.connect(true)
  const saved=await first.readAll({sources:['calendar']})
  const reopened=fixture.connect(true)
  assert.equal(saved.davCheckpoint.collections.length,1)
  assert.equal(reopened.primeDavState({accountKey:'fixture',records:saved.records,collections:saved.collections,checkpoint:saved.davCheckpoint}), true)
  fixture.downloaded.length=0
  const restored=await reopened.readAll({sources:['calendar']})
  assert.equal(restored.records.length,2)
  assert.equal((await read(reopened)).records.length,2)
  assert.deepEqual(fixture.downloaded,[])
  assert.deepEqual(reopened.davCheckpoint(),saved.davCheckpoint,'scoped results leave complete certification intact')
})

test('a changed recurring exception refreshes its one calendar document and retains occurrence identity',async()=>{
  const fixture=server(), client=fixture.connect()
  const series=book('series','"1"',Date.parse('2026-11-20T09:00:00Z'),'Daily review')
  series.body=series.body.replace('DURATION:PT1H\r\n','DURATION:PT1H\r\nRRULE:FREQ=DAILY;COUNT=3\r\n')
  fixture.items.set('series',series)
  const original=(await read(client)).records.filter(record=>record.title==='Daily review')
  assert.equal(original.length,3)
  fixture.downloaded.length=0
  fixture.items.set('series',{...series,etag:'"2"',body:series.body.replace('END:VCALENDAR',[
    'BEGIN:VEVENT','UID:series','RECURRENCE-ID:20261121T090000Z','SUMMARY:Moved review','DTSTART:20261121T130000Z','DURATION:PT1H','END:VEVENT','END:VCALENDAR',
  ].join('\r\n'))})
  const records=(await read(client)).records
  const moved=records.find(record=>record.title==='Moved review')
  assert.equal(moved.id, original.find(record=>record.start==='2026-11-21T09:00:00.000Z').id)
  assert.equal(moved.start,'2026-11-21T13:00:00.000Z')
  assert.equal(records.filter(record=>record.title==='Daily review').length,2)
  assert.deepEqual(fixture.downloaded,[series.href])
})

test('a racing body cannot certify a bounded result and permission loss gets no fallback request',async()=>{
  const fixture=server(), client=fixture.connect(true)
  const baseline=await client.readAll({sources:['calendar']})
  fixture.items.set('one',book('one','"2"',RANGE.from+3_600_000))
  fixture.changeAfterListing=true
  const racing=await read(client)
  assert.equal(racing.statuses[0].errorCode,'CONFLICT')
  assert.equal(racing.records.length,0)
  assert.deepEqual(client.davCheckpoint(),baseline.davCheckpoint)
  fixture.deny=true
  fixture.requests.length=0
  const denied=await read(client)
  assert.equal(denied.statuses[0].state,'error')
  assert.equal(denied.statuses[0].revokedCollectionIds.length,1)
  assert.equal(fixture.requests.length,1)
  assert.equal(client.davCheckpoint().collections.length,0)
})

test('servers without validator-only calendar queries retain the bounded body query',async()=>{
  const fixture=server(), client=fixture.connect()
  await read(client)
  fixture.unsupportedListing=true
  fixture.downloaded.length=0
  assert.equal((await read(client)).records.length,2)
  assert.equal(fixture.downloaded.length,2)
  assert.equal(fixture.requests.length,3)
})
