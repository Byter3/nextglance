import test from 'node:test'
import assert from 'node:assert/strict'
import {portableRecordId,projectIndependentNativeCreate,projectNativeIdentities} from '../packages/core/src/identity.mjs'

const row=(source,name)=>({id:name,source,identity:{source,key:`1020304050607080:${source}:${name}`,aliases:[name+'-alias']}})
const older=row('tasks','older')
const create=row('tasks','create')
const stableId=portableRecordId(create.source,create.identity.key)

test('independent creates return the full graph projection’s native ID and aliases without rewriting other records',()=>{
  const previous=projectNativeIdentities({},[older])
  for(const source of ['tasks','deck','calendar','notes']){
    const created=row(source,'create')
    const result=projectIndependentNativeCreate(previous.workspace,previous.records,created)
    const full=projectNativeIdentities(previous.workspace,[...previous.records,created])
    assert.deepEqual(result,full.records[1])
    assert.deepEqual(full.records[0],previous.records[0])
    assert.deepEqual(full.workspace,previous.workspace)
  }
})

test('registered identities, unresolved references, linked or old IDs and ambiguous inputs require the full projection',()=>{
  for(const [workspace,existing,candidate] of [
    [{identities:[{id:'old',source:'tasks',key:'old',aliases:[create.id]}]},[],create],
    [{identities:[{id:'old',source:'tasks',key:'old',aliases:['first']}]},[],{...create,identity:{...create.identity,aliases:['first',...Array.from({length:40},(_,i)=>'other-'+i)]}}],
    [{properties:{[stableId]:{}}},[],create],
    [{properties:{card:{checklistSubtasks:{line:1},cardTasks:{line:{taskIdentityKey:create.identity.key}}}}},[],create],
    [{relations:[{fromId:'other',toId:create.identity.key}]},[],create],
    [{planner:{arrangements:{space:{timelineRows:['create-alias']}}}},[],create],
    [{},[{...older,identity:{...older.identity,aliases:[create.id]}}],create],
    [{},[{...older,nativeDependents:[create.identity.key]}],create],
    [{},[older],{...create,nativeRelatedIds:[older.id]}],
    [{},[create],create],
    [{},[],{...create,identity:{source:'tasks',key:'legacy'}}],
    [{},[],{...create,identity:undefined}],
    [{},[],{...create,id:portableRecordId('tasks',older.identity.key)}],
    [{},[],{...create,identity:{...create.identity,aliases:[portableRecordId('tasks',older.identity.key)]}}],
  ])assert.equal(projectIndependentNativeCreate(workspace,existing,candidate),null)
})
