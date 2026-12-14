/** Measure app reconciliation separately from IPC, network and rendering. */
import assert from 'node:assert/strict'
import {createEmptyState} from '@nextspace/core/planner.mjs'
import {mergeBackgroundState} from '@nextspace/core/background-state.mjs'

const before=createEmptyState()
before.connection={connected:true,username:'fixture',serverUrl:'https://cloud.example.test'}
before.records=Array.from({length:10000},(_,i)=>({
  id:'row-'+i,title:'Item '+i,kind:i<2000?'task':'event',source:i<2000?'tasks':'calendar',
  collectionId:i<2000?'inbox':'calendar',tags:[],etag:'"v1"',start:'2026-11-02T09:00:00Z'
}))
before.workspace.identities=before.records.map(({id,source})=>({id,source,key:id}))
const current={...before,records:before.records.slice(),workspace:structuredClone(before.workspace)}
for(const separate of [false,true]){
  const incoming=separate?structuredClone(before):{...before,workspace:structuredClone(before.workspace),records:before.records.slice()}
  incoming.records[471]={...incoming.records[471],title:'Edited',etag:'"v2"'}
  const times=[]
  for(let i=0;i<11;i++){
    const start=performance.now()
    const {state,conflicts}=mergeBackgroundState(before,current,incoming,[],{reuseUnchanged:true})
    if(i>1)times.push(performance.now()-start)
    assert.equal(state.records[471].title,'Edited')
    assert.equal(state.records.filter((row,j)=>row===current.records[j]).length,9999)
    assert.deepEqual(conflicts,[])
  }
  console.log(separate?'Detached snapshot':'Shared rows',times.sort((a,b)=>a-b)[4].toFixed(2),'ms median')
}
