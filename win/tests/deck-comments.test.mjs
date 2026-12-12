import test from 'node:test'
import assert from 'node:assert/strict'
import {createDeckCommentsHandler} from '../electron/deck-comments.cjs'

function fixture() {
  const record = {id:'local-card', kind:'card', source:'deck', collectionId:'board', readonly:true, remote:{nativeId:71}}
  const statuses = [{source:'deck', state:'connected'}]
  const store = {
    recordSnapshot:(id, source) => id === record.id && source === record.source ? structuredClone(record) : undefined,
    collectionSnapshot:(id, source) => id === 'board' && source === 'deck' ? {id, source, readonly:true} : undefined,
    statusSnapshot:() => statuses,
  }
  const result = {comments:[{id:'15', message:'Discussion'}], nextOffset:null}
  const reads = []
  const session = {store, client:{readDeckComments:async (card, options) => {
    options.checkActive();reads.push({card, options:{offset:options.offset}})
    return result
  }}}
  return {read:createDeckCommentsHandler(() => session), session, record, statuses, reads, result}
}

test('Windows reads comment pages on read-only cards using their host-resolved identity', async () => {
  const {read, reads, record, result} = fixture()
  assert.deepEqual(await read({id:record.id}), result)
  assert.deepEqual(await read({id:record.id, offset:20}), result)
  assert.deepEqual(reads, [{card:record, options:{offset:0}}, {card:record, options:{offset:20}}])
})

test('Windows rejects unknown, revoked and forged comment targets before contacting Deck', async () => {
  const {read, record, reads, statuses} = fixture()
  for (const input of [{id:'other'}, {id:record.id, href:'https://example.test'}, {id:record.id, offset:-1}, {id:record.id, offset:'20'}]) {
    await assert.rejects(read(input))
  }
  statuses[0].revokedCollectionIds = ['board']
  await assert.rejects(read({id:record.id}), /unavailable/)
  delete statuses[0].revokedCollectionIds
  statuses[0].permissionDenied = true
  await assert.rejects(read({id:record.id}), /unavailable/)
  assert.equal(reads.length, 0)
})

test('Windows discards delayed comments after an account switch, card replacement or permission revocation', async () => {
  for (const change of [
    ({session}) => { session.client = {} },
    ({record}) => { record.remote.nativeId = 75 },
    ({statuses}) => { statuses[0].revokedCollectionIds = ['board'] },
  ]) {
    const f = fixture()
    const {promise, resolve} = Promise.withResolvers()
    f.session.client.readDeckComments = () => promise
    const pending = f.read({id:f.record.id, offset:20})
    change(f)
    resolve(f.result)
    await assert.rejects(pending, /unavailable|changed/)
  }
})

test('posting on a readable card sends plain text once and fences uncertain delivery or account changes',async()=>{
  const f=fixture(), post=createDeckCommentsHandler(()=>f.session,'createDeckComment')
  let sends=0
  f.session.client.createDeckComment=async(card,{message,checkActive})=>{
    checkActive();sends++
    assert.equal(card.readonly,true)
    return {id:'123',message}
  }
  const exact='🎨'.repeat(1000)
  assert.equal((await post({id:f.record.id,message:exact})).message,exact)
  for(const message of ['',exact+'!'])await assert.rejects(post({id:f.record.id,message}))
  await assert.rejects(post({id:f.record.id,message:'valid',cardId:6}))
  assert.equal(sends,1)
  f.session.client.createDeckComment=async()=>{sends++;throw Error('Connection interrupted')}
  await assert.rejects(post({id:f.record.id,message:'Draft'}),/interrupted/)
  assert.equal(sends,2)
  f.session.client.createDeckComment=async(_card,{checkActive})=>{f.statuses[0].permissionDenied=true;checkActive();sends++}
  await assert.rejects(post({id:f.record.id,message:'Draft'}),/unavailable/)
  assert.equal(sends,2)
})

test('comment avatars require a readable card, valid author and unchanged account',async()=>{
  const f=fixture(), read=createDeckCommentsHandler(()=>f.session,'readDeckCommentAvatar')
  const result={dataUrl:'data:image/png;base64,eA=='}
  let reads=0
  f.session.client.readDeckCommentAvatar=async(card,{actorId,checkActive})=>{checkActive();reads++;assert.equal(card.id,f.record.id);assert.equal(actorId,'artist');return result}
  assert.deepEqual(await read({id:f.record.id,actorId:'artist'}),result)
  for(const input of [{id:f.record.id,actorId:''},{id:'missing',actorId:'artist'},{id:f.record.id,actorId:'artist',url:'https://example.invalid'}])await assert.rejects(read(input))
  assert.equal(reads,1)
  f.session.client.readDeckCommentAvatar=async()=>{f.session.client={};return result}
  await assert.rejects(read({id:f.record.id,actorId:'artist'}),/changed/)
})
