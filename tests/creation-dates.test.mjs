import assert from 'node:assert/strict'
import test from 'node:test'
import {creationDateInputs,creationDatePayload,creationRangeFromInputs,convertCreationDateMode,shiftCreationDay,pickCreationDate,pickerMonth} from '@nextspace/core/creation-dates.mjs'

test('calendar picker starts on the local week and crosses month ends including leap years',()=>{
  const {month,days}=pickerMonth('2028-01-31',1,1)
  assert.equal(month,'2028-02-01')
  assert.equal(days[0],'2028-01-31')
  assert.equal(days.at(-1),'2028-03-05')
  assert.ok(days.includes('2028-02-29'))
  assert.equal(pickerMonth('2028-01-31',-1,0).days[0],'2027-11-28')
})

test('quick deadlines preserve date-only tasks, independent work bounds and inclusive deadlines',()=>{
  const now=new Date(2026,11,31,23,55)
  const draft={start:'',end:'',allDay:true}
  const tomorrow=pickCreationDate('task',draft,'end',{daysFromToday:1},now)
  assert.deepEqual(creationDatePayload('task',tomorrow),{due:'2027-01-01'})
  const started=pickCreationDate('task',tomorrow,'start',{daysFromToday:0},now)
  assert.deepEqual(creationDatePayload('task',started),{start:'2026-12-31',due:'2027-01-01'})
  const invalid=pickCreationDate('card',started,'start',{daysFromToday:7},now)
  assert.throws(()=>creationDatePayload('card',invalid),/deadline cannot be before/)
  assert.equal(draft.start,'')
  assert.equal(draft.end,'')
})

test('date and time shortcuts preserve a timed event duration, allow explicit end edits and validate ranges',()=>{
  const now=new Date(2026,10,30,18)
  const timed={start:'2026-11-01T22:45',end:'2026-11-02T00:15',allDay:false}
  const moved=pickCreationDate('event',timed,'start',{daysFromToday:1},now)
  assert.deepEqual(moved,{start:'2026-12-01T22:45',end:'2026-12-02T00:15',allDay:false})
  const changed=pickCreationDate('event',moved,'start',{time:'23:45'},now)
  assert.equal(changed.end,'2026-12-02T01:15')
  assert.equal(pickCreationDate('event',changed,'end',{duration:30},now).end,'2026-12-02T00:15')
  assert.throws(()=>pickCreationDate('event',changed,'end',{time:'27:30'},now),/valid local time/)
  const backwards=pickCreationDate('event',timed,'end',{day:'2026-10-25'},now)
  assert.throws(()=>creationDatePayload('event',backwards),/end after the start/)
})

test('all-day shortcuts preserve the exclusive day count across seasonal clock changes',()=>{
  const now=new Date(2026,2,28,21)
  const moved=pickCreationDate('event',{start:'2026-01-03',end:'2026-01-06',allDay:true},'start',{daysFromToday:0},now)
  assert.deepEqual(moved,{start:'2026-03-28',end:'2026-03-31',allDay:true})
})

test('same selected day creates an inclusive work deadline and an exclusive event end',()=>{
  const range={start:'2026-11-02',end:'2026-11-03',allDay:true}
  assert.deepEqual(creationDatePayload('event',creationDateInputs(range,'event')),{start:'2026-11-02',end:'2026-11-03',allDay:true})
  assert.deepEqual(creationDatePayload('task',creationDateInputs(range,'task')),{due:'2026-11-02'})
  assert.deepEqual(creationDatePayload('card',creationDateInputs(range,'card')),{start:'2026-11-02',due:'2026-11-02'})
})

test('multi-day selection retains every selected day for tasks, cards and events',()=>{
  const range={start:'2026-10-31',end:'2026-11-04',allDay:true}
  assert.equal(creationDateInputs(range,'event').end,'2026-11-04')
  assert.equal(creationDateInputs(range,'task').end,'2026-11-03')
  assert.equal(creationDateInputs(range,'card').end,'2026-11-03')
})

test('timed selection preserves both instants in creation payloads',()=>{
  const range={start:'2026-11-03T09:15:00+01:00',end:'2026-11-03T11:45:00+01:00',allDay:false}
  const event=creationDatePayload('event',creationDateInputs(range,'event'))
  assert.equal(+new Date(event.start),+new Date(range.start));assert.equal(+new Date(event.end),+new Date(range.end))
  const card=creationDatePayload('card',creationDateInputs(range,'card'))
  assert.equal(card.start,event.start);assert.equal(card.due,event.end)
})

test('all-day toggle preserves multi-day coverage and restores original timed fields',()=>{
  const timed={start:'2026-11-02T13:15',end:'2026-11-04T16:45',allDay:false}
  const allDay=convertCreationDateMode(timed,true,'event')
  assert.deepEqual(allDay,{start:'2026-11-02',end:'2026-11-05',allDay:true})
  assert.deepEqual(convertCreationDateMode(allDay,false,'event',timed),timed)
  assert.deepEqual(convertCreationDateMode({...allDay,end:'2026-11-06'},false,'event',timed),{start:'2026-11-02T09:00',end:'2026-11-05T10:00',allDay:false})
})

test('midnight event end does not gain another all-day date',()=>{
  assert.deepEqual(convertCreationDateMode({start:'2026-11-02T13:00',end:'2026-11-04T00:00',allDay:false},true,'event'),{start:'2026-11-02',end:'2026-11-04',allDay:true})
})

test('default event becomes one valid all-day event when toggled',()=>{
  const draft=creationDateInputs(undefined,'event',new Date(2026,10,2))
  assert.deepEqual(creationDatePayload('event',convertCreationDateMode(draft,true,'event')),{start:'2026-11-02',end:'2026-11-03',allDay:true})
})

test('due-only work stays due-only when toggling date mode',()=>{
  const draft={start:'',end:'2026-11-04T16:45',allDay:false}
  const allDay=convertCreationDateMode(draft,true,'task')
  assert.deepEqual(allDay,{start:'',end:'2026-11-04',allDay:true})
  assert.deepEqual(creationDatePayload('task',allDay),{due:'2026-11-04'})
  assert.deepEqual(convertCreationDateMode(allDay,false,'task',draft),draft)
})

test('invalid date ranges are rejected while optional work dates and notes stay valid',()=>{
  assert.throws(()=>creationDatePayload('event',{start:'2026-11-02',end:'2026-11-02',allDay:true}),/end after/)
  assert.throws(()=>creationDatePayload('task',{start:'2026-11-03',end:'2026-11-02',allDay:true}),/after its start/)
  assert.throws(()=>creationDatePayload('task',{start:'2026-11-02',end:'2026-11-02',allDay:true}),/leave Start empty/)
  assert.throws(()=>creationDatePayload('card',{start:'2026-02-31',end:'',allDay:true}),/valid dates/)
  assert.deepEqual(creationDatePayload('task',{start:'',end:'',allDay:true}),{})
  assert.deepEqual(creationDatePayload('note',{start:'invalid',end:'invalid',allDay:false}),{})
})

test('day arithmetic uses local calendar days over DST transitions',()=>{
  assert.equal(shiftCreationDay('2026-03-28',2),'2026-03-30')
  assert.equal(shiftCreationDay('2026-10-24',2),'2026-10-26')
})

test('changing item type preserves edited coverage with inclusive work and exclusive event bounds',()=>{
  const range=creationRangeFromInputs('task',{start:'2026-11-02',end:'2026-11-05',allDay:true})
  assert.deepEqual(creationDateInputs(range,'event'),{start:'2026-11-02',end:'2026-11-06',allDay:true})
  assert.deepEqual(creationDateInputs(range,'card'),{start:'2026-11-02',end:'2026-11-05',allDay:true})
  const oneDay=creationRangeFromInputs('task',{start:'',end:'2026-11-02',allDay:true})
  assert.deepEqual(creationDateInputs(oneDay,'event'),{start:'2026-11-02',end:'2026-11-03',allDay:true})
  const timed={start:'2026-11-03T10:15',end:'2026-11-05T11:45',allDay:false}
  assert.deepEqual(creationDateInputs(creationRangeFromInputs('event',timed),'card'),timed)
})
