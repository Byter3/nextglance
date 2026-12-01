import test from 'node:test'
import assert from 'node:assert/strict'
import ICAL from 'ical.js'
import {NextcloudClient} from '@nextspace/nextcloud-node/nextcloud.mjs'
import {nativePermissionResponse} from './native-permission-fixtures.mjs'
const serverUrl='https://cloud.example.test',requestId='12345678-abcd-8123-8123-123456789abc'
const collection={id:'task-list',source:'tasks',remote:{href:`${serverUrl}/remote.php/dav/calendars/demo/tasks/`}}
function fixture(){let body='',writes=0,gets=0,readStatus;const methods=[];const client=new NextcloudClient({serverUrl,username:'demo',appPassword:'fixture-password'},{fetch:async(url,options)=>{
  const permission=nativePermissionResponse(url,options);if(permission)return permission
  assert.ok(url.endsWith(`${requestId}.ics`))
  if(options.method==='PUT'){methods.push('PUT');writes++;assert.equal(options.headers['If-None-Match'],'*');if(body)return new Response('',{status:412});body=options.body;return new Response('',{status:201,headers:{ETag:'"one"'}})}
  methods.push('GET');gets++;return new Response(body,{status:readStatus??(body?200:404),headers:{ETag:'"two"'}})
}});return {client,methods,get body(){return body},set body(value){body=value},set readStatus(value){readStatus=value},get writes(){return writes},get gets(){return gets}}}
test('conditional native task retry preserves edited content, completion and tags with same UID',async()=>{
  const f=fixture(),input={title:'Prepare cut',completed:true,tags:['Draft'],requestId}
  const created=await f.client.createTask(input,collection);assert.equal(created.uid,requestId)
  const calendar=new ICAL.Component(ICAL.parse(f.body)),task=calendar.getFirstSubcomponent('vtodo');assert.equal(task.getFirstPropertyValue('status'),'COMPLETED');assert.equal(task.getFirstPropertyValue('percent-complete'),100);assert.ok(task.getFirstPropertyValue('completed'))
  task.updatePropertyWithValue('summary','Changed in Tasks');task.updatePropertyWithValue('status','IN-PROCESS');task.updatePropertyWithValue('percent-complete',30);task.removeAllProperties('completed');task.getFirstProperty('categories').setValues(['Review']);f.body=calendar.toString()
  const retried=await f.client.createTask(input,collection);assert.equal(retried.reused,true);assert.equal(retried.record.title,'Changed in Tasks');assert.equal(retried.record.completed,false);assert.deepEqual(retried.record.tags,['Review']);assert.equal(f.writes,2);assert.equal(f.gets,1)
})
test('same resource with wrong marker or mixed native contents is never reused or overwritten',async()=>{
  const f=fixture();await f.client.createTask({title:'Review',requestId},collection)
  const calendar=new ICAL.Component(ICAL.parse(f.body));calendar.getFirstSubcomponent('vtodo').removeAllProperties('x-nextspace-request');f.body=calendar.toString();const before=f.body
  await assert.rejects(f.client.createTask({title:'Review',requestId},collection),{code:'CONFLICT'});assert.equal(f.body,before)
})
test('uncertain task creation reads the exact saved receipt before allowing another write',async()=>{
  const f=fixture(), input={title:'Review',requestId}, options={verifyBeforeWrite:true}
  const written=await f.client.createTask(input,collection,options)
  assert.equal(written.uid,requestId)
  assert.deepEqual(f.methods,['GET','PUT'],'a verified 404 permits one conditional create')
  f.methods.length=0
  const resumed=await f.client.createTask(input,collection,options)
  assert.equal(resumed.reused,true)
  assert.equal(resumed.record.title,'Review')
  assert.deepEqual(f.methods,['GET'],'the confirmed receipt avoids a second PUT')
  f.body=f.body.replace('X-NEXTSPACE-REQUEST:','X-UNRELATED:')
  await assert.rejects(f.client.createTask(input,collection,options),{code:'CONFLICT'})
  assert.deepEqual(f.methods,['GET','GET'])
})
test('uncertain task creation keeps the draft if the receipt read fails',async()=>{
  const f=fixture()
  f.readStatus=403
  await assert.rejects(f.client.createTask({title:'Review',requestId},collection,{verifyBeforeWrite:true}),{code:'PERMISSION'})
  assert.deepEqual(f.methods,['GET'])
})
test('confirming a completed checklist receipt cannot recreate a missing or changed task',async()=>{
  const f=fixture(),input={title:'Prepare review',requestId}
  await assert.rejects(f.client.readCreatedTask(input,collection))
  assert.deepEqual(f.methods,['GET'])
  await f.client.createTask(input,collection)
  assert.equal((await f.client.readCreatedTask(input,collection)).record.title,input.title)
  f.body=f.body.replace('X-NEXTSPACE-REQUEST:','X-UNRELATED:')
  await assert.rejects(f.client.readCreatedTask(input,collection),{code:'CONFLICT'})
  assert.deepEqual(f.methods,['GET','PUT','GET','GET'])
})
test('bad task options/title/date fail before network writes',async()=>{
  const f=fixture()
  for(const input of [{requestId:'wrong'},{completed:1},{title:'x'.repeat(501)},{due:'2026-02-30'}])await assert.rejects(f.client.createTask({title:'Review',...input},collection),{code:'VALIDATION'})
  assert.equal(f.writes,0);assert.equal(f.gets,0)
})
