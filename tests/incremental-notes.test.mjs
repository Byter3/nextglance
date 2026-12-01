import test from 'node:test'
import assert from 'node:assert/strict'
import {NextcloudClient} from '@nextspace/nextcloud-node/nextcloud.mjs'

const firstStamp = 'Mon, 30 Nov 2026 10:00:00 GMT'
const laterStamp = 'Mon, 30 Nov 2026 10:01:00 GMT'
const seconds = stamp => String(Date.parse(stamp) / 1000)
const note = (id, content = `Text ${id}`) => ({id, content, title:`Note ${id}`, etag:`rev-${id}`, category:'Notes', favorite:id === 1})
const response = (rows, headers = {}) => Response.json(rows, {headers})

function fixture(replies) {
  const calls = []
  const client = new NextcloudClient({serverUrl:'https://cloud.example.test', username:'tester', appPassword:'fixture'}, {
    incrementalNotes:true,
    fetch:async (url, options) => {
      calls.push({url:new URL(url), headers:new Headers(options.headers), method:options.method || 'GET'})
      assert.ok(replies.length, 'unexpected Notes request')
      return replies.shift()()
    },
  })
  return {client, calls}
}

test('Notes commits deletions and the first page timestamp only after complete pagination', async () => {
  const {client, calls} = fixture([
    () => response([note(1)], {'Last-Modified':firstStamp, 'X-Notes-Chunk-Cursor':'initial'}),
    () => response([note(2), note(3)], {'Last-Modified':laterStamp, ETag:'"last-page"'}),
    () => response([note(2, 'Edited')], {'Last-Modified':laterStamp, 'X-Notes-Chunk-Cursor':'stalled'}),
    () => new Response(null, {status:503}),
    () => response([note(2, 'Edited')], {'Last-Modified':laterStamp, 'X-Notes-Chunk-Cursor':'final'}),
    () => response([{id:1}], {'X-Notes-API-Versions':'1.1'}),
  ])
  assert.equal((await client.readNotes()).records.length, 3)
  await assert.rejects(client.readNotes(), {code:'NEXTCLOUD'})
  const merged = await client.readNotes()
  assert.deepEqual(merged.records.map(row => [row.fileId, row.body, row.readonly, row.tags]), [
    ['2', 'Edited', true, []], ['1', 'Text 1', true, ['Favorite']],
  ])
  assert.equal(merged.collections.length, 1)
  for (const call of calls.slice(2)) {
    assert.equal(call.url.searchParams.get('pruneBefore'), seconds(firstStamp))
    assert.equal(call.headers.has('If-None-Match'), false)
  }
})

test('an exact unpaged Notes 304 retains contents, refreshes file tags and respects older API permissions', async () => {
  const {client, calls} = fixture([
    () => response([note(1)], {ETag:'"complete"', 'X-Notes-API-Versions':'1.3'}),
    () => new Response(null, {status:304, headers:{'X-Notes-API-Versions':'1.1'}}),
    () => new Response(null, {status:403}),
    () => response([note(2)]),
  ])
  let tag='Original'
  client.primeFileMetadata([{source:'notes', remote:{nativeId:1}, fileTags:[{title:tag}]}])
  client.fileTags = async () => [{title:tag}]
  const first = await client.readNotes()
  assert.equal(first.records[0].readonly, false)
  tag='Revised'
  const next = await client.readNotes()
  assert.equal(calls[0].url.href, calls[1].url.href)
  assert.equal(calls[1].headers.get('If-None-Match'), '"complete"')
  assert.deepEqual(next.records[0].tags, ['Favorite','Revised'])
  assert.equal(next.records[0].readonly, true)
  assert.equal(next.records[0].body, 'Text 1')
  await assert.rejects(client.readNotes(), {code:'PERMISSION'})
  await client.readNotes()
  assert.equal(calls[3].headers.has('If-None-Match'), false)
})

test('unknown pruned Notes IDs recover once with a full list and writes clear the baseline', async () => {
  const {client, calls} = fixture([
    () => response([note(1)], {'Last-Modified':firstStamp, ETag:'"full"'}),
    () => response([{id:2}]),
    () => response([note(2)], {'Last-Modified':laterStamp}),
    () => response(note(3)),
    () => response([note(2), note(3)]),
  ])
  await client.readNotes()
  const recovered=await client.readNotes()
  assert.equal(recovered.records[0].fileId,'2')
  assert.equal(calls[1].url.searchParams.get('pruneBefore'), seconds(firstStamp))
  assert.equal(calls[1].headers.has('If-None-Match'), false)
  assert.equal(calls[2].url.searchParams.has('pruneBefore'), false)
  await client.createNote({title:'Added'})
  assert.equal((await client.readNotes()).records.length,2)
  assert.equal(calls[4].url.searchParams.has('pruneBefore'), false)
})

test('revoking Notes during a pruned read fences the late reply and the next request starts fresh', async () => {
  const pending = Promise.withResolvers(), started = Promise.withResolvers()
  const {client, calls} = fixture([
    () => response([note(1)], {'Last-Modified':firstStamp}),
    () => {started.resolve(); return pending.promise},
    () => response([note(2)]),
  ])
  await client.readNotes()
  const attempt = client.readNotes()
  await started.promise
  await client.revokeSourceResources('notes')
  pending.resolve(response([{id:1}]))
  await assert.rejects(attempt, {code:'PERMISSION'})
  const restored = await client.readNotes()
  assert.deepEqual(restored.records.map(row => row.fileId), ['2'])
  assert.equal(calls[2].url.searchParams.has('pruneBefore'), false)
})
