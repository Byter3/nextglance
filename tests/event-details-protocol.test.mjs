import test from 'node:test';
import assert from 'node:assert/strict';
import ICAL from 'ical.js';
import {nativePermissionResponse} from './native-permission-fixtures.mjs';
import {NextcloudClient} from '@nextspace/nextcloud-node/nextcloud.mjs';
import {validRecord} from '@nextspace/core/source-refresh.mjs';
import {adoptCalendarSeriesEdit,normalizeEventDetails,normalizeEventReminders,linkedEventDescription,newEventDetails} from '@nextspace/core/event-details.mjs';

const server='https://cloud.example.test', href=server+'/remote.php/dav/calendars/alex/work/event.ics';
const collection={id:'calendar-work',source:'calendar',title:'Work',remote:{href:server+'/remote.php/dav/calendars/alex/work/'}};
const alarm=(minutes,extra='')=>`BEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER:-PT${minutes}M\r\nDESCRIPTION:Original reminder\r\n${extra}END:VALARM\r\n`;
const document=(alarms='',extra='')=>`BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:event-1\r\nSUMMARY:Original\r\nDESCRIPTION:Keep description\r\nLOCATION:Room A\r\nDTSTART;TZID=Europe/Budapest:20261120T100000\r\nDURATION:PT1H\r\nX-CUSTOM:keep\r\n${extra}${alarms}END:VEVENT\r\nEND:VCALENDAR\r\n`;
const event=raw=>new ICAL.Component(ICAL.parse(raw)).getFirstSubcomponent('vevent');
test('delete a moved occurrence by its original slot without touching other exclusions or the series',async()=>{
  const {client,state,record}=fixture(document('','RRULE:FREQ=WEEKLY\r\nEXDATE;TZID=Europe/Budapest:20261127T100000\r\n'));
  const moved=await client.savedRecord(record,collection,await client.updateEvent({id:record.id,etag:record.etag,recurrenceScope:'occurrence',start:'2026-11-21T11:00:00Z',end:'2026-11-21T12:00:00Z',allDay:false},record,collection));
  state.calls=[];
  const result=await client.deleteEvent({id:moved.id,etag:moved.etag,recurrenceScope:'occurrence'},moved,collection);
  assert.equal(result.occurrence,true);
  assert.match(result.raw,/EXDATE;TZID=Europe\/Budapest:20261120T100000/);
  assert.match(result.raw,/EXDATE;TZID=Europe\/Budapest:20261127T100000/);
  assert.doesNotMatch(result.raw,/RECURRENCE-ID/);
  assert.deepEqual(state.calls.map(c=>c.method||'GET'),['PROPFIND','PUT','GET']);
  assert.equal(client.calendarRecords(result.raw,href,result.etag,collection,new Date('2026-11-01'),new Date('2026-12-05')).length,1);
});

test('one all-day occurrence needs explicit scope and a reviewed version, and remains a DATE',async()=>{
  const {client,state,record}=fixture(document('','RRULE:FREQ=WEEKLY\r\n').replace('DTSTART;TZID=Europe/Budapest:20261120T100000\r\nDURATION:PT1H','DTSTART;VALUE=DATE:20261120\r\nDTEND;VALUE=DATE:20261121'));
  for(const input of [{},{recurrenceScope:'occurrence',etag:'"old"'},{recurrenceScope:'series'}]) await assert.rejects(client.deleteEvent({id:record.id,...input},record,collection));
  assert.equal(state.calls.length,0);
  const saved=await client.deleteEvent({id:record.id,etag:record.etag,recurrenceScope:'occurrence'},record,collection);
  assert.match(saved.raw,/EXDATE;VALUE=DATE:20261120/);
});

test('only the exact PUT and readback pair proves our revision to the delete queue',async()=>{
  for(const hideWriteTag of [true,false]){
    const {client,state,record}=fixture()
    state.hideWriteTag=hideWriteTag
    const receipt=await client.updateEvent({title:'Booked',etag:record.etag},record)
    assert.equal(receipt.etag,'"updated"')
    assert.equal(receipt.writeEtag,hideWriteTag?undefined:'"updated"')
    assert.equal(Object.keys(receipt).includes('writeEtag'),false)
  }
})
function fixture(raw=document()) {
  const state={raw,calls:[],readStatus:200,readRaw:undefined};
  const client=new NextcloudClient({serverUrl:server,username:'alex',appPassword:'fixture'},{now:()=>new Date('2026-11-13T12:00:00Z'),fetch:async(url,options)=>{
    state.calls.push({url,...options});
    const authority=nativePermissionResponse(url,options);if(authority)return authority;
    if(options.method==='PROPFIND' && options.body.includes('<d:getetag/>'))return new Response(`<d:multistatus xmlns:d="DAV:"><d:response><d:href>${url}</d:href><d:propstat><d:prop><d:getetag>"updated"</d:getetag></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>`,{status:207});
    const headers=state.hideEtags||(state.hideWriteTag&&options.method==='PUT')?{}:{ETag:'"updated"'};
    if(options.method==='PUT'){state.raw=options.body;return new Response(null,{status:204,headers})}
    return new Response(state.readRaw??state.raw,{status:state.readStatus,headers});
  }});
  const parse=body=>client.calendarRecords(body,href,'"original"',collection,new Date('2026-11-01'),new Date('2026-12-01'))[0];
  return {client,state,record:parse(raw),parse};
}

test('durable event recovery reads the exact current member with a strong revision',async()=>{
  const {client,state,record}=fixture()
  state.readRaw=document().replace('LOCATION:Room A','LOCATION:Studio')
  const result=await client.refreshRecordForEdit(record,collection)
  assert.equal(result.record.id,record.id)
  assert.equal(result.record.location,'Studio')
  assert.equal(result.record.etag,'"updated"')
  assert.ok(state.calls.every(call=>!['PUT','POST','DELETE'].includes(call.method)))
  state.readRaw=state.readRaw.replace('UID:event-1','UID:other')
  await assert.rejects(client.refreshRecordForEdit(record,collection),{code:'UNAVAILABLE'})
})

test('event details share bounded validation and creation defaults without changing omitted legacy fields',()=>{
  assert.deepEqual(normalizeEventDetails({title:'  Planning ',location:'',description:'',reminders:[30,0,15]},{requireTitle:true}),{title:'Planning',location:'',description:'',reminders:[0,15,30]});
  assert.deepEqual(normalizeEventDetails({}),{});
  for(const value of [null,15,[15,15],[-1],[1.5],[40321],[0,1,2,3,4,5],['15'],new Array(1)])assert.throws(()=>normalizeEventReminders(value),TypeError);
  for(const input of [{title:''},{title:'x'.repeat(501)},{location:'x'.repeat(2001)},{description:'x'.repeat(500001)},{title:'bad\0text'},{location:null}])assert.throws(()=>normalizeEventDetails(input),TypeError);
  const record={title:'Plan delivery',source:'deck',collectionTitle:'Studio',url:'https://cloud.example.test/apps/deck/board/1/card/2'};
  assert.equal(linkedEventDescription(record),'Scheduled work: Plan delivery\nSource: Studio\nhttps://cloud.example.test/apps/deck/board/1/card/2');
  assert.equal(linkedEventDescription({...record,collectionTitle:'',url:'https://user:secret@cloud.example.test'}),'Scheduled work: Plan delivery\nSource: Deck');
  for(const url of ['javascript:alert(1)','/relative','not a url'])assert.equal(linkedEventDescription({...record,url}).split('\n').length,2);
  assert.deepEqual(newEventDetails(),{title:'',location:'',description:'',reminders:[15],busy:true,repeat:'none'});
  const first=newEventDetails(record);first.reminders.push(30);assert.deepEqual(newEventDetails(record).reminders,[15]);
});

test('native event creation roundtrips location and DISPLAY reminders, without an implicit legacy alarm',async()=>{
  for(const reminders of [undefined,[],[0,15,40320]]){
    const {client,state}=fixture();
    const saved=await client.createEvent({title:'Custom title',location:'Studio, upstairs',description:'Linked work',start:'2026-11-20T10:00:00Z',end:'2026-11-20T11:00:00Z',...(reminders!==undefined?{reminders}:{})},collection);
    const projected=await client.createdRecord('calendar',saved,collection);
    assert.equal(projected.title,'Custom title');assert.equal(projected.location,'Studio, upstairs');assert.equal(projected.body,'Linked work');
    assert.deepEqual(projected.reminders,reminders||[]);assert.equal(projected.unsupportedReminderCount,0);
    assert.equal(state.calls[1].headers['If-None-Match'],'*');
    for(const item of event(saved.raw).getAllSubcomponents('valarm'))assert.equal(item.getFirstPropertyValue('description'),'Custom title');
  }
});

test('details-only writes preserve dates/duration/native properties and untouched alarms, then use targeted readback',async()=>{
  const raw=document(alarm(15,'X-PRIVATE:preserve\r\n')+alarm(30));
  const {client,state,record}=fixture(raw),before=event(raw);
  const saved=await client.updateEvent({id:record.id,etag:record.etag,title:' New title ',location:'',description:''},record);
  const after=event(saved.raw);
  assert.equal(after.getFirstPropertyValue('summary'),'New title');assert.equal(after.getFirstProperty('location'),null);assert.equal(after.getFirstProperty('description'),null);
  for(const name of ['dtstart','duration','x-custom'])assert.deepEqual(after.getFirstProperty(name).toJSON(),before.getFirstProperty(name).toJSON());
  assert.deepEqual(after.getAllSubcomponents('valarm').map(value=>value.toJSON()),before.getAllSubcomponents('valarm').map(value=>value.toJSON()));
  assert.deepEqual(state.calls.map(value=>value.method||'GET'),['PROPFIND','PUT','GET']);assert.equal(state.calls[1].headers['If-Match'],'"original"');assert.equal(state.calls[2].headers['If-Match'],'"updated"');
});

test('explicit reminders preserve nonbasic native alarms and offsets beyond the five-editable limit',async()=>{
  const unsupported=[alarm(60,'X-CUSTOM:keep\r\n'),alarm(70).replace('ACTION:DISPLAY','ACTION:AUDIO'),alarm(80).replace('ACTION:DISPLAY','ACTION:EMAIL'),alarm(90).replace('TRIGGER:-PT90M','TRIGGER;RELATED=END:-PT90M'),alarm(100).replace('TRIGGER:-PT100M','TRIGGER;VALUE=DATE-TIME:20261120T080000Z'),alarm(110,'REPEAT:2\r\nDURATION:PT5M\r\n')];
  const raw=document([1,2,3,4,5,6].map(value=>alarm(value)).join('')+unsupported.join(''));
  const {client,record}=fixture(raw);
  assert.deepEqual(record.reminders,[1,2,3,4,5]);assert.equal(record.unsupportedReminderCount,7);
  const saved=await client.updateEvent({reminders:[]},record),after=event(saved.raw);
  assert.equal(after.getAllSubcomponents('valarm').length,7);
  const expected=event(document(alarm(6)+unsupported.join(''))).getAllSubcomponents('valarm').map(value=>value.toJSON());
  assert.deepEqual(after.getAllSubcomponents('valarm').map(value=>value.toJSON()),expected);
});

test('retained reminder offsets preserve their descriptions while new offsets use the event title',async()=>{
  const {client,record}=fixture(document(alarm(15)+alarm(30)));
  const saved=await client.updateEvent({title:'Changed',reminders:[0,30]},record);
  const alarms=event(saved.raw).getAllSubcomponents('valarm');
  assert.equal(alarms.find(value=>value.getFirstPropertyValue('trigger').toSeconds()===-1800).getFirstPropertyValue('description'),'Original reminder');
  assert.equal(alarms.find(value=>value.getFirstPropertyValue('trigger').toSeconds()===0).getFirstPropertyValue('description'),'Changed');
});

test('invalid details, incomplete dates, stale captured ETags and complex resources never write',async()=>{
  const {client,state,record}=fixture();
  for(const input of [{},{allDay:true},{start:'2026-11-20'},{end:'2026-11-21'},{reminders:[15,15]},{location:null},{title:'x',etag:'"old"'}])await assert.rejects(client.updateEvent(input,record));
  for(const raw of [document('', 'RRULE:FREQ=DAILY\r\n'),document('', 'ORGANIZER:mailto:alex@example.test\r\n'),document().replace('END:VCALENDAR','BEGIN:VTODO\r\nUID:task\r\nEND:VTODO\r\nEND:VCALENDAR')])await assert.rejects(client.updateEvent({title:'New'},{...record,remote:{...record.remote,raw}}));
  await assert.rejects(client.updateEvent({title:'New'},{...record,etag:'W/"original"'}));assert.equal(state.calls.length,0);
});

test('failed or foreign readback reports an acknowledged save without replaying its mutation',async()=>{
  for(const variant of ['failure','foreign']){
    const {client,state,record}=fixture();
    if(variant==='failure')state.readStatus=503;else state.readRaw=document().replace('UID:event-1','UID:other');
    await assert.rejects(client.updateEvent({title:'New'},record),{code:'UNAVAILABLE',message:'Event was saved but could not be verified. Refresh before retrying.'});
    assert.deepEqual(state.calls.map(value=>value.method||'GET'),['PROPFIND','PUT','GET']);assert.equal(record.title,'Original');
  }
});

test('a repeating free event uses native fields and returns the first occurrence of the exact series',async()=>{
  const {client,state}=fixture();
  const requestId='314e5079-726e-4a76-9f45-9989db60d79f';
  const saved=await client.createEvent({title:'Office hours',requestId,busy:false,repeat:'weekly',start:'2026-11-20T10:00:00Z',end:'2026-11-20T11:00:00Z'},collection);
  assert.equal(event(saved.raw).getFirstPropertyValue('transp'),'TRANSPARENT');
  assert.equal(event(saved.raw).getFirstPropertyValue('rrule').toString(),'FREQ=WEEKLY');
  const record=await client.createdRecord('calendar',saved,collection);
  assert.equal(record.busy,false);
  assert.equal(record.eventSeries.repeat,'weekly');
  assert.equal(record.start,'2026-11-20T10:00:00.000Z');
  assert.equal(record.eventAccess.editDetails,true);
  assert.equal(record.eventAccess.delete,true);
  assert.deepEqual(state.calls.map(value=>value.method),['PROPFIND','PUT']);
  assert.equal((await client.readCreatedEvent({...saved,requestId,repeat:'weekly'},collection)).id,record.id);
  await assert.rejects(client.readCreatedEvent({...saved,requestId,repeat:'daily'},collection),{code:'CONFLICT'});
});

test('a simple series edit preserves all occurrence identities and native dates',async()=>{
  const raw=document(alarm(15),'RRULE:FREQ=WEEKLY\r\n');
  const {client,state,record:first}=fixture(raw);
  const records=client.calendarRecords(raw,href,first.etag,collection,new Date('2026-11-20'),new Date('2026-12-01'));
  const second=records[1];
  assert.equal(second.eventSeries.start,first.start);
  const saved=await client.updateEvent({id:second.id,etag:second.etag,busy:false,location:'Room B'},second,collection);
  const changed=await client.savedRecord(second,collection,saved);
  const sibling=adoptCalendarSeriesEdit(first,second,changed);
  assert.equal(changed.id,second.id);
  assert.equal(changed.start,second.start);
  assert.equal(sibling.id,first.id);
  assert.equal(sibling.start,first.start);
  assert.equal(sibling.location,'Room B');
  assert.equal(sibling.busy,false);
  assert.deepEqual(sibling.reminders,[15]);
  const newer={...first,etag:'"newer"'};
  assert.equal(adoptCalendarSeriesEdit(newer,second,changed),newer);
  assert.deepEqual(event(saved.raw).getFirstProperty('dtstart').toJSON(),event(raw).getFirstProperty('dtstart').toJSON());
  assert.deepEqual(state.calls.map(value=>value.method||'GET'),['PROPFIND','PUT','GET']);
});

test('unsupported recurrence and invitations stay outside the series edit path',async()=>{
  for(const extra of ['RRULE:FREQ=HOURLY\r\n','RRULE:FREQ=DAILY\r\nRDATE:20261121T100000\r\n','RRULE:FREQ=DAILY\r\nORGANIZER:mailto:owner@example.test\r\n']){
    const {client,state,record}=fixture(document('',extra));
    assert.equal(record.eventSeries,undefined);
    await assert.rejects(client.updateEvent({id:record.id,etag:record.etag,busy:false},record,collection),{code:'VALIDATION'});
    assert.equal(state.calls.length,0);
  }
  const {client,state,record}=fixture(document('','RRULE:FREQ=DAILY\r\n'));
  for(const input of [{repeat:'none'},{start:record.start,end:record.end},{attendees:[]},{busy:false,etag:'"stale"'}])await assert.rejects(client.updateEvent({id:record.id,etag:record.etag,...input},record,collection));
  assert.equal(state.calls.length,0);
});

test('move an original slot across DST, edit it again, and update the master without touching its exception',async()=>{
  const raw=document(alarm(15),'RRULE:FREQ=WEEKLY;BYDAY=FR;INTERVAL=1\r\nEXDATE;TZID=Europe/Budapest:20261127T100000\r\n');
  const {client,state,record}=fixture(raw);
  const read=(body,etag,from,to)=>client.calendarRecords(body,href,etag,collection,new Date(from),new Date(to));
  const [sibling]=read(raw,record.etag,'2026-12-03','2026-12-06');
  const save=async(row,scope,fields)=>client.savedRecord(row,collection,await client.updateEvent({id:row.id,etag:row.etag,recurrenceScope:scope,...fields},row,collection));
  const exception=await save(record,'occurrence',{title:'Moved session',start:'2027-04-04T10:00:00Z',end:'2027-04-04T11:30:00Z',allDay:false});
  assert.ok(validRecord(record) && validRecord(exception),'recurring projections survive host source/cache validation');
  assert.equal(exception.id,record.id);assert.equal(exception.start,'2027-04-04T10:00:00.000Z');assert.equal(exception.end,'2027-04-04T11:30:00.000Z');
  assert.equal(exception.eventSeries.masterDetails.title,'Original');assert.equal(exception.eventSeries.occurrenceId,record.eventSeries.occurrenceId);
  assert.equal(read(state.raw,exception.etag,'2026-11-20','2026-11-21').length,0);
  assert.equal(read(state.raw,exception.etag,'2026-11-27','2026-11-28').length,0);
  const override=body=>new ICAL.Component(ICAL.parse(body)).getAllSubcomponents('vevent').find(e=>e.hasProperty('recurrence-id'));
  const moved=override(state.raw);assert.equal(moved.getFirstProperty('dtstart').getParameter('tzid'),'Europe/Budapest');
  assert.equal(moved.getFirstProperty('dtstart').getFirstValue().toString(),'2027-04-04T12:00:00');
  assert.equal(moved.getFirstProperty('recurrence-id').toICALString(),'RECURRENCE-ID;TZID=Europe/Budapest:20261120T100000');
  assert.equal(moved.hasProperty('exdate'),false);assert.equal(moved.hasProperty('rrule'),false);
  const unchangedSibling=adoptCalendarSeriesEdit(sibling,record,exception);
  assert.equal(unchangedSibling.title,'Original');assert.equal(unchangedSibling.start,sibling.start);assert.equal(unchangedSibling.remote.raw,state.raw);
  const updated=await save(exception,'occurrence',{location:'Studio',busy:false});
  assert.equal(updated.location,'Studio');assert.equal(updated.busy,false);assert.equal(new ICAL.Component(ICAL.parse(state.raw)).getAllSubcomponents('vevent').length,2);
  const frozen=override(state.raw).toString();
  const changed=await save(updated,'series',{title:'All workshops',location:'Hall'});
  assert.equal(override(state.raw).toString(),frozen);
  assert.equal(changed.title,'Moved session');assert.equal(changed.eventSeries.masterDetails.title,'All workshops');
  assert.equal(changed.eventSeries.masterDetails.location,'Hall');assert.equal(changed.location,'Studio');
  const siblingAfterMaster=adoptCalendarSeriesEdit(unchangedSibling,updated,changed);
  assert.equal(siblingAfterMaster.title,'All workshops');assert.equal(siblingAfterMaster.location,'Hall');assert.equal(siblingAfterMaster.start,sibling.start);
  assert.equal(event(state.raw).getFirstPropertyValue('exdate').toString(),'2026-11-27T10:00:00');
  assert.equal(state.calls.filter(call=>call.method==='PUT').length,3);
});

test('all-day occurrence retains original DATE key and exclusive ends, enforces validators and verifies readback',async()=>{
  const raw=document('','RRULE:FREQ=WEEKLY\r\n').replace('DTSTART;TZID=Europe/Budapest:20261120T100000\r\nDURATION:PT1H','DTSTART;VALUE=DATE:20261120\r\nDTEND;VALUE=DATE:20261121');
  const {client,state,record}=fixture(raw);
  for(const input of [{etag:'"old"'},{recurrenceScope:'future'},{start:'2026-11-19',end:'2026-11-19',allDay:true}]){
    await assert.rejects(client.updateEvent({id:record.id,title:'Test',etag:record.etag,recurrenceScope:'occurrence',...input},record,collection));
  }
  assert.equal(state.calls.length,0);
  const result=await client.savedRecord(record,collection,await client.updateEvent({id:record.id,etag:record.etag,recurrenceScope:'occurrence',start:'2026-11-21',end:'2026-11-24',allDay:true},record,collection));
  assert.equal(result.start,'2026-11-21');assert.equal(result.end,'2026-11-24');assert.equal(result.eventSeries.occurrenceId,'2026-11-20');
  assert.match(state.raw,/RECURRENCE-ID;VALUE=DATE:20261120/);
  state.readRaw=raw;
  await assert.rejects(client.updateEvent({id:result.id,etag:result.etag,title:'Missing on readback',recurrenceScope:'occurrence'},result,collection),{code:'UNAVAILABLE'});
  assert.equal(state.calls.filter(call=>call.method==='PUT').length,2);
});

test('a recurrence write under Files with hidden response headers verifies a DAV revision and exact conditional readback',async()=>{
  const {client,state,record}=fixture(document('','RRULE:FREQ=WEEKLY\r\n'));
  state.hideEtags=true;
  const saved=await client.updateEvent({id:record.id,etag:record.etag,title:'Check in',recurrenceScope:'occurrence'},record,collection);
  const item=await client.savedRecord(record,collection,saved);
  assert.equal(item.id,record.id);assert.equal(item.title,'Check in');assert.equal(item.etag,'"updated"');
  assert.equal(state.calls.filter(call=>call.method==='PUT').length,1);assert.equal(state.calls.at(-1).headers['If-Match'],'"updated"');
});
