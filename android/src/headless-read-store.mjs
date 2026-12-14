import {visibleWidgetNoteDetails} from '@nextspace/nextcloud-client/widget-notes.mjs'
import {applyReadDenials} from './read-denials.mjs'
import {projectHeadlessSources} from '@nextspace/nextcloud-client/headless-projection.mjs'
import {sha256} from '@nextspace/nextcloud-client/runtime.mjs'
import {createSlotCache} from './cache.mjs'
import {cacheByteLength} from './cache-byte-length.mjs'
import {createMetadataStore} from './metadata.mjs'
import {createSourceEdits} from './source-edits.mjs'
import {checkedAccount, sourceCacheValidator, compactSourceCache, sameSourceArchive, validRecord, diskEqual} from './foundation.mjs'
import {launchCheckpoint,checkedLaunchCheckpoint} from './launch-cache.mjs'
import {cacheKey, metadataKey, launchKey, sourceEditsKey, syncSettingsKey} from './account-cache-keys.mjs'
import {calendarPreferences} from './calendar-history.mjs'
import {widgetPublication} from './widgets.mjs'
import {projectPendingView} from './pending-view.mjs'
import {headlessArchiveParts} from './headless-archive-parts.mjs'
import {createIndexedHeaderFields} from './indexed-source-header.mjs'

// A Deck-only write rotates the same archive slots as Calendar and Tasks.
// Retain the other reader's proof only for byte-equivalent family content,
// never for a fallback, stale edit watermark or changed access/coverage.
export function preservesSibling(input,before,after) {
  if(input.checkSibling!==true || !input.sourceFallbackAvailable || input.denial || input.readDenials?.length ||
      !['dav','deck'].includes(input.kind) || (before.acknowledgedSequence||0)!==(after.acknowledgedSequence||0)) return false
  const dav=input.kind==='deck'
  if(dav && (before.calendarHistoryDays!==after.calendarHistoryDays || !diskEqual(before.davCheckpoint,after.davCheckpoint)))return false
  const affected=row=>dav?row.source==='calendar'||row.source==='tasks':row.source==='deck'
  return ['statuses','collections','records'].every(field=>diskEqual(before[field].filter(affected),after[field].filter(affected)))
}

/** Pure background transaction: existing foreground rules, no network or filesystem authority. */
export async function prepareHeadlessReadStore(input, {project = projectHeadlessSources, offerRecovery} = {}) {
  const account = checkedAccount(input.account)
  if (!account || !Number.isFinite(input.now) || typeof input.seed !== 'string' || !/^[a-f0-9-]{36}$/.test(input.seed) || !['dav','deck','notes','widgets'].includes(input.kind)) throw new Error('Invalid background read transaction.')
  const key = cacheKey(account)
  const allowed = new Set([key, metadataKey(account), launchKey(account), sourceEditsKey(account),syncSettingsKey(account)].flatMap(value => [0,1].map(slot => `cache/${value}.${slot}.json`)))
  const readOnly=[sourceEditsKey(account),syncSettingsKey(account)]
  const values = new Map(), writes = new Map()
  for (const [path, text] of Object.entries(input.files || {})) {
    if (!allowed.has(path) || typeof text !== 'string') throw new Error('Invalid background cache input.')
    values.set(path, text)
  }
  if(input.launchRotation!==undefined){
    const rotation=input.launchRotation
    if(!Array.isArray(rotation)||rotation.length!==2||rotation.some(n=>n!==null&&(!Number.isSafeInteger(n)||n<=0))||
      rotation[0]!==null&&rotation[0]===rotation[1])throw new Error('Invalid saved view rotation.')
    rotation.forEach((generation,slot)=>{
      const path=`cache/${launchKey(account)}.${slot}.json`
      if(values.has(path))throw new Error('Ambiguous saved view rotation.')
      // Only the next write destination/generation is needed. No launch data is consumed.
      if(generation!==null)values.set(path,JSON.stringify({version:1,generation,value:null}))
    })
  }
  let localRevision=0
  const stats=new Map()
  function stat(path){
    if(!stats.has(path)){
      const text=values.get(path)
      const generation=text&&/^\{"version":1,"generation":([1-9]\d{0,15}),"value":/.exec(text.slice(0,68))?.[1]
      stats.set(path,{size:text===undefined?null:cacheByteLength(text),generation:generation?Number(generation):undefined,revision:String(++localRevision)})
    }
    return stats.get(path)
  }
  const files = {
    stat: async path => stat(path),
    size: async path => stat(path).size,
    read: async path => values.get(path) ?? null,
    write: async (path, text) => {if (!allowed.has(path) || readOnly.some(key=>path.includes(key))) throw new Error('Background cannot alter acknowledged edits or settings.'); values.set(path,text); stats.delete(path); writes.set(path,text)},
    remove: async () => {throw new Error('Background projection cannot remove private stores.')},
  }
  const cache = createSlotCache(files)
  let sequence = 0
  const makeId = () => {const hex = sha256(`${input.seed}\0${++sequence}`); return `${hex.slice(0,8)}-${hex.slice(8,12)}-4${hex.slice(13,16)}-8${hex.slice(17,20)}-${hex.slice(20,32)}`}
  const edits = createSourceEdits({cache,key:sourceEditsKey(account),accountKey:key,serverUrl:account.serverUrl})
  const metadata = createMetadataStore({cache,key:metadataKey(account),client:{},now:()=>input.now,makeId})
  let verifiedCompact
  const rejectedSource=Symbol('rejected source')
  const rejectedMetadata=Symbol('rejected metadata')
  const [archive,planner, ,preferences] = await Promise.all([
    input.kind==='widgets'&&input.widgetIndex ? undefined : cache.load(key,sourceCacheValidator(key,account.serverUrl,
      compact=>{verifiedCompact=compact})).catch(error=>{
        if(input.sourceFallbackAvailable===true&&error?.code==='CACHE_UNREADABLE')return rejectedSource
        throw error
      }),
    metadata.load().catch(error=>{
      if(input.metadataFallbackAvailable===true&&error?.code==='CACHE_UNREADABLE')return rejectedMetadata
      throw error
    }),edits.load(),cache.load(syncSettingsKey(account))
  ])
  if(archive===rejectedSource)return {complete:false,code:'SOURCE_SLOT_REJECTED',writes:[]}
  if(planner===rejectedMetadata)return {complete:false,code:'METADATA_SLOT_REJECTED',writes:[]}
  const {calendarHistoryDays,priorityUrgencyHours}=calendarPreferences(preferences)
  const widgets=(saved,workspace=planner)=>{
    if(!Array.isArray(input.widgetConfigs)||!Number.isSafeInteger(input.configRevision)||input.configRevision<0)return {}
    const state={...workspace,...saved,priorityUrgencyHours,connection:{serverUrl:account.serverUrl,username:account.username,connected:false},nativeWriteSources:[]}
    if(Array.isArray(input.pendingRows))state.records=projectPendingView(state,input.pendingRows,key)
    const publication=widgetPublication(state,input.widgetConfigs,{accountKey:key,now:input.now,timeZone:input.timeZone||'UTC',locale:input.locale||'en',metadataRevision:workspace.revision,acknowledgedEditWatermark:saved.acknowledgedSequence||0})
    return {widgetCatalog:publication.catalog,widgetSnapshots:publication.snapshots,configRevision:input.configRevision}
  }
  if(input.kind==='widgets' && input.widgetIndex){
    const {header:storedHeader,records,fields}=input.widgetIndex
    if(storedHeader?.accountKey!==key || !Array.isArray(records) || records.length>200000 ||
      records.some(record=>!validRecord(record)||record.identity||record.remote && !(record.source==='notes' && Object.keys(record.remote).length===1 && typeof record.remote.category==='string')) ||
      new Set(records.map(record=>record.id)).size!==records.length)throw new Error('Invalid saved widget index.')
    const header=await createIndexedHeaderFields().decode(storedHeader,async(_op,{digest,part})=>({text:fields?.[digest]?.[part]}),()=>true)
    const {taskDestinations,calendarDestinations,rowDigest,sourceRevision,workDateIndex,calendarHistoryDays:history,acknowledgedSequence,...checkpoint}=header
    const {state}=checkedLaunchCheckpoint(checkpoint,key)
    if(acknowledgedSequence!==undefined && (!Number.isSafeInteger(acknowledgedSequence)||acknowledgedSequence<0))
      throw new Error('Invalid saved widget edit watermark.')
    if(!edits.coversWatermark(acknowledgedSequence))return {complete:false,code:'ARCHIVE_REQUIRED',writes:[]}
    // Widget setup can suggest the last known destinations. Opening Create
    // still checks the current account and its actual write access in the app.
    const saved=edits.apply({records,collections:checkpoint.state.collections,statuses:state.statuses,theme:state.theme,acknowledgedSequence:acknowledgedSequence||0})
    // The thin index has no locators. A collection-specific denial must hide
    // that entire family even if an acknowledged edit carries a private locator.
    const permitted=applyReadDenials({...saved,collections:saved.collections.map(({remote,...collection})=>collection)},input.readDenials,account.serverUrl)
    return {complete:true,accountKey:key,writes:[],...widgets(permitted,planner.metadata?.ready?planner:state)}
  }
  if (!archive) return {complete:false,code:'CACHE_MISSING',writes:[]}
  const previous = applyReadDenials(edits.apply(archive),input.readDenials,account.serverUrl)
  if(input.kind==='widgets')return {complete:true,accountKey:key,acknowledgedSequence:previous.acknowledgedSequence||0,count:previous.records.length,writes:[],...widgets(previous)}
  // Presentation cannot veto a validated source transaction. A widget-only
  // request above still reports its own failure, and native denial fences remain.
  const optionalWidgets=(saved,workspace=planner)=>{try{return widgets(saved,workspace)}catch{return {}}}
  if (input.denial) {
    const {code,collection} = input.denial
    if (!['AUTH','PERMISSION'].includes(code) || collection !== null && typeof collection !== 'string') throw new Error('Invalid background denial.')
    const selected=code==='AUTH'?['tasks','calendar','deck','notes','collectives']:input.kind==='dav'?['tasks','calendar']:[input.kind]
    const saved=applyReadDenials(previous,selected.map(source=>({source,code,collection:code==='AUTH'?null:collection})),account.serverUrl)
    const compact=compactSourceCache(saved,verifiedCompact),launch=launchCheckpoint({...planner,...saved},key,{readOnly:true})
    // Both read generations lose revoked content; drafts, planner and native-edit overlay stay untouched.
    await cache.save(key,compact);await cache.save(key,compact)
    await cache.save(launchKey(account),launch);await cache.save(launchKey(account),launch)
    return {complete:true,denied:true,accountKey:key,acknowledgedSequence:saved.acknowledgedSequence||0,count:saved.records.length,writes:[...writes].map(([path,text])=>({path,text})),...optionalWidgets(saved)}
  }
  const snapshot=input.kind==='notes'?{...input.snapshot,noteTagMembership:input.noteTagMembership??[]}:input.snapshot
  return publishSnapshot(snapshot,offerRecovery)

  async function publishSnapshot(snapshot, onMissing) {
    const result = await project({account:{...account,accountKey:key},previous,workspace:planner.workspace,sources:input.kind==='dav'?['tasks','calendar']:[input.kind],snapshot,now:input.now,makeId,reconcile:false,retainPreviousOnFailure:false,includeMissingDavHrefs:input.kind==='dav',calendarHistoryDays})
    if (!result.complete) {
      const missing=input.kind==='dav'?result.missingDavHrefs:undefined
      if(missing?.length && onMissing){
        const allowed=new Set(missing)
        let pending=true
        onMissing(resources=>{
          if(!pending)throw new Error('The previous calendar pass has ended.')
          pending=false
          if(!Array.isArray(resources)||resources.length>allowed.size)throw new Error('Invalid background calendar recovery.')
          const byHref=new Map((snapshot.resources||[]).map(resource=>[resource.href,resource]))
          for(const resource of resources){
            if(!allowed.delete(resource?.href))throw new Error('Unexpected background calendar resource.')
            byHref.set(resource.href,resource)
          }
          if(allowed.size)return {complete:false,code:'PROJECTION_INCOMPLETE',writes:[]}
          return publishSnapshot({...snapshot,resources:[...byHref.values()]})
        })
      }
      return {complete:false,code:'PROJECTION_INCOMPLETE',writes:[],...(missing?.length?{missingDavHrefs:missing}:{})}
    }
    // Replaying only changed bodies may return those rows after the reused
    // rows. Retain the saved order for surviving IDs and append new rows.
    const resolved = await metadata.reconcileRecords(result.records)
    const byId = new Map(resolved.records.map(row=>[row.id,row]))
    const records = []
    for(const previousRow of previous.records){
      const row=byId.get(previousRow.id)
      if(row){records.push(row);byId.delete(row.id)}
    }
    for(const row of byId.values())records.push(row)
    const reconciled = {...resolved,records}
    const saved = {...previous,records:reconciled.records,collections:result.collections,statuses:result.statuses,acknowledgedSequence:previous.acknowledgedSequence || 0}
    if(input.planNoteDetails && input.kind==='notes'){
      const {widgetSnapshots=[]}=widgets(saved,reconciled)
      const wanted=visibleWidgetNoteDetails(saved,input.widgetConfigs??[],widgetSnapshots)
      return {accountKey:key,complete:true,noteDetailIds:wanted.map(record=>String(record.fileId)).filter(id=>/^[1-9]\d{0,15}$/.test(id)),writes:[]}

    }
    if(input.kind==='dav'){
      saved.calendarHistoryDays=calendarHistoryDays
      if(result.davCheckpoint)saved.davCheckpoint=result.davCheckpoint
      else delete saved.davCheckpoint
    }
    // Native job evidence records successful refresh time independently. An
    // identical validated resource/checkpoint generation needs no archive
    // replacement or invalidation of the indexed first paint.
    let archiveParts
    if (!sameSourceArchive(archive,saved)) {
      const compact=compactSourceCache(saved,verifiedCompact)
      const segmented=Array.isArray(input.segmentedSlots)&&input.segmentedSlots.length===2&&input.segmentedSlots.every(value=>typeof value==='boolean')
      await cache.save(key,compact,segmented?{writeParts:async({slot,generation})=>{
        archiveParts=headlessArchiveParts(compact,generation,slot,input.segmentedSlots[1-slot]?verifiedCompact:undefined)
      }}:{})
      await cache.save(launchKey(account),launchCheckpoint({...reconciled,...saved},key,{readOnly:true}))
    }
    const presentation=optionalWidgets(saved,reconciled)
    const carry = writes.size && (!input.widgetConfigs?.length || presentation.widgetCatalog) &&
      reconciled.revision===planner.revision && preservesSibling(input,archive,saved)
    return {complete:true,accountKey:key,acknowledgedSequence:saved.acknowledgedSequence,count:saved.records.length,writes:[...writes].map(([path,text])=>({path,text})),...(archiveParts?{archiveParts}:{}),...(carry?{preservedSibling:true}:{}),...presentation}
  }
}
