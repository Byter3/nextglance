import test from 'node:test'
import assert from 'node:assert/strict'
import {projectNativeIdentities, reconcileIdentities} from '@nextspace/core/identity.mjs'
import {deckDependencyConfirmed} from '@nextspace/core/deck-dependencies.mjs'
import {NextcloudClient} from '@nextspace/nextcloud-node/nextcloud.mjs'
import {allRelations, createPlannerWorkspace} from '@nextspace/core/planner.mjs'

test('native Deck prerequisites keep their direction across durable identity resolution and partial refreshes', () => {
  let sequence = 0
  const id = () => `durable-${++sequence}`
  const dependent = {id:'deck:7',source:'deck',kind:'card',identity:{source:'deck',key:'server:card:7',aliases:['deck:7']},nativeDependencies:['deck:8','deck:8','unavailable:9']}
  const prerequisite = {id:'deck:8',source:'deck',kind:'card',identity:{source:'deck',key:'server:card:8',aliases:['deck:8']}}
  const first = reconcileIdentities(createPlannerWorkspace(),[dependent,prerequisite],id)
  assert.deepEqual(first.records[0].nativeDependencies,['durable-2','unavailable:9'])
  assert.deepEqual(allRelations(first.workspace,first.records).map(edge=>[edge.fromId,edge.toId]),[
    ['durable-1','durable-2'],['durable-1','unavailable:9'],
  ])
  const refreshed = reconcileIdentities(first.workspace,[{...dependent,id:'new-connector-7'}],id)
  assert.equal(refreshed.records[0].id,'durable-1')
  assert.deepEqual(refreshed.records[0].nativeDependencies,['durable-2','unavailable:9'],'A prerequisite not included in this partial refresh still resolves through its identity registry')
  assert.deepEqual(dependent.nativeDependencies,['deck:8','deck:8','unavailable:9'],'Input cache is not mutated')
})

test('legacy Deck dependency cache aliases are resolved before compatibility normalization', () => {
  let sequence = 0
  const next = reconcileIdentities(createPlannerWorkspace(),[
    {id:'old-owner',source:'deck',nativeRelatedIds:['old-child']},
    {id:'old-child',source:'deck'},
  ],()=>`id-${++sequence}`)
  assert.deepEqual(next.records[0].nativeRelatedIds,['id-2'])
  assert.deepEqual(allRelations(next.workspace,next.records).map(edge=>[edge.type,edge.fromId,edge.toId]),[['depends_on','id-1','id-2']])
})

test('an acknowledged native Deck edit remains linked after saving into an already projected cache', async () => {
  const ownerCard = {id:7,stackId:3,title:'Draft',description:'',type:'plain',order:1,lastModified:10,done:null,permissions:{PERMISSION_EDIT:true},dependentCards:[]}
  let current = ownerCard
  const writes = []
  const client = new NextcloudClient({serverUrl:'https://cloud.example.test',username:'studio',appPassword:'fixture'}, {fetch:async (url,options) => {
    if (options.method === 'POST' || options.method === 'DELETE') {
      assert.ok(url.endsWith('/boards/2/stacks/3/cards/7/dependentCards/8'))
      writes.push(options.method)
      current = {...current,dependentCards:options.method==='POST'?[8]:[]}
      // A partial mutation response requires a current, targeted card read.
      return Response.json({id:7})
    }
    assert.ok(url.endsWith('/boards/2/stacks/3/cards/7'))
    assert.equal(options.headers['Cache-Control'],'no-cache')
    return Response.json(current)
  }})
  const board = {id:'board',source:'deck',stacks:[{id:'3',title:'Review'}]}
  const record = id => ({id:client.id('deck',id),source:'deck',kind:'card',collectionId:board.id,identity:client.identity('deck',id),remote:{boardId:2,stackId:3,nativeId:id}})
  let state = projectNativeIdentities(createPlannerWorkspace(),[record(7),record(8)])
  const edge = {fromId:state.records[0].id,toId:state.records[1].id}
  for (const remove of [false,false,true,true]) {
    const [owner,prerequisite] = state.records
    const response = await client.setDeckDependency({remove},owner,prerequisite)
    const patched = await client.savedRecord(owner,board,response)
    state = projectNativeIdentities(state.workspace,[patched,prerequisite])
    assert.ok(deckDependencyConfirmed(state.records,edge,remove,id=>id))
    assert.deepEqual(state.records[0].nativeDependencies,remove?[]:[edge.toId])
    assert.deepEqual(state.workspace.identities,[],'A native-only edit adds no planner registry rows')
    assert.deepEqual(allRelations(state.workspace,state.records).map(({fromId,toId})=>[fromId,toId]),remove?[]:[[edge.fromId,edge.toId]])
  }
  assert.deepEqual(writes,['POST','DELETE'],'Retry after server acceptance must not repeat the mutation')
})

test('native relationship references keep missing and ambiguous keys unresolved and respect published IDs', () => {
  const record = n => {
    const key = '0123456789abcdef:deck:'+n
    return {id:key,source:'deck',kind:'card',identity:{source:'deck',key,aliases:[key,'shared-old-key']}}
  }
  const [from,to] = [record(1),record(2)]
  const published = 'b2edf7de-ee50-4e99-a195-9090d2a493e3'
  const workspace = {...createPlannerWorkspace(),identities:[{id:published,source:'deck',key:to.id,aliases:[]}]}
  const first = projectNativeIdentities(workspace,[from,to])
  const missing = '0123456789abcdef:deck:3'
  const second = projectNativeIdentities(first.workspace,[{...first.records[0],nativeDependencies:[to.id,missing,'shared-old-key']},first.records[1]])
  assert.deepEqual(second.records[0].nativeDependencies,[published,missing,'shared-old-key'])
  assert.deepEqual(second.workspace.identities.map(entry=>entry.id),[published])
})

test('dependency confirmation checks the returned owner and relationship after either endpoint is rebased', () => {
  const edge = {fromId:'old-owner',toId:'old-target'}
  const alias = id => ({'old-owner':'owner','old-target':'target'})[id] || id
  const owner = {id:'owner',source:'deck',kind:'card',nativeDependencies:['target']}
  assert.ok(deckDependencyConfirmed([owner],edge,false,alias))
  assert.equal(deckDependencyConfirmed([owner],edge,true,alias),false)
  assert.ok(deckDependencyConfirmed([{...owner,nativeDependencies:[]}],edge,true,alias))
  for(const records of [[],[{...owner,nativeDependencies:undefined}],[{...owner,source:'tasks'}]]) {
    assert.equal(deckDependencyConfirmed(records,edge,true,alias),false)
    assert.equal(deckDependencyConfirmed(records,edge,false,alias),false)
  }
})
