import test from 'node:test'
import assert from 'node:assert/strict'
import {NextcloudClient} from '@nextspace/nextcloud-node/nextcloud.mjs'
import {HIGH_PRIORITY} from '@nextspace/core/native-importance.mjs'

const server = 'https://studio.example.invalid'
const originalEtag = '"revision-1"'
const json = value => new Response(JSON.stringify(value), {headers:{'Content-Type':'application/json'}})
function clientWith(fetch) {
  return new NextcloudClient({serverUrl:server,username:'studio',appPassword:'fixture'}, {
    now:() => new Date('2026-04-03T10:00:00Z'), fetch,
  })
}

for (const [name, categories, initial, mark, expected] of [
  ['native high priority alone', 'Design', 3, true, 3],
  ['category alone', 'Design,High Priority', 0, true, 1],
  ['both native fields', 'Design,High Priority', 4, false, 0],
  ['medium or low native priority', 'Design,High Priority', 7, false, 7],
]) {
  test('task High Priority round trip preserves unrelated fields: '+name, async () => {
    const raw = ['BEGIN:VCALENDAR','VERSION:2.0','BEGIN:VTODO','UID:task','SUMMARY:Studio check',
      'CATEGORIES;LANGUAGE=en:'+categories,'PRIORITY:'+initial,'X-STUDIO:keep','END:VTODO','END:VCALENDAR',''].join('\r\n')
    const collection = {id:'work',source:'tasks'}
    const href = server+'/remote.php/dav/calendars/studio/work/task.ics'
    const calls = []
    const client = clientWith(async (url, options) => {
      calls.push(options.method)
      assert.equal(url,href)
      assert.equal(options.headers['If-Match'],originalEtag)
      assert.match(options.body,/X-STUDIO:keep/)
      assert.match(options.body,/CATEGORIES;LANGUAGE=en:Design/)
      return new Response(null,{status:204,headers:{ETag:'"revision-2"'}})
    })
    const task = client.calendarRecords(raw,href,originalEtag,collection,new Date(0),new Date('2100-01-01'))[0]
    const saved = await client.updateRecordAppearance({highPriority:mark,etag:originalEtag},task,collection)
    const verified = await client.savedRecord(task,collection,saved)
    assert.equal(verified.priority,expected)
    assert.deepEqual(verified.tags,mark ? ['Design',HIGH_PRIORITY] : ['Design'])
    assert.deepEqual(calls,['PUT'])
  })
}

test('task High Priority refuses a stale revision and an unconfirmed priority readback', async () => {
  const raw = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VTODO\r\nUID:t\r\nEND:VTODO\r\nEND:VCALENDAR\r\n'
  const collection = {id:'c',source:'tasks'}, href = server+'/task.ics'
  for (const conflict of [true,false]) {
    const calls = []
    const client = clientWith(async (url,{method = 'GET'}) => {
      calls.push(method)
      if (conflict) return new Response(null,{status:412})
      if (method === 'PUT') return new Response(null,{status:204})
      return new Response(raw.replace('END:VTODO','CATEGORIES:High Priority\r\nEND:VTODO'),{headers:{ETag:'"revision-2"'}})
    })
    const record = client.calendarRecords(raw,href,originalEtag,collection,new Date(0),new Date('2100-01-01'))[0]
    await assert.rejects(client.updateRecordAppearance({highPriority:true},record,collection),{code:conflict?'CONFLICT':'UNAVAILABLE'})
    assert.deepEqual(calls,['PUT','GET'])
  }
})

test('a task importance write with a lost response adopts a verified server result without a second write',async()=>{
  const raw='BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VTODO\r\nUID:work\r\nSUMMARY:Prepare\r\nEND:VTODO\r\nEND:VCALENDAR\r\n'
  const collection={id:'work',source:'tasks'},href=server+'/task.ics',methods=[]
  let latest
  const client=clientWith(async(url,{method='GET',body})=>{
    methods.push(method)
    if(method==='PUT'){latest=body;throw new Error('Lost confirmation')}
    return new Response(latest,{headers:{ETag:'"confirmed"'}})
  })
  const task=client.calendarRecords(raw,href,originalEtag,collection,new Date(0),new Date('2100-01-01'))[0]
  const saved=await client.savedRecord(task,collection,await client.updateRecordAppearance({highPriority:true},task,collection))
  assert.equal(saved.priority,1)
  assert.deepEqual(saved.tags,['High Priority'])
  assert.deepEqual(methods,['PUT','GET'])
})

function deckFixture() {
  const boards = new Map(), cards = new Map(), requests = [], options = {}
  const client = clientWith(async (url, request) => {
    if (url.endsWith('/boards/2/stacks/3')) return json({id:3,boardId:2,deletedAt:0})
    if (url.endsWith('/boards/2/stacks/3/cards') && request.method==='POST') {
      requests.push({method:'POST',action:'createCard'})
      const card = {...JSON.parse(request.body),id:99,stackId:3,lastModified:1,labels:[],relatedBoard:boards.get('2')}
      cards.set('99',card)
      return json(card)
    }
    const route = new URL(url).pathname.match(/\/boards\/(\d+)(?:\/stacks\/3\/cards\/(\d+))?(?:\/(labels|assignLabel|removeLabel))?$/)
    assert.ok(route, url)
    const [,boardId,cardId,action] = route
    const board = boards.get(boardId), card = cards.get(cardId)
    const method = request.method || 'GET'
    requests.push({method,boardId,cardId,action})
    if (method === 'GET') return json(card || board)
    const payload = JSON.parse(request.body)
    if (action === 'labels' && method === 'POST') {
      const label = {id:100+Number(boardId),boardId,title:payload.title,color:payload.color}
      board.labels.push(label)
      if (options.loseCreateResponse) throw new Error('Lost label response')
      return json(label)
    }
    if (action === 'assignLabel' && method === 'PUT') {
      if (options.labelDenied) return new Response('',{status:403})
      const label = board.labels.find(row => row.id === payload.labelId)
      assert.ok(label)
      card.labels.push(label)
      if (options.loseAssignmentResponse) throw new Error('Lost assignment response')
    } else if (action === 'removeLabel' && method === 'PUT') {
      card.labels = card.labels.filter(row => row.id !== payload.labelId)
    } else assert.fail('Unexpected Deck action')
    return json(card)
  })
  function addBoard(id,labels = []) {
    boards.set(String(id),{id,permissions:{PERMISSION_EDIT:true},labels})
    return {id:client.id('deck',id),source:'deck',remote:{nativeId:id},stacks:[{id:'3',title:'Review'}]}
  }
  function addCard(id,collection,labels = []) {
    const boardId = collection.remote.nativeId
    const card = {id,stackId:3,title:'Review '+id,type:'plain',description:'Original text',lastModified:1,labels,
      relatedBoard:{id:boardId,permissions:{PERMISSION_EDIT:true}}}
    cards.set(String(id),card)
    return {id:client.id('deck',id),kind:'card',source:'deck',collectionId:collection.id,
      remote:{boardId,stackId:3,nativeId:id,snapshot:structuredClone(card)}}
  }
  return {client,addBoard,addCard,boards,cards,requests,options}
}

for(const denied of [false,true])test('new Deck card keeps its native identity when High Priority assignment is '+(denied?'denied':'confirmed'),async()=>{
  const {client,addBoard,requests,cards,options} = deckFixture()
  const board = addBoard(2)
  options.labelDenied=denied
  const created = await client.createCard({title:'Prepare preview',stackId:'3',highPriority:true},board)
  assert.equal(created.record.remote.nativeId,99)
  assert.equal(requests.filter(row=>row.action==='createCard').length,1)
  assert.equal(requests.filter(row=>row.action==='assignLabel').length,1)
  if(denied){
    assert.match(created.warning,/Card created.+High priority/)
    assert.deepEqual(cards.get('99').labels,[])
  }else{
    assert.equal(created.warning,undefined)
    assert.deepEqual(cards.get('99').labels.map(row=>row.title),[HIGH_PRIORITY])
    assert.deepEqual(created.record.remote.snapshot.labels.map(row=>row.title),[HIGH_PRIORITY])
  }
})

test('Deck High Priority reuses only the exact board label and clears only this card’s assignment',async () => {
  const {client,addBoard,addCard,boards,cards,requests,options} = deckFixture()
  const target = {id:4,title:HIGH_PRIORITY,color:'2383cc'}, other = {id:5,title:'Design'}, similar = {id:6,title:'high priority'}
  const boardA = addBoard(2,[target,other]), boardB = addBoard(8,[similar])
  const first = addCard(9,boardA,[other]), sibling = addCard(10,boardA,[target])
  const newlyMarked = addCard(11,boardB,[similar]), alsoMarked = addCard(12,boardB)
  const result = await client.updateRecordAppearance({highPriority:true},first,boardA)
  const saved = await client.savedRecord(first,boardA,result)
  assert.deepEqual(saved.tags,['Design',HIGH_PRIORITY])
  await client.updateRecordAppearance({highPriority:false},saved,boardA)
  assert.deepEqual(cards.get('9').labels,[other])
  assert.deepEqual(cards.get(String(sibling.remote.nativeId)).labels,[target])
  assert.deepEqual(boards.get('2').labels,[target,other])
  assert.equal(boards.get('2').labels[0].color,'2383cc')
  options.loseCreateResponse = true
  await Promise.all([newlyMarked,alsoMarked].map(card => client.updateRecordAppearance({highPriority:true},card,boardB)))
  assert.deepEqual(cards.get('11').labels.map(row=>row.id),[6,108])
  assert.deepEqual(cards.get('12').labels.map(row=>row.id),[108])
  assert.equal(boards.get('8').labels.find(row=>row.id===108).color,'d74a4a')
  assert.deepEqual(requests.filter(row=>row.method==='POST').map(row=>row.boardId),['8'])
})

test('Deck High Priority verifies a lost assignment before replay and respects revoked card access',async () => {
  const {client,addBoard,addCard,cards,requests,options} = deckFixture()
  const board = addBoard(2,[{id:4,title:HIGH_PRIORITY}]), card = addCard(9,board)
  options.loseAssignmentResponse = true
  await assert.rejects(client.updateRecordAppearance({highPriority:true},card,board),{code:'NETWORK'})
  await client.updateRecordAppearance({highPriority:true},card,board)
  assert.equal(requests.filter(row=>row.action==='assignLabel').length,1)
  cards.get('9').permissions={PERMISSION_EDIT:false}
  await assert.rejects(client.updateRecordAppearance({highPriority:false},card,board),{code:'PERMISSION'})
  assert.equal(requests.filter(row=>row.action==='removeLabel').length,0)
})
