import {plannerDocumentCache} from './planner-document-cache.mjs'
import {NextcloudClient} from '@nextspace/nextcloud-client'
import {portableRuntime} from '@nextspace/nextcloud-client/runtime.mjs'
import {cacheKey} from './account-cache-keys.mjs'
import {runDurableEdit} from './durable-edits.mjs'
import {checkedAccount, problem} from './foundation.mjs'
import {createHeadlessExchange, responseFromEffect} from './headless-planner.mjs'
import {ChecklistFolderWorkspaceClient} from '@nextspace/nextcloud-client/planner-folder.mjs'
import {deliverChecklistUploads, checklistFailure} from './checklist-upload.mjs'

export function createHeadlessNativeEditExchange(input) {
  return createHeadlessExchange(input, runHeadlessNativeEdit, input?.entry?.checklist?1536:input?.entry?.operation==='createNote'?1024:32, input?.entry?.checklist?'TIMEOUT':'LIMIT')
}

export async function runHeadlessNativeEdit(input, effect) {
  const account=checkedAccount(input?.account)
  if (!account || !Number.isFinite(input.now) || typeof input.mayHaveSent!=='boolean') return {status:'review',code:'VALIDATION'}
  const nativePort=(row)=>{
    let sent=false,written
    const send=(kind,params)=>effect(kind,{...params,...(input.entry?.checklist?{editId:row.entry.id}:{})})
    const fetch=async(url,{method='GET',headers={},body,maxResponseBytes})=>{
      const mutating=method==='PUT'||method==='POST'||method==='DELETE'
      if (mutating && (await send('intent-to-send',{}))?.sent!==true) throw problem('Could not record the upload attempt.','CACHE_WRITE')
      try {
        const reply=await send('request',{url,method,headers,...(body===undefined?{}:{body}),maxBytes:maxResponseBytes})
        if(mutating)sent=true
        const response=responseFromEffect(reply)
        if(method==='PUT' && response.status>=200 && response.status<300)written=response.headers.get('etag')
        return response
      } catch(error) {
        if(mutating&&!['VALIDATION','SECURITY','CACHE_WRITE'].includes(error.code))sent=true
        throw error
      }
    }
    const client=new NextcloudClient({...account,accountUser:account.username},{
      authentication:'delegated',includeTheme:false,fetch,now:()=>new Date(input.now),elapsedNow:()=>Date.now(),runtime:portableRuntime})
    return {...row,client,wasSent:()=>sent,putEtag:()=>written,saveStage:async stage=>{
      if((await send('checklist-stage',{stage}))?.saved!==true)throw problem('The checklist checkpoint was not saved.','CACHE_WRITE')
    }}
  }
  const primary=nativePort({...input,stage:input.checklistStage})
  if (input.entry?.checklist) {
    if (input.authorizationMethod!=='direct')return {status:'waiting',code:'AUTH'}
    const key=cacheKey(account)
    const plannerClient=new NextcloudClient({...account,accountUser:account.username},{
      authentication:'delegated',includeTheme:false,runtime:portableRuntime,fetch:async(url,{method='GET',headers={},body,maxResponseBytes})=>
        responseFromEffect(await effect('planner-request',{url,method,headers,...(body===undefined?{}:{body}),maxBytes:maxResponseBytes})),
    })
    const folder=new ChecklistFolderWorkspaceClient(plannerClient,input.entry.checklist.card,plannerDocumentCache(effect))
    const rows=[primary,...(input.checklistRows??[]).map(nativePort)]
    if(rows.length>8)throw problem('Unexpected checklist batch size.','VALIDATION')
    try {
      const outcomes=await deliverChecklistUploads({rows,accountKey:key,folder,verifyCard:async card=>{
          const client=primary.client
          const response=await client.request(client.deckCardUrl(card),{headers:{'Cache-Control':'no-cache'}})
          if(response.status!==200)throw problem('The selected Deck card could not be verified.',
            response.status===401?'AUTH':response.status===403?'PERMISSION':response.status===404?'CONFLICT':'NETWORK')
          const found=JSON.parse(response.body)
          if(String(found.id)!==String(card.remote.nativeId)||String(found.stackId)!==String(card.remote.stackId)||found.archived||found.deletedAt||
              found.relatedBoard?.id!=null&&String(found.relatedBoard.id)!==String(card.remote.boardId))
            throw problem('The Deck card moved or is unavailable.','CONFLICT')
        }})
      for(const {entry} of rows.slice(1)){
        const result=outcomes.get(entry.id)
        if((await effect('finish-checklist-row',{editId:entry.id,result}))?.saved!==true)throw problem('Could not save checklist delivery.','CACHE_WRITE')
      }
      return outcomes.get(primary.entry.id)
    } catch(error) {
      return checklistFailure(error)
    }
  }
  return runDurableEdit({...primary,accountKey:cacheKey(account)})
}
