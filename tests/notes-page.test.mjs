import test from 'node:test'
import assert from 'node:assert/strict'
import {noteFolderPaths,noteAttachments,noteColor,withNoteColor,selectNotes} from '../packages/core/src/notes-view.mjs'
import {applyViewPreferences,viewPreferencesFromLocal} from '../packages/core/src/view-preferences.mjs'
import {saveScopePreferences} from '../packages/core/src/scope-preferences.mjs'
import {workspaceForLegacyPages} from '../packages/core/src/workspace-merge.mjs'
import {normalizeFloatingWindowDraft} from '../packages/core/src/floating-windows.mjs'
import {mergeSourceRefresh} from '../packages/core/src/source-refresh.mjs'

test('native favorites, Files membership and nested folders have independent filters',()=>{
  const a={id:'a',source:'notes',kind:'note',title:'Brief',remote:{category:'Production/Reviews'},favorite:true}
  const b={...a,id:'b',favorite:false,fileTags:[{id:'4',title:'Favorite'}]}
  assert.deepEqual(selectNotes([a,b],{folder:'Production/Reviews',favorite:true}),[a])
  assert.deepEqual(selectNotes([a,b],{tagId:'4'}),[b])
  assert.deepEqual(selectNotes([a,b],{tagId:'4',members:new Set(['a'])}),[a])
})
test('folder ancestry, explicit note colors and readable attachment identities survive search',()=>{
  assert.deepEqual(noteFolderPaths(['Briefs/Web','Briefs/Print','Briefs','Briefs 2','','Briefs/Web']),['Briefs','Briefs/Print','Briefs/Web','Briefs 2'])
  const note={id:'n',kind:'note'},card={id:'c',kind:'card',title:'Review'},task={id:'t',kind:'task'},event={id:'e',kind:'event'}
  assert.equal(noteColor(note,{properties:{n:{noteColor:'#01ac98'}}}),'#01ac98')
  assert.equal(noteColor(note,{properties:{n:{noteColor:'url(example)'}}}),undefined)
  const existing={n:{other:'keep'}}, colored=withNoteColor(existing,note,'#ABC')
  assert.deepEqual(colored,{n:{other:'keep',noteColor:'#aabbcc'}})
  assert.deepEqual(withNoteColor(colored,note,''),existing)
  assert.equal(withNoteColor(colored,note,'transparent'),colored)
  const edges=[['c','n','reference'],['n','c','related'],['e','n','reference'],['t','n','reference'],['missing','n','reference'],['n','t','depends_on']].map(([fromId,toId,type])=>({fromId,toId,type}))
  assert.deepEqual(noteAttachments([note,card,task,event],edges).get(note.id),[card,event,task])
})
test('an older client can round-trip cloud preferences while Notes stays selected locally',()=>{
  let local=saveScopePreferences(undefined,'all',{view:'list',query:'deadline'})
  local=saveScopePreferences(local,'all',{view:'notes',query:'review'})
  const cloud=viewPreferencesFromLocal(local)
  assert.deepEqual(Object.keys(cloud.scopes.all.pages),['list'])
  const merged=applyViewPreferences(local,cloud)
  assert.equal(merged.scopes.all.view,'notes')
  assert.equal(merged.scopes.all.pages.notes.query,'review')
  const original={planner:{view:'notes',showCompletedByView:{notes:true,list:false}}}
  const next=workspaceForLegacyPages(original,{planner:{view:'timeline'}})
  assert.deepEqual(next.planner,{view:'timeline',showCompletedByView:{list:false}})
  assert.equal(original.planner.view,'notes')
})
test('only identical verified note revisions retain previously opened text',()=>{
  const old={id:'a',kind:'note',source:'notes',title:'Brief',identity:{source:'notes',key:'5'},etag:'v1',body:'Saved body'}
  const state={records:[old],collections:[],statuses:[]}
  const read=(revision,identity)=>{const {body,...next}=old;return mergeSourceRefresh(state,{records:[{...next,identity,etag:revision}],collections:[],statuses:[{source:'notes',state:'connected'}]},['notes']).records[0]}
  assert.equal(read('v1',old.identity).body,old.body)
  assert.equal(read('v2',old.identity).body,undefined)
  assert.equal(read('v1',{source:'notes',key:'6'}).body,undefined)
  delete old.body
  old.noteExcerpt=''
  assert.equal(mergeSourceRefresh(state,{records:[{...old,noteExcerpt:undefined}],collections:[],statuses:[{source:'notes',state:'connected'}]},['notes']).records[0].noteExcerpt,'')
  old.noteExcerpt='#### Outline\n\nBody';old.noteExcerptFormat='markdown'
  const {noteExcerpt,noteExcerptFormat,...listed}=old
  const refreshed=etag=>mergeSourceRefresh(state,{records:[{...listed,etag}],collections:[],statuses:[{source:'notes',state:'connected'}]},['notes']).records[0]
  assert.equal(refreshed('v1').noteExcerptFormat,'markdown')
  assert.equal(refreshed('v1').noteExcerpt,noteExcerpt)
  assert.equal(refreshed('v2').noteExcerptFormat,undefined)
})
test('invalid saved sticky identities fail validation',()=>{
  const draft={page:'notes',scopeId:'all',title:'Brief'}
  for(const noteId of [false,'','__proto__'])assert.equal(normalizeFloatingWindowDraft({...draft,options:{noteId}}),null)
  assert.equal(normalizeFloatingWindowDraft({...draft,page:'calendar',options:{noteId:'a'}}),null)
})
