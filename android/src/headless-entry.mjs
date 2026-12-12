import 'fast-text-encoding'
import {URL, URLSearchParams} from 'whatwg-url'
import {prepareHeadlessReadStore} from './headless-read-store.mjs'
import {createHeadlessPlannerExchange} from './headless-planner.mjs'
import {createHeadlessNativeEditExchange} from './headless-native-edit.mjs'

globalThis.URL ||= URL
globalThis.URLSearchParams ||= URLSearchParams
// All runtime input/output is validated JSON. No DOM, network, or Activity exists.
// Keep repeated immutable strings shared when the sandbox lacks structuredClone.
// Serializing a workspace with recurring events would repeat an entire calendar
// document for every occurrence and can exhaust the isolate's heap.
function cloneValue(value) {
  if(value===null || typeof value!=='object')return value
  if(Array.isArray(value))return value.map(cloneValue)
  if(value instanceof Date)return new Date(value.getTime())
  return Object.fromEntries(Object.entries(value).map(([key,child])=>[key,cloneValue(child)]))
}
globalThis.structuredClone ||= cloneValue
let timer = 0
const scheduled = new Set()
globalThis.setTimeout ||= (callback, delay = 0) => {const id = ++timer; scheduled.add(id); if (delay===0) Promise.resolve().then(()=>{if(scheduled.delete(id))callback()}); return id}
globalThis.clearTimeout ||= id => scheduled.delete(id)
let recoverCalendar
globalThis.nextglanceBackground = async input => {
  recoverCalendar=undefined
  return prepareHeadlessReadStore(input,{offerRecovery:resume=>{recoverCalendar=resume}})
}
globalThis.nextglanceRecoverCalendar = async ({snapshot}) => {
  const resume=recoverCalendar
  recoverCalendar=undefined
  if(!resume)throw new Error('The previous calendar pass has ended.')
  return resume(snapshot?.resources)
}
globalThis.AbortController ||= class {
  signal = {aborted:false}
  abort() { this.signal.aborted = true }
}
let plannerExchange
globalThis.nextglancePlanner = async message => {
  if (message.start) {
    if (plannerExchange) throw new Error('Background planner already started.')
    plannerExchange = createHeadlessPlannerExchange(message.start)
  } else if (!plannerExchange) {
    throw new Error('Background planner was not started.')
  }
  const result=await plannerExchange(message.start?null:message.response)
  if(result.done) plannerExchange=undefined
  return result
}
let nativeEditExchange
globalThis.nextglanceNativeEdit = async message => {
  if (message.start) {
    if (nativeEditExchange) throw new Error('Background edit already started.')
    nativeEditExchange=createHeadlessNativeEditExchange(message.start)
  } else if (!nativeEditExchange) {
    throw new Error('Background edit was not started.')
  }
  const result=await nativeEditExchange(message.start?null:message.response)
  if(result.done) nativeEditExchange=undefined
  return result
}
