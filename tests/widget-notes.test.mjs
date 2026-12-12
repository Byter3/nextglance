import test from 'node:test'
import assert from 'node:assert/strict'
import {applyWidgetNoteMembership,hydrateWidgetNotes} from '@nextspace/nextcloud-client/widget-notes.mjs'
import {plannerFixture} from './fixtures.mjs'

const options={accountKey:'fixture-account',now:'2026-12-03T11:00:00Z',timeZone:'UTC'}
const config=(widgetId,extra={})=>({version:1,widgetId,accountKey:options.accountKey,page:'notes',scopeId:'all',kinds:['note'],sourceMode:'all',...extra})
function data(count){
  const state=plannerFixture(new Date('2026-12-03T11:00:00Z'))
  state.records=Array.from({length:count},(_,i)=>({id:'public-'+(i+1),fileId:String(i+1),etag:'v'+(i+1),title:'Note '+String(i+1).padStart(3,'0'),source:'notes',kind:'note',collectionId:'notes'}))
  const records=state.records.map(row=>({...row,remote:{nativeId:Number(row.fileId),category:''}}))
  return {state,records}
}

test('a cold collection fetches eight visible summaries once across two windows with at most three active detail reads',async()=>{
  const {state,records}=data(80),reads=[]
  let concurrency=0,peak=0
  const client={async readNote(row){
    reads.push(row.fileId);peak=Math.max(peak,++concurrency)
    await new Promise(resolve=>setImmediate(resolve));concurrency--
    return {id:row.remote.nativeId,etag:row.etag,content:row.fileId==='8'?'':'Contents of note '+row.fileId}
  }}
  const args={client,state,records,options,configs:[config(1),config(2)]}
  const cold=await hydrateWidgetNotes(args)
  assert.deepEqual(reads,['1','2','3','4','5','6','7','8'])
  assert.equal(peak,3)
  assert.equal(cold.patches.length,8)
  for(const patch of cold.patches)Object.assign(state.records.find(row=>row.id === patch.id),patch)
  assert.equal((await hydrateWidgetNotes(args)).patches.length,0)
  assert.deepEqual((await hydrateWidgetNotes({...args,visibleIds:['public-57','public-66']})).patches.map(row=>row.fileId),['57','66'])
})

test('a visible legacy excerpt is refreshed once with intact Markdown and only at the verified revision',async()=>{
  const {state,records}=data(3)
  const source='#### Outline\n\n1. Review\n2. [Reference](https://example.invalid/guide)'
  state.records[0].noteExcerpt='#### Outline 1. Review 2. Reference'
  state.records[1].noteExcerpt=''
  state.records[2].body='Complete document'
  let revision='other'
  const reads=[]
  const client={async readNote(row){reads.push(row.fileId);return {id:row.fileId,etag:revision,content:source}}}
  const args={client,state,records,options,configs:[config(1)]}
  assert.deepEqual((await hydrateWidgetNotes(args)).patches,[])
  revision='v1'
  const {patches}=await hydrateWidgetNotes(args)
  assert.equal(patches.length,1)
  assert.equal(patches[0].noteExcerpt,source)
  assert.equal(patches[0].noteExcerptFormat,'markdown')
  Object.assign(state.records[0],patches[0])
  assert.deepEqual((await hydrateWidgetNotes(args)).patches,[])
  assert.deepEqual(reads,['1','1'])
})

test('live tag filtering checks a tag once, before choosing note details, and handles remote additions/removals/deleted tags',async()=>{
  const {state,records}=data(12)
  const kept={id:'2',title:'Unrelated',assignable:true},old={id:'5',title:'Review',assignable:true},deleted={id:'6',title:'Deleted',assignable:true}
  Object.assign(state.records[0],{fileTags:[kept,old,deleted],favorite:true})
  const reads=[]
  let reports=0,catalogs=0
  const client={
    async listNoteTags(){catalogs++;return [old,kept]},
    async noteTagMemberFileIds(id,readable,mode){reports++;assert.equal(id,'5');assert.equal(readable.length,12);assert.deepEqual(mode,{bulkOnly:true});return new Set(['12'])},
    async readNote(row){reads.push(row.fileId);return {id:row.fileId,etag:row.etag,content:'Tagged content'}},
  }
  const configs=[config(1,{tagNames:['Review','Deleted']}),config(2,{tagNames:['review']})]
  const result=await hydrateWidgetNotes({client,state,records,configs,options})
  assert.deepEqual(reads,['12']);assert.equal(reports,1);assert.equal(catalogs,1)
  const updated=applyWidgetNoteMembership(state.records,result.tagMembership)
  assert.deepEqual(updated[0].fileTags,[kept]);assert.deepEqual(updated[0].tags,['Favorite','Unrelated'])
  assert.deepEqual(updated[11].fileTags,[{id:'5',title:'Review',assignable:false}])
  assert.equal(result.patches.find(row=>row.fileId==='12').noteExcerpt,'Tagged content')
  assert.throws(()=>applyWidgetNoteMembership(state.records,[{id:null,title:'Deleted',fileIds:['1']}]))
})

test('other accounts, verified access denial and changed detail revisions cannot populate a widget',async()=>{
  const {state,records}=data(3)
  const calls=[]
  const client={async readNote(row){calls.push(row.fileId);return {id:row.fileId,etag:'changed',content:'Updated after list'}}}
  const args={client,state,records,configs:[config(2,{accountKey:'another'})],options}
  assert.deepEqual(await hydrateWidgetNotes(args),{tagMembership:[],patches:[]});assert.equal(calls.length,0)
  args.configs=[config(1,{noteId:'public-2'})]
  assert.deepEqual((await hydrateWidgetNotes(args)).patches,[]);assert.deepEqual(calls,['2'])
  state.statuses=[{source:'notes',permissionDenied:true}]
  assert.deepEqual(await hydrateWidgetNotes(args),{tagMembership:[],patches:[]});assert.equal(calls.length,1)
})

test('unsupported bulk filters keep known memberships and independently hydrate an unfiltered pin',async()=>{
  const {state,records}=data(3)
  const known={id:'5',title:'Review',assignable:true}
  state.records[0].fileTags=[known]
  const client={
    async listNoteTags(){return [known]},
    async noteTagMemberFileIds(){throw Object.assign(new Error('No bulk lookup'),{code:'UNAVAILABLE'})},
    async readNote(row){return {id:row.fileId,etag:row.etag,content:'Pinned contents'}},
  }
  const args={client,state,records,configs:[config(1,{tagNames:['Review']}),config(2,{noteId:'public-3'})],options}
  const {tagMembership,patches}=await hydrateWidgetNotes(args)
  assert.deepEqual(tagMembership,[])
  assert.ok(patches.every(patch=>!Object.hasOwn(patch,'fileTags')))
  assert.equal(patches.find(patch=>patch.id==='public-3').noteExcerpt,'Pinned contents')
  client.noteTagMemberFileIds=async()=>{throw Object.assign(new Error('Permission changed'),{code:'PERMISSION'})}
  await assert.rejects(hydrateWidgetNotes(args),{code:'PERMISSION'})
})
