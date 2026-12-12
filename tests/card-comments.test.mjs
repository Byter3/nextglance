import test from 'node:test'
import assert from 'node:assert/strict'
import {NextcloudClient} from '@nextspace/nextcloud-node/nextcloud.mjs'
import {cardCommentReadFailure, createCardCommentsReader, createCardCommentComposer, createCardCommentAvatars} from '@nextspace/core/card-comments.mjs'

const card = {id: 'workspace-card', source: 'deck', kind: 'card', readonly: true, remote: {nativeId: 7}}
const raw = (id, values = {}) => ({id, objectId: 7, message: 'Ready for review', actorId: 'writer',
  actorDisplayName: 'Writer', creationDateTime: '2026-03-02T18:45:00+01:00', ...values})
const ocs = (data, statuscode = 200) => Response.json({ocs: {meta: {statuscode}, data}})
function clientWith(fetch) {
  return new NextcloudClient({serverUrl: 'https://cloud.example.test/office', username: 'reader', appPassword: 'fixture'}, {fetch})
}

test('Deck reads a bounded page using the native card ID and preserves discussion text and same-card replies', async () => {
  const rows = Array.from({length: 20}, (_, i) => raw(60-i))
  rows[0] = raw(60, {message:'@writer\n<em>As written</em>', replyTo:raw('2', {actorDisplayName:''})})
  rows[1].replyTo = raw(3, {objectId: 99, message:'Other card'})
  const offsets = []
  const client = clientWith(async (target, options) => {
    const url = new URL(target)
    assert.equal(url.pathname, '/office/ocs/v2.php/apps/deck/api/v1.0/cards/7/comments')
    assert.equal(url.searchParams.get('limit'), '20')
    assert.equal(options.method, 'GET')
    assert.equal(options.cache, 'no-store')
    assert.equal(options.headers['OCS-APIRequest'], 'true')
    offsets.push(Number(url.searchParams.get('offset')))
    return ocs(offsets.length === 1 ? rows : [])
  })
  const first = await client.readDeckComments(card)
  assert.equal(first.nextOffset, 20)
  assert.equal(first.comments.length, 20)
  assert.deepEqual(first.comments[0], {id:'60', author:'Writer', message:rows[0].message, createdAt:rows[0].creationDateTime,
    replyTo:{id:'2', author:'writer', message:'Ready for review', createdAt:rows[0].creationDateTime}})
  assert.equal(first.comments[1].replyTo, undefined)
  assert.deepEqual(await client.readDeckComments(card, {offset:first.nextOffset}), {comments:[], nextOffset:null})
  assert.deepEqual(offsets, [0, 20])
})

test('an inaccessible, invalid or mismatched discussion never becomes an empty or partial success', async () => {
  for (const [response, code] of [
    [ocs([],403), 'PERMISSION'], [new Response('',{status:401}), 'AUTH'],
    [ocs({}), 'FORMAT'], [ocs([raw(1),raw(2,{objectId:9})]), 'FORMAT'],
    [ocs([raw(1,{creationDateTime:'unknown'})]), 'FORMAT']
  ]) {
    await assert.rejects(clientWith(async()=>response).readDeckComments(card), {code})
  }
  const client = clientWith(async()=>assert.fail('invalid input reached the server'))
  for (const offset of [-1, 0.5, '20', Number.MAX_SAFE_INTEGER]) {
    await assert.rejects(client.readDeckComments(card,{offset}), {code:'VALIDATION'})
  }
  await assert.rejects(client.readDeckComments({...card,kind:'task'}), {code:'VALIDATION'})
})

test('retrying a refused discussion read gets the same card and page without posting', async () => {
  const methods = []
  const client = clientWith(async (url, options) => {
    methods.push(options.method)
    assert.equal(new URL(url).pathname, '/office/ocs/v2.php/apps/deck/api/v1.0/cards/7/comments')
    assert.equal(new URL(url).searchParams.get('offset'), '0')
    if (methods.length === 1) {
      throw new TypeError('fetch failed', {cause:Object.assign(new Error('private transport detail'), {code:'ECONNREFUSED'})})
    }
    return ocs([raw(7, {actorType:'users'})])
  })
  let state
  const reader = createCardCommentsReader(offset => client.readDeckComments(card, {offset}), next => {state = next})
  await reader.open()
  assert.equal(state.phase, 'error')
  assert.equal(state.error, 'Nextcloud refused the connection. Check that the server is accepting connections, then retry.')
  await reader.refresh()
  assert.equal(state.phase, 'ready')
  assert.deepEqual(state.comments.map(row => row.id), ['7'])
  assert.equal(state.error, '')
  assert.deepEqual(methods, ['GET','GET'])
})

test('discussion error messages exclude server responses, account information and IPC detail', () => {
  const privateMessage = 'Error at https://private.example.test/path with sensitive header data'
  for (const code of ['NETWORK','AUTH','PERMISSION','FORMAT','NEXTCLOUD','unrecognized','__proto__']) {
    const failure = cardCommentReadFailure(Object.assign(new Error(privateMessage), {code}))
    assert.ok(!JSON.stringify(failure).includes(privateMessage))
    assert.notEqual(failure.message, '')
  }
  assert.notEqual(cardCommentReadFailure({code:'AUTH'}).message, cardCommentReadFailure({code:'PERMISSION'}).message)
})

test('late results after disposal, lost access or refresh cannot replace the current discussion', async () => {
  const requests = []
  let state
  const reader = createCardCommentsReader(offset => new Promise((resolve,reject) => requests.push({offset,resolve,reject})), next => {state = next})
  const obsolete = reader.open()
  reader.clear()
  const current = reader.open()
  requests[0].resolve({comments:[{id:'wrong'}], nextOffset:null})
  await obsolete
  assert.equal(state.phase, 'loading')
  assert.deepEqual(state.comments, [])
  requests[1].resolve({comments:[{id:'first'}], nextOffset:20})
  await current
  const oldPage = reader.older()
  assert.equal(reader.older(), undefined)
  const refreshed = reader.refresh()
  requests[2].reject(new Error('obsolete'))
  await oldPage
  assert.equal(state.phase, 'loading')
  requests[3].resolve({comments:[{id:'updated'}], nextOffset:20})
  await refreshed
  const denied = reader.older()
  requests[4].reject(new Error('IPC error without status'))
  await denied
  assert.equal(state.phase, 'error')
  assert.deepEqual(state.comments, [])
  assert.deepEqual(requests.map(request=>request.offset), [0,0,20,0,20])
})

test('a readable card accepts a native comment with line breaks once, and confirms the card and actor', async () => {
  const message = '😀'.repeat(997) + '\nOK'
  let posts = 0
  const client = clientWith(async (url, options) => {
    assert.equal(new URL(url).pathname, '/office/ocs/v2.php/apps/deck/api/v1.0/cards/7/comments')
    assert.equal(options.method, 'POST')
    assert.deepEqual(JSON.parse(options.body), {message})
    posts++
    return ocs(raw(12, {message, actorType:'users'}))
  })
  const result = await client.createDeckComment(card,{message})
  assert.equal(result.message,message)
  assert.equal(result.actorId,'writer')
  for (const invalid of ['', ' \t', message+'!', 'before\0after']) {
    await assert.rejects(client.createDeckComment(card,{message:invalid}), {code:'VALIDATION'})
  }
  assert.equal(posts,1)
  await assert.rejects(clientWith(async()=>ocs(raw(12,{objectId:8}))).createDeckComment(card,{message:'Test'}), {code:'FORMAT'})
  let attempts = 0
  await assert.rejects(clientWith(async()=>{attempts++;throw new Error('Lost acknowledgement')}).createDeckComment(card,{message:'Test'}))
  assert.equal(attempts,1)
})

test('avatar lookup uses the signed-in installation and only accepts a raster thumbnail', async () => {
  let attempts = 0
  const png = Uint8Array.of(137,80,78,71,13,10,26,10)
  const client = clientWith(async (url,options) => {
    attempts++
    assert.equal(new URL(url).pathname,'/office/index.php/avatar/user%40example.test/64')
    assert.equal(options.method,'GET')
    return new Response(png,{headers:{'Content-Type':'image/png'}})
  })
  const image = await client.readDeckCommentAvatar(card,{actorId:'user@example.test'})
  assert.equal(image.dataUrl,'data:image/png;base64,iVBORw0KGgo=')
  for (const actorId of ['','..','invalid/segment','a%2fb']) {
    await assert.rejects(client.readDeckCommentAvatar(card,{actorId}),{code:'VALIDATION'})
  }
  assert.equal(attempts,1)
  await assert.rejects(clientWith(async()=>new Response('no image',{headers:{'Content-Type':'image/png'}}))
    .readDeckCommentAvatar(card,{actorId:'writer'}),{code:'FORMAT'})
  const page=await clientWith(async()=>ocs([raw(1,{actorType:'guests'}),raw(2,{actorType:'users',actorId:'..'})])).readDeckComments(card)
  assert.ok(page.comments.every(row=>!row.actorId))
})

test('a lost post response retains the draft and allows an explicit retry only after checking the discussion', async () => {
  const pending=[]
  let form
  const composer=createCardCommentComposer(message=>new Promise((resolve,reject)=>pending.push({message,resolve,reject})),value=>{form=value})
  composer.edit('First draft')
  const sending=composer.submit()
  await composer.submit()
  assert.equal(pending.length,1)
  pending[0].reject(new Error('Lost acknowledgement'))
  await sending
  assert.equal(form.draft,'First draft')
  assert.equal(form.checkDelivery,true)
  await composer.submit()
  assert.equal(pending.length,1)
  composer.checked()
  const second=composer.submit()
  composer.clear()
  composer.edit('Next card')
  pending[1].resolve({id:'obsolete'})
  assert.equal(await second,undefined)
  assert.equal(form.draft,'Next card')
})

test('confirmed comments preserve paging and cannot be replaced by an older in-flight response', async () => {
  const requests=[]
  let state
  const reader=createCardCommentsReader(offset=>new Promise(resolve=>requests.push({offset,resolve})),value=>{state=value})
  const first=reader.open()
  requests[0].resolve({comments:[{id:'4'}],nextOffset:20})
  await first
  const older=reader.older()
  reader.confirmed({id:'5'})
  reader.confirmed({id:'5'})
  requests[1].resolve({comments:[{id:'1'}],nextOffset:null})
  await older
  assert.deepEqual(state.comments.map(row=>row.id),['5','4'])
  assert.equal(state.nextOffset,21)
})

test('thumbnail loading deduplicates authors, limits concurrent reads and drops stale images', async () => {
  const requests=[],images=[]
  const flush=()=>new Promise(resolve=>setImmediate(resolve))
  const avatars=createCardCommentAvatars(id=>new Promise(resolve=>requests.push({id,resolve})),id=>images.push(id))
  const rows=['a','b','c','d','e'].map(actorId=>({actorId,replyTo:{actorId:'a'}}))
  avatars.show(rows,false)
  await flush()
  assert.equal(requests.length,0)
  avatars.show(rows,true)
  await flush()
  assert.deepEqual(requests.map(row=>row.id),['a','b','c'])
  requests[0].resolve({dataUrl:'first'})
  await flush()
  assert.equal(requests.length,4)
  avatars.clear()
  for (const request of requests.slice(1)) request.resolve({dataUrl:'stale'})
  await flush()
  assert.deepEqual(images,['a'])
  assert.equal(requests.length,4)
})
