import {NextcloudClient} from '@nextspace/nextcloud-client'
import {portableRuntime} from '@nextspace/nextcloud-client/runtime.mjs'
import {cacheKey} from './account-cache-keys.mjs'
import {runDurableEdit} from './durable-edits.mjs'
import {checkedAccount, problem} from './foundation.mjs'
import {createHeadlessExchange, responseFromEffect} from './headless-planner.mjs'

export function createHeadlessNativeEditExchange(input) {
  return createHeadlessExchange(input, runHeadlessNativeEdit, 32)
}

export async function runHeadlessNativeEdit(input, effect) {
  const account=checkedAccount(input?.account)
  if (!account || !Number.isFinite(input.now) || typeof input.mayHaveSent!=='boolean') return {status:'review',code:'VALIDATION'}
  let sent=false
  const fetch=async(url,{method='GET',headers={},body,maxResponseBytes})=>{
    const mutating=method==='PUT'||method==='POST'
    if (mutating && (await effect('intent-to-send',{}))?.sent!==true) throw problem('Could not record the upload attempt.','CACHE_WRITE')
    try {
      const reply=await effect('request',{url,method,headers,...(body===undefined?{}:{body}),maxBytes:maxResponseBytes})
      if (mutating) sent=true
      return responseFromEffect(reply)
    } catch(error) {
      if(mutating&&!['VALIDATION','SECURITY','CACHE_WRITE'].includes(error.code)) sent=true
      throw error
    }
  }
  const client = new NextcloudClient({...account,accountUser:account.username},{
    authentication:'delegated',includeTheme:false,fetch,now:()=>new Date(input.now),elapsedNow:()=>Date.now(),runtime:portableRuntime,
  })
  return runDurableEdit({entry:input.entry,accountKey:cacheKey(account),mayHaveSent:input.mayHaveSent,client,wasSent:()=>sent})
}
