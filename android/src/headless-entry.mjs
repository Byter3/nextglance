import 'fast-text-encoding'
import {URL, URLSearchParams} from 'whatwg-url'
import {prepareHeadlessReadStore} from './headless-read-store.mjs'
import {createHeadlessPlannerExchange} from './headless-planner.mjs'
import {createHeadlessNativeEditExchange} from './headless-native-edit.mjs'

globalThis.URL ||= URL
globalThis.URLSearchParams ||= URLSearchParams
// All runtime input/output is validated JSON. No DOM, network, or Activity exists.
globalThis.structuredClone ||= value => value === undefined ? undefined : JSON.parse(JSON.stringify(value))
let timer = 0
const scheduled = new Set()
globalThis.setTimeout ||= (callback, delay = 0) => {const id = ++timer; scheduled.add(id); if (delay===0) Promise.resolve().then(()=>{if(scheduled.delete(id))callback()}); return id}
globalThis.clearTimeout ||= id => scheduled.delete(id)
globalThis.nextglanceBackground = async input => prepareHeadlessReadStore(input)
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
