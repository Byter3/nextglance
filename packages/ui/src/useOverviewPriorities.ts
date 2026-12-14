import {computed, onBeforeUnmount, provide, ref, watch, type Ref} from 'vue'
import type {WorkspaceRecord} from '@nextspace/contracts'
import {nextPriorityChangeAt,normalizePriorityUrgencyHours,priorityMarker} from '@nextspace/core/priorities.mjs'
import {sha256} from '@nextspace/core/digest.mjs'
import {priorityMarkerKey} from './usePriorityMarker'

function read(key:string):string|null {try{return localStorage.getItem(key)}catch{return null}}
function write(key:string,value:string){try{localStorage.setItem(key,value)}catch{/* Keep the in-session choice. */}}

export function useOverviewPriorities(options:{
  account:Ref<string>;scope:()=>string;storedHours:()=>number|undefined
  persistHours?:(hours:number)=>Promise<void>; clock:Ref<Date>; records:()=>WorkspaceRecord[]
  overview:()=>boolean;selected:()=>WorkspaceRecord|undefined
}) {
  const accountKey=computed(()=>'nextglance.priorities.'+sha256(options.account.value))
  const scopeKey=computed(()=>accountKey.value+'.'+sha256(options.scope())+'.mode')
  const matrix=ref(false),show=ref(false),hours=ref(48),savingHours=ref(false)
  watch(scopeKey,key=>{matrix.value=read(key)==='priorities'},{immediate:true,flush:'sync'})
  watch(accountKey,key=>{show.value=read(key+'.markers')==='on';savingHours.value=false},{immediate:true,flush:'sync'})
  watch([accountKey,options.storedHours],([key,native])=>{
    const saved=read(key+'.hours')
    hours.value=normalizePriorityUrgencyHours(native ?? (saved===null?undefined:Number(saved)))
  },{immediate:true,flush:'sync'})
  function setMatrix(enabled:boolean){matrix.value=enabled;write(scopeKey.value,enabled?'priorities':'split')}
  function setShow(enabled:boolean){show.value=enabled;write(accountKey.value+'.markers',enabled?'on':'off')}
  async function setHours(value:number) {
    if(normalizePriorityUrgencyHours(value)!==value || savingHours.value)return
    const key=accountKey.value
    savingHours.value=true
    try {
      await options.persistHours?.(value)
      if(accountKey.value===key){hours.value=value;write(key+'.hours',String(value))}
    } finally {if(accountKey.value===key)savingHours.value=false}
  }
  // The default importance mark does not depend on time. Keep those rows out
  // of the clock's subscribers while the quadrant display is switched off.
  const marker=(record:WorkspaceRecord)=>show.value
    ? priorityMarker(record,options.clock.value,hours.value,true)
    : priorityMarker(record,0,0,false)
  provide(priorityMarkerKey,marker)
  // Schedule the first visible transition; ordinary pages with markers off need only the inspector.
  const boundary=computed(()=>{
    const selected=options.selected()
    const records=show.value || matrix.value && options.overview() ? options.records() : []
    let first=(selected && nextPriorityChangeAt(selected,options.clock.value,hours.value)) ?? Infinity
    for (const record of records) {
      const next=nextPriorityChangeAt(record,options.clock.value,hours.value)
      if(next!==null && next<first)first=next
    }
    return first
  })
  let timer:ReturnType<typeof setTimeout>|undefined
  watch(boundary,time=>{
    clearTimeout(timer)
    if(!Number.isFinite(time))return
    const wake=()=>{
      const remaining=time-Date.now()
      if(remaining>0)timer=setTimeout(wake,Math.min(2147483647,remaining))
      else options.clock.value=new Date()
    }
    wake()
  },{immediate:true})
  onBeforeUnmount(()=>clearTimeout(timer))
  return {matrix,show,hours,savingHours,marker,setMatrix,setShow,setHours}
}
