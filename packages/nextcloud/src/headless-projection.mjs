import {NextcloudClient} from './nextcloud.mjs'
import {portableRuntime,byteLength} from './runtime.mjs'
import {checkedResourceEntry,validResourceLocator} from './resource-cache-policy.mjs'
import {DAV_SCAN_LIMITS} from './dav-scan-policy.mjs'
import {davProjectionWindow} from './dav-checkpoint-policy.mjs'
import {mergeSourceRefresh} from '@nextspace/core/source-refresh.mjs'
import {validateWorkspace} from '@nextspace/core/planner-schema.mjs'
import {projectNativeIdentities} from '@nextspace/core/identity.mjs'
import {applyWidgetNoteMembership} from './widget-notes.mjs'

const failure=(message,code='FORMAT')=>Object.assign(new Error(message),{code})
const copy=value=>structuredClone(value)
const headers=value=>{const entries=new Map(Object.entries(value||{}).map(([key,item])=>[key.toLowerCase(),String(item)]));return {get:key=>entries.get(key.toLowerCase())??null}}

/** Project a complete account-fenced native read with the actual portable parsers.
 * The host validates its archive/mutation watermark and owns all persistence.
 * Missing replies are failures, never permission to perform network I/O here.
 */
export async function projectHeadlessSources({account,previous,workspace,sources,snapshot,now,calendarHistoryDays,makeId=portableRuntime.randomUUID,reconcile=true,retainPreviousOnFailure=true,includeMissingDavHrefs=false,isActive=()=>true}) {
  if(!account||typeof account.serverUrl!=='string'||typeof account.username!=='string'||typeof account.accountKey!=='string'||!account.accountKey||!Number.isFinite(now)||!Array.isArray(sources)||!sources.length||sources.some(source=>!['tasks','calendar','deck','notes'].includes(source))||!previous||previous.accountKey!==undefined&&previous.accountKey!==account.accountKey||!['records','collections','statuses'].every(key=>Array.isArray(previous[key])))throw failure('Invalid background projection input.')
  const check=()=>{if(isActive()!==true)throw failure('Background projection was cancelled.','CANCELLED')}
  const base=new URL(account.serverUrl),prefix=base.pathname.replace(/\/$/,'')+'/'
  const checkedUrl=value=>{
    if(typeof value!=='string'||/[\\\u0000-\u001f]/.test(value)||/%(?:2e|2f|5c|00)/i.test(value.split('?')[0]))throw failure('Unsafe background resource URL.','SECURITY')
    const url=new URL(value)
    if(url.origin!==base.origin||!url.pathname.startsWith(prefix)||url.username||url.password||url.hash)throw failure('Background resource is outside this account installation.','SECURITY')
    return url.href
  }
  const replies=new Map(),resources=new Map();let bytes=0
  if(!Array.isArray(snapshot?.replies)||snapshot.replies.length>10000||!Array.isArray(snapshot.resources)||snapshot.resources.length>50000)throw failure('Invalid background resource snapshot.')
  for(const reply of snapshot.replies){
    check();const url=checkedUrl(reply?.url),method=reply.method?.toUpperCase()
    if(!['GET','PROPFIND'].includes(method)||!Number.isInteger(reply.status)||reply.status<200||reply.status>599||typeof reply.body!=='string')throw failure('Invalid background read reply.')
    bytes+=byteLength(reply.body);if(bytes>256*1024*1024)throw failure('Background resources exceed their projection budget.','LIMIT')
    const key=JSON.stringify([method,url])
    if(replies.has(key))throw failure('Background replies contain duplicate requests.')
    replies.set(key,{status:reply.status,headers:headers(reply.headers),body:reply.body})
  }
  for(const value of snapshot.resources){
    check();const entry=checkedResourceEntry(value,value,account.serverUrl)
    if(!entry||resources.has(entry.href))throw failure('Invalid background resource cache entry.')
    bytes+=entry.bytes;if(bytes>256*1024*1024)throw failure('Background resources exceed their projection budget.','LIMIT')
    resources.set(entry.href,entry)
  }
  const client=new NextcloudClient({serverUrl:account.serverUrl,username:account.username,accountUser:account.username},{authentication:'delegated',fetch:async()=>{throw failure('Background projection cannot make network requests.','SECURITY')},davReadMode:'propfind-get',accountKey:account.accountKey,now:()=>new Date(now),runtime:{...portableRuntime,randomUUID:makeId}})
  client.request=async(target,options={})=>{
    check();options.checkActive?.();const url=checkedUrl(target),method=(options.method||'GET').toUpperCase()
    if(!['GET','PROPFIND'].includes(method))throw failure('Background projection cannot write source data.','SECURITY')
    let reply=replies.get(JSON.stringify([method,url]))
    if(!reply&&method==='GET'){
      const cached=resources.get(url)
      if(cached)reply={status:200,headers:headers({'ETag':cached.etag}),body:cached.body}
    }
    if(!reply)throw failure('Background projection needs a missing native read.','UNAVAILABLE')
    if(byteLength(reply.body)>(options.maxBytes||24*1024*1024))throw failure('Background reply exceeds its operation budget.','LIMIT')
    return reply
  }
  const selected=[...new Set(sources)],result={records:[],collections:[],statuses:[]},stamp=new Date(now).toISOString()
  const readsDav = selected.some(source => source === 'tasks' || source === 'calendar')
  if(readsDav)client.primeDavState({accountKey:account.accountKey,records:previous.records,collections:previous.collections,checkpoint:previous.davCheckpoint})
  const context={isActive,checkActive:check,selected,scan:null,projectionWindow:davProjectionWindow(now,{calendarHistoryDays})}
  const missingDav=new Map()
  if(readsDav&&includeMissingDavHrefs&&!reconcile&&!retainPreviousOnFailure){
    context.deferMissingDavBody=(locator,etag)=>{
      if(replies.has(JSON.stringify(['GET',locator.href]))||resources.get(locator.href)?.etag===etag)return false
      if(!validResourceLocator(locator,account.serverUrl))return false
      if(missingDav.size>=DAV_SCAN_LIMITS.inventoryResources&&!missingDav.has(locator.href))throw failure('Too many missing background resources.','LIMIT')
      missingDav.set(checkedUrl(locator.href),locator.collection)
      return true
    }
  }
  async function readNotes() {
    // A native pass captures paginated summaries once and individual GETs for
    // pinned notes. Replay only members of this complete, current inventory.
    const savedNotes = previous.records.filter(row => row.source === 'notes' && (row.identity?.key ?? row.id) === client.id('notes',row.remote?.nativeId))
    const old = new Map(savedNotes.map(row => [String(row.remote?.nativeId), row]))
    client.primeFileMetadata(savedNotes)
    const value = await client.readNotes(context), records = []
    for (const row of value.records) {
      check()
      const id = row.fileId, saved = old.get(id)
      const retained = saved && saved.etag && saved.etag === row.etag && typeof saved.body === 'string'
      const url = client.url(`index.php/apps/notes/api/v1/notes/${id}`)
      const captured = replies.get(JSON.stringify(['GET',url]))
      if (!captured) {
        records.push(retained && row.body === undefined ? {...row,body:saved.body} : row)
        continue
      }
      if ([403,404].includes(captured.status)) continue
      if (captured.status === 304 && !retained) throw failure('The pinned note needs its current content before publication.')
      if (retained) client.primeFileMetadata([saved])
      const detail = await client.readNote(row)
      if (detail.etag !== row.etag) throw failure('A pinned note changed during the background check.', 'CONFLICT')
      records.push({...row,body:detail.content,readonly:row.readonly||Boolean(detail.readonly)})
    }
    return {...value, records:applyWidgetNoteMembership(records,snapshot.noteTagMembership)}
  }
  let calendars
  if(readsDav)try{calendars=await client.discoverCalendars(check,context)}catch(error){check();calendars=error}
  for(const source of selected){
    check()
    try{
      if(['tasks','calendar'].includes(source)&&calendars instanceof Error)throw calendars
      const value=source==='notes'?await readNotes():source==='deck'?await client.readDeck(context):await client.readDav(source,calendars,context)
      check();result.records.push(...value.records);result.collections.push(...value.collections)
      result.statuses.push({source,state:value.warning?'error':'connected',count:value.records.length,...(value.warning?{message:value.warning,errorCode:value.errorCode||'FORMAT'}:{lastSyncedAt:stamp}),...(value.metadataStale?{metadataStale:true}:{}),...(value.revokedCollectionIds?.length?{revokedCollectionIds:value.revokedCollectionIds}:{})})
    }catch(error){check();result.statuses.push({source,state:'error',count:0,errorCode:error.code||'FORMAT',message:'Background source projection could not finish.'})}
  }
  const complete=result.statuses.every(status=>status.state==='connected')
  if(!complete){
    const receipt={complete:false,attemptStatuses:result.statuses}
    if(missingDav.size&&!context.authError){
      const denied=new Set(result.statuses.flatMap(status=>status.revokedCollectionIds||[]))
      const allowed=new Set(calendars.filter(calendar=>!['tasks','calendar'].some(source=>denied.has(client.id(source,calendar.href)))).map(calendar=>calendar.href))
      const hrefs=[...missingDav].filter(([,collection])=>allowed.has(collection)).map(([href])=>href)
      if(hrefs.length)receipt.missingDavHrefs=hrefs
    }
    // The persistent host already holds the last verified archive. Copying
    // expanded occurrences here can serialize their shared raw ICS repeatedly.
    if(!retainPreviousOnFailure)return receipt
    return {...copy(previous),workspace:copy(workspace),recordIdAliases:{},...receipt}
  }
  const merged=mergeSourceRefresh(previous,result,selected),valid=copy(workspace)
  validateWorkspace(valid)
  const resolved=reconcile?projectNativeIdentities(valid,merged.records,makeId):{workspace:valid,records:merged.records,remap:new Map()}
  check()
  return {complete:true,...merged,records:resolved.records,workspace:resolved.workspace,recordIdAliases:Object.fromEntries(resolved.remap),davCheckpoint:readsDav?client.davCheckpoint():previous.davCheckpoint}
}
