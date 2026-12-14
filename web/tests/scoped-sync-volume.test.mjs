import assert from 'node:assert/strict'
import {performance} from 'node:perf_hooks'
import test from 'node:test'
import {createWebController} from '../src/session-controller.mjs'
import {createPlannerWorkspace} from '@nextspace/core/planner.mjs'

const origin = 'https://cloud.example.test', base = '/cloud', serverUrl = origin + base
const sessionUrl = serverUrl + '/apps/nextglance/session'
const dav = base + '/remote.php/dav/', principal = dav + 'principals/users/fixture/', home = dav + 'calendars/fixture/'
const calendar = home + 'planning/', tasks = home + 'tasks/'
const now = new Date('2026-11-29T12:00:00Z'), day = 86_400_000
const eventCount = 9700, taskCount = 300

test('one verified edit preserves all 9,999 other immutable display rows while resolving Deck aliases',async t=>{
  const records=Array.from({length:10000},(_,index)=>{
    const source=index<2000?'tasks':index<9900?'calendar':'deck'
    const kind=source==='tasks'?'task':source==='deck'?'card':'event'
    const key='0123456789abcdef:'+source+':'+index
    return {id:key,source,kind,title:'Fictional row '+index,collectionId:source,readonly:false,completed:false,identity:{source,key,aliases:[key]}}
  })
  const sources=['tasks','calendar','deck','notes','collectives']
  const native={
    readAll:async()=>({records,collections:sources.map(source=>({source,id:source,title:source,readonly:false})),statuses:sources.map(source=>({source,state:'connected'}))}),
    savedRecord:async(previous,collection,saved)=>({...previous,identity:structuredClone(previous.identity),...saved}),
    setTaskCompleted:async input=>({completed:input.completed}),
    setDeckDependency:async()=>({nativeDependencies:[records[9901].id]}),
  }
  const api=createWebController({
    origin,sessionUrl,requestToken:()=> 'fixture-token',fetch:async()=>Response.json({appId:'nextglance',userId:'fixture',serverUrl,basePath:base,sessionUrl}),
    reuseDisplayRecords:true,createClient:()=>native,createFolder:()=>({readWorkspace:async()=>({workspace:createPlannerWorkspace(),etag:'1'}),writeWorkspace:async()=>assert.fail('unexpected metadata write')}),
  })
  t.after(()=>api.dispose())
  await api.getState()
  let state=await api.refresh()
  const task=state.records.find(r=>r.kind==='task'),[card,other]=state.records.filter(r=>r.kind==='card')
  let latest
  api.subscribe(snapshot=>{latest=snapshot})
  const measure=async (label,operation)=>{
    const prev=new Set(state.records),start=performance.now()
    state=await operation()
    t.diagnostic(label+' session edit, 10,000 rows, mocked transport '+(performance.now()-start).toFixed(1)+' ms')
    for (const result of [latest,state]){
      assert.equal(result.records.length,10000)
      assert.equal(result.records.filter(r=>prev.has(r)).length,9999)
    }
  }
  await measure('Task',()=>api.setTaskCompleted({id:task.id,completed:true}))
  assert.equal(state.records.find(r=>r.id===task.id).completed,true)
  await measure('Deck',()=>api.setDeckDependency({fromId:card.id,toId:other.id}))
  assert.deepEqual(state.records.find(r=>r.id===card.id).nativeDependencies,[other.id])
})
const dates = Array.from({length:eventCount}, (_, index) => new Date(now.getTime() + (100 - eventCount + index) * day))
const escape = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const xmlRow = (href, properties) => '<d:response><d:href>' + href + '</d:href><d:propstat><d:prop>' + properties + '</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>'
const xml = rows => new Response('<d:multistatus xmlns:d="DAV:" xmlns:cs="http://calendarserver.org/ns/" xmlns:c="urn:ietf:params:xml:ns:caldav">' + rows + '</d:multistatus>', {status:207})
const ocs = data => Response.json({ocs:{meta:{status:'ok',statuscode:100},data}})
const formatDate = date => date.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'')
const parseDate = value => Date.parse(value.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/,'$1-$2-$3T$4:$5:$6Z'))
const iCalendar = (component, properties) => ['BEGIN:VCALENDAR','VERSION:2.0','BEGIN:' + component,'DTSTAMP:' + formatDate(now),...properties,'END:' + component,'END:VCALENDAR',''].join('\r\n')

function serverFixture() {
  const requests = []
  let changedIndex = -1, revision = 1
  const collection = component => '<d:displayname>Fictional planning</d:displayname><d:resourcetype><d:collection/><c:calendar/></d:resourcetype>' +
    '<c:supported-calendar-component-set><c:comp name="' + component + '"/></c:supported-calendar-component-set>' +
    '<d:current-user-privilege-set><d:privilege><d:write/></d:privilege></d:current-user-privilege-set><cs:getctag>tag-' + revision + '</cs:getctag>'
  const taskRows = Array.from({length:taskCount}, (_, index) => ({
    index,etag:'"task-'+index+'"',raw:iCalendar('VTODO',['UID:task-'+index,'SUMMARY:Fictional task '+index,
      ...(index===0?['DUE;VALUE=DATE:20271018','PRIORITY:3']:[])]),
  }))
  function eventReport(body, request) {
    let indices
    if (body.includes('calendar-multiget')) {
      indices = [...body.matchAll(/<d:href>([^<]+)<\/d:href>/g)].map(match => Number(new URL(match[1], origin).pathname.slice(calendar.length,-4)))
    } else {
      const datesInRequest = body.match(/time-range start="([^"]+)" end="([^"]+)"/)
      assert.ok(datesInRequest, 'Calendar REPORT is bounded by the selected date range')
      const from = parseDate(datesInRequest[1]), to = parseDate(datesInRequest[2])
      request.days = (to - from) / day
      indices = dates.flatMap((date, index) => date.getTime() + 3_600_000 > from && date < to ? [index] : [])
    }
    const includeBody = body.includes('calendar-data')
    return xml(indices.map(index => {
      const date = dates[index]
      assert.ok(date, 'Every requested resource came from the fictional Calendar')
      const etag = '<d:getetag>"event-' + index + '-' + (index === changedIndex ? revision : 1) + '"</d:getetag>'
      if (!includeBody) return xmlRow(calendar + index + '.ics', etag)
      request.eventBodies++
      const raw = iCalendar('VEVENT',[
        'UID:event-' + index,
        'DTSTART:' + formatDate(date),
        'DTEND:' + formatDate(new Date(date.getTime() + 3_600_000)),
        'SUMMARY:' + (index === changedIndex ? 'Edited in another Nextcloud session' : 'Fictional event ' + index),
        'DESCRIPTION:Fictional meeting notes',
      ])
      return xmlRow(calendar + index + '.ics', etag + '<c:calendar-data>' + escape(raw) + '</c:calendar-data>')
    }).join(''))
  }
  async function fetch(url, options) {
    const target = new URL(url), {pathname:path} = target, {method} = options
    const body = options.body || ''
    const request = {method,eventBodies:0,taskBodies:0}
    requests.push(request)
    assert.equal(target.origin, origin)
    assert.equal(options.credentials, 'same-origin')
    assert.equal(new Headers(options.headers).has('Authorization'), false)
    if (url === sessionUrl) return Response.json({appId:'nextglance',userId:'fixture',serverUrl,basePath:base,sessionUrl})
    if (path === base + '/ocs/v2.php/cloud/user') return ocs({id:'fixture'})
    if (path === base + '/ocs/v2.php/cloud/capabilities') return ocs({capabilities:{}})
    if (path === dav) return xml(xmlRow(path,'<d:current-user-principal><d:href>' + principal + '</d:href></d:current-user-principal>'))
    if (path === principal) return xml(xmlRow(path,'<c:calendar-home-set><d:href>' + home + '</d:href></c:calendar-home-set>'))
    if (path === home) return xml(xmlRow(calendar,collection('VEVENT')) + xmlRow(tasks,collection('VTODO')))
    if (path === tasks && method === 'PROPFIND') return xml(xmlRow(tasks,collection('VTODO')))
    if (path === calendar && method === 'REPORT') return eventReport(body, request)
    if (path === tasks && method === 'REPORT') {
      const includeBody = body.includes('calendar-data')
      if (includeBody) request.taskBodies = taskCount
      return xml(taskRows.map(({index,raw,etag}) => xmlRow(tasks + index + '.ics','<d:getetag>'+etag+'</d:getetag>' +
        (includeBody ? '<c:calendar-data>' + escape(raw) + '</c:calendar-data>' : ''))).join(''))
    }
    if(path===tasks+'0.ics'&&method==='PUT'){
      const task=taskRows[0]
      if(new Headers(options.headers).get('If-Match')!==task.etag)return new Response(null,{status:412})
      task.raw=body
      task.etag='"task-edited-'+(++revision)+'"'
      return new Response(null,{status:204,headers:{ETag:task.etag}})
    }
    if(path===tasks+'0.ics'&&method==='GET')return new Response(taskRows[0].raw,{headers:{ETag:taskRows[0].etag,'Content-Type':'text/calendar'}})
    if (path.includes('/Workspace/')) return new Response(null,{status:404})
    if (/\/apps\/(?:deck\/api\/v1\.0\/boards|notes\/api\/v1\/notes)$/.test(path)) return Response.json([])
    if (path.endsWith('/apps/collectives/api/v1.0/collectives')) return ocs([])
    assert.fail('Unexpected fixture request ' + method + ' ' + path)
  }
  return {
    fetch,requests,
    changeTaskTitle(){
      taskRows[0].raw=taskRows[0].raw.replace('SUMMARY:Fictional task 0','SUMMARY:Updated elsewhere')
      taskRows[0].etag='"collaborator"'
    },
    changeEvent(instant) {
      changedIndex = dates.findIndex(date => date.getTime() === instant)
      assert.notEqual(changedIndex, -1)
      revision++
    },
  }
}

function traffic(requests, from) {
  const selected = requests.slice(from)
  return {
    requests:selected.length,
    eventBodies:selected.reduce((total, value) => total + value.eventBodies, 0),
    taskBodies:selected.reduce((total, value) => total + value.taskBodies, 0),
    days:selected.find(value => value.days)?.days,
  }
}

test('Priorities can use undated tasks and edit a task outside the Calendar window through the installed session',async t=>{
  const {fetch,requests,changeTaskTitle}=serverFixture()
  const api=createWebController({origin,sessionUrl,fetch,requestToken:()=> 'fixture-token',now:()=>now})
  t.after(()=>api.dispose())
  await api.getState()
  const initial=await api.refresh()
  const task=initial.records.find(record=>record.title==='Fictional task 0')
  assert.equal(task.due,'2027-10-18')
  assert.equal(task.priority,3)
  assert.ok(initial.records.some(record=>record.kind==='task'&&!record.due))
  const change=async(record,highPriority)=>(await api.updateRecordAppearance({id:record.id,etag:record.etag,highPriority})).records.find(row=>row.id===record.id)
  changeTaskTitle()
  await assert.rejects(change(task,true),{code:'CONFLICT'})
  const reviewed=(await api.refreshRecordForEdit({id:task.id})).records.find(record=>record.id===task.id)
  assert.equal(reviewed.title,'Updated elsewhere')
  const marked=await change(reviewed,true)
  assert.equal(marked.priority,3)
  assert.deepEqual(marked.tags,['High Priority'])
  const cleared=await change(marked,false)
  assert.equal(cleared.priority,0)
  assert.deepEqual(cleared.tags,[])
  assert.equal(cleared.title,'Updated elsewhere')
  assert.equal(requests.filter(row=>row.method==='PUT').length,3)
})

test('Web opens and refreshes a bounded range from ten thousand fictional native items', {timeout:15000}, async t => {
  const {fetch,requests,changeEvent} = serverFixture()
  const api = createWebController({origin,sessionUrl,fetch,requestToken:()=> 'fixture-token',now:()=>now})
  t.after(() => api.dispose())
  const ready = new Promise(resolve => api.subscribe(value => {
    if (value.records.some(record => record.source === 'calendar')) resolve(value)
  }))
  const start = performance.now(), shell = await api.getStartupState(), shellMs = performance.now() - start
  assert.equal(shell.connection.connected, true)
  const first = await ready, firstCalendarMs = performance.now() - start, opening = traffic(requests, 0)
  assert.equal(first.records.filter(record => record.source === 'calendar').length, 104)
  assert.equal(opening.eventBodies, 104)
  assert.equal(opening.taskBodies, taskCount)
  const instant = now.getTime() - 650 * day
  const older = {from:instant-day,to:instant+6*day}
  await api.refresh()
  const olderStart = requests.length, navigate = performance.now()
  const historical = await api.readCalendarWindow(older)
  const historyMs = performance.now() - navigate, history = traffic(requests, olderStart)
  assert.equal(history.days, 7)
  assert.equal(history.eventBodies, 7)
  assert.equal(history.taskBodies, 0)
  const collection = historical.collections.find(value => value.source === 'calendar')
  const scope = {...older,collectionIds:[collection.id]}
  const warmStart = requests.length
  await api.refreshTimeline(scope)
  const warm = traffic(requests, warmStart)
  assert.equal(warm.eventBodies, 0)
  assert.equal(warm.taskBodies, 0)
  const probeStart = requests.length, baseline = await api.checkTimeline(scope)
  changeEvent(instant)
  const editStart = performance.now()
  assert.notEqual(await api.checkTimeline(scope), baseline)
  const edited = await api.refreshTimeline(scope)
  const editMs = performance.now() - editStart, collaborator = traffic(requests, probeStart)
  assert.equal(edited.records.filter(record => record.title === 'Edited in another Nextcloud session').length, 1)
  assert.equal(edited.records.filter(record => record.source === 'calendar').length, 111)
  assert.equal(edited.records.filter(record => record.source === 'tasks').length, taskCount)
  assert.equal(collaborator.eventBodies, 1)
  assert.equal(collaborator.taskBodies, 0)
  assert.ok(requests.every(request => ['GET','PROPFIND','REPORT'].includes(request.method)))
  t.diagnostic(JSON.stringify({sourceEvents:eventCount,sourceTasks:taskCount,shellMs,firstCalendarMs,historyMs,editMs,opening,history,warm,collaborator}))
})
