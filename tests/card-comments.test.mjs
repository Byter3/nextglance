import test from 'node:test'
import assert from 'node:assert/strict'
import {NextcloudClient} from '@nextspace/nextcloud-node/nextcloud.mjs'
import {createCardCommentsReader} from '@nextspace/core/card-comments.mjs'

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
