import {plannerDocumentCache} from './planner-document-cache.mjs'
import {NextcloudClient} from '@nextspace/nextcloud-client'
import {portableRuntime, sha256} from '@nextspace/nextcloud-client/runtime.mjs'
import {createSlotCache} from './cache.mjs'
import {createMetadataStore} from './metadata.mjs'
import {metadataKey} from './account-cache-keys.mjs'
import {checkedAccount, problem} from './foundation.mjs'

const MAX_SLOT_BYTES = 50 * 1024 * 1024
const MAX_EFFECTS = 512
const MAX_PENDING = 32
const encoder = new TextEncoder()
const codeOf = error => typeof error?.code === 'string' && /^[A-Z_]{1,64}$/.test(error.code) ? error.code : 'UNKNOWN'

/** The sandbox owns protocol decisions. The host owns validated, durable effects. */
export function createHeadlessPlannerExchange(input) {
  return createHeadlessExchange(input, runHeadlessPlanner, MAX_EFFECTS, 'TIMEOUT')
}

export function createHeadlessExchange(input, run, maxEffects=MAX_EFFECTS, budgetCode='LIMIT') {
  let sequence = 0, pending, receiver, terminal
  const queue = []
  const wake = () => {
    if (!receiver) return
    const resolve = receiver
    receiver = undefined
    if (queue.length) {
      pending = queue.shift()
      resolve({call:pending.call})
    } else if (terminal) resolve({done:terminal})
    else receiver = resolve
  }
  const effect = (kind, options) => new Promise((resolve, reject) => {
    if (sequence >= maxEffects) {reject(problem('Background work reached the current pass budget.',budgetCode));return}
    if (queue.length >= MAX_PENDING) {reject(problem('Too many background effects are pending.', 'LIMIT'));return}
    queue.push({call:{id:++sequence,kind,...options},resolve,reject})
    wake()
  })
  void Promise.resolve().then(() => run(input,effect)).then(result => {
    terminal=result;wake()
  }, error => {
    terminal={status:'error',code:codeOf(error)};wake()
  })
  return async response => {
    if (receiver) throw problem('Duplicate background exchange.', 'SECURITY')
    if (pending) {
      if (response?.id !== pending.call.id) throw problem('Mismatched background response.', 'SECURITY')
      const previous = pending
      pending = undefined
      if (response.error) previous.reject(problem('The background planner effect failed.',codeOf(response.error)))
      else previous.resolve(response.value)
    } else if (response !== null) throw problem('Unexpected background response.', 'SECURITY')
    return new Promise(resolve => {receiver=resolve;wake()})
  }
}

export function responseFromEffect(result) {
  const values = new Map(Object.entries(result.headers || {}).map(([name,value]) => [name.toLowerCase(),value]))
  return {status:result.status,headers:{get:name=>values.get(name.toLowerCase())??null},text:async()=>result.body}
}

export async function runHeadlessPlanner(input, effect) {
  const account = checkedAccount(input?.account)
  if (!account || !Number.isFinite(input.now) || !/^[a-f0-9-]{36}$/.test(input.seed || '')) throw problem('Invalid background planner session.', 'VALIDATION')
  const key = metadataKey(account)
  const allowed = new Set([0,1].map(slot => `cache/${key}.${slot}.json`))
  const slots = new Map()
  for (const [path,text] of Object.entries(input.files || {})) {
    if (!allowed.has(path) || typeof text !== 'string' || encoder.encode(text).length > MAX_SLOT_BYTES) throw problem('Invalid background planner slot.', 'SECURITY')
    slots.set(path,text)
  }
  const cache = createSlotCache({
    size: async path => slots.has(path) ? encoder.encode(slots.get(path)).length : null,
    read: async path => slots.get(path) ?? null,
    write: async (path,text) => {
      if (!allowed.has(path)) throw problem('Invalid background planner destination.', 'SECURITY')
      if ((await effect('store',{path,text}))?.saved !== true) throw problem('Background planner receipt was not saved.', 'CACHE_WRITE')
      slots.set(path,text)
    },
    remove: async () => {throw problem('Background planner cannot remove saved data.', 'SECURITY')},
  })
  let sequence = 0
  const randomUUID = () => {
    const hex = sha256(`${input.seed}\0${++sequence}`)
    return `${hex.slice(0,8)}-${hex.slice(8,12)}-4${hex.slice(13,16)}-8${hex.slice(17,20)}-${hex.slice(20,32)}`
  }
  const fetch = async (url,{method='GET',headers={},body,maxResponseBytes}) => {
    const result = await effect('request',{url,method,headers,...(body===undefined?{}:{body}),maxBytes:maxResponseBytes})
    return responseFromEffect(result)
  }
  const client = new NextcloudClient({...account,accountUser:account.username},{authentication:'delegated',includeTheme:false,fetch,now:()=>new Date(input.now),elapsedNow:()=>Date.now(),runtime:{...portableRuntime,randomUUID}})
  const documentCache=input.plannerDocuments?plannerDocumentCache(effect):undefined
  const metadata = createMetadataStore({cache,key,client,documentCache,now:()=>input.now,makeId:randomUUID})
  await metadata.load()
  if (!metadata.hasPendingUpload() && !input.checklistReconciliation) return {status:'idle'}
  const saved = await metadata.sync({checklistReconciliation:input.checklistReconciliation===true})
  return {status:saved.storage.syncStatus,...(saved.storage.errorCode?{code:saved.storage.errorCode}:{})}
}
