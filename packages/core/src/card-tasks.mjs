import {cardChecklistRows, normalizeTaskLabel} from './board-checklist.mjs'
import {allRelations,canAddRelation} from './planner.mjs'
import {setSubtaskParent, subtaskRelations} from './subtasks.mjs'
import {normalizeCalDavTags} from './caldav-tags.mjs'
import {sha256} from './digest.mjs'

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
const clone=value=>structuredClone(value)
export {normalizeTaskLabel}
export function taskCreationOptions(input){
  const result={}
  if(input.requestId!==undefined){if(typeof input.requestId!=='string'||!UUID.test(input.requestId))throw new Error('Choose a valid task creation request.');result.requestId=input.requestId.toLowerCase()}
  if(input.completed!==undefined){if(typeof input.completed!=='boolean')throw new Error('Task completion must be true or false.');result.completed=input.completed}
  if(input.tags!==undefined)result.tags=normalizeCalDavTags(input.tags)
  return result
}
async function checklistDigest(value){
  const subtle=globalThis.crypto?.subtle
  if(!subtle)return sha256(value)
  const digest=new Uint8Array(await subtle.digest('SHA-256',new TextEncoder().encode(value)))
  return [...digest].map(byte=>byte.toString(16).padStart(2,'0')).join('')
}
export async function cardTaskRequestId(nativeKey,key){
  const value=await checklistDigest(JSON.stringify(['nextglance-card-task-v1',nativeKey,key]))
  const chars=value.slice(0,32).split('');chars[12]='8';chars[16]=((parseInt(chars[16],16)&3)|8).toString(16)
  const text=chars.join('');return `${text.slice(0,8)}-${text.slice(8,12)}-${text.slice(12,16)}-${text.slice(16,20)}-${text.slice(20)}`
}
function identity(workspace,record){return workspace.identities?.find(entry=>entry.id===record.id&&entry.source===record.source)?.key||record.identity?.key}
function receipts(workspace,id){return workspace.properties?.[id]?.cardTasks||{}}
export function readCardTaskEntry(workspace,id,key){
  const manual=workspace.properties?.[id]?.manualSubtasks?.[key]
  if(manual)return {key,...manual,subtask:true}
  const receipt=receipts(workspace,id)[key]
  if(!receipt)return undefined
  const tags=workspace.properties?.[id]?.cardTaskCategories?.[key]
  const subtask=workspace.properties[id].checklistSubtasks?.[key]===true
  return {key,receipt,...(tags!==undefined?{tags}:{}),...(subtask?{subtask:true}:{})}
}
function validDate(value){
  if(typeof value!=='string'||value.length>80||!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))?$/.test(value)||!Number.isFinite(Date.parse(value)))return false
  const [year,month,day]=value.slice(0,10).split('-').map(Number),date=new Date(0);date.setUTCFullYear(year,month-1,day)
  const time=value.includes('T')?value.slice(11).match(/^(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|([+-])(\d{2}):(\d{2}))$/):null
  return date.getUTCFullYear()===year&&date.getUTCMonth()===month-1&&date.getUTCDate()===day&&(!time||+time[1]<24&&+time[2]<60&&+(time[3]||0)<60&&+(time[6]||0)<24&&+(time[7]||0)<60)
}
export function validateCardTaskReceipts(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length>200)throw new Error('A card supports at most 200 task creation receipts.')
  for(const [key,r]of Object.entries(value)){
    if(!/^(checklist-[a-f0-9]{64}|manual-[a-f0-9-]{36})$/.test(key)||!r||r.version!==1||Object.keys(r).some(k=>!['version','requestId','collectionId','title','description','completed','start','due','checklist','taskIdentityKey'].includes(k)))throw new Error('Invalid card task receipt.')
    taskCreationOptions(r)
    if(key.startsWith('manual-')&&(!UUID.test(key.slice(7))||key.slice(7)!==r.requestId||r.checklist!==undefined)||key.startsWith('checklist-')&&(!r.checklist||typeof r.checklist!=='object'||Array.isArray(r.checklist)))throw new Error('Invalid card task request identity.')
    if(!UUID.test(r.requestId)||typeof r.collectionId!=='string'||!r.collectionId||r.collectionId.length>2048||typeof r.title!=='string'||!r.title.trim()||r.title!==r.title.trim()||r.title.length>500||typeof r.description!=='string'||r.description.length>20000||typeof r.completed!=='boolean')throw new Error('Invalid card task draft.')
    for(const field of ['start','due'])if(r[field]!==undefined&&!validDate(r[field]))throw new Error('Invalid card task date.')
    if(r.start&&r.due&&(Date.parse(r.due)<=Date.parse(r.start)||/^\d{4}-\d{2}-\d{2}$/.test(r.start)!==/^\d{4}-\d{2}-\d{2}$/.test(r.due)))throw new Error('Choose a due date after the task starts, with matching date types.')
    if(r.checklist&&(!key.startsWith('checklist-')||Object.keys(r.checklist).some(k=>!['text','occurrence'].includes(k))||typeof r.checklist.text!=='string'||!r.checklist.text||r.checklist.text!==normalizeTaskLabel(r.checklist.text)||r.checklist.text.length>500||!Number.isInteger(r.checklist.occurrence)||r.checklist.occurrence<1||r.checklist.occurrence>200))throw new Error('Invalid checklist receipt.')
    if(r.taskIdentityKey!==undefined&&(typeof r.taskIdentityKey!=='string'||!r.taskIdentityKey||r.taskIdentityKey.length>4096))throw new Error('Invalid created task identity.')
  }
  return value
}

export function validateCardTaskCategories(value,receiptMap){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length>200)throw new Error('Invalid card task categories.')
  for(const [key,tags]of Object.entries(value)){
    if(!receiptMap||!Object.hasOwn(receiptMap,key)||!Array.isArray(tags))throw new Error('Card task categories require a saved task receipt.')
    const normalized=normalizeCalDavTags(tags)
    if(normalized.length!==tags.length||normalized.some((name,index)=>name!==tags[index]))throw new Error('Invalid saved card task categories.')
  }
  return value
}
export function createCardTaskLookup(workspace, records, relations = allRelations(workspace,records)) {
  const identities = new Map()
  for (const value of workspace.identities ?? []) if (value.source === 'tasks' && !identities.has(value.id)) identities.set(value.id,value.key)
  const tasks = new Map(), byIdentity = new Set(), neighbors = new Map()
  for (const record of records) if (record.kind === 'task') {
    const key = identities.get(record.id) || record.identity?.key
    tasks.set(record.id,{record,key})
    if (key && record.source === 'tasks') byIdentity.add(key)
  }
  for (const edge of relations) if (edge.type === 'depends_on' || edge.type === 'subtask_of') {
    if (edge.type === 'subtask_of' && tasks.has(edge.fromId)) tasks.get(edge.fromId).parentId = edge.toId
    for (const [id,target] of [[edge.fromId,edge.toId],[edge.toId,edge.fromId]]) {
      const list = neighbors.get(id) ?? new Set()
      if (tasks.has(target)) list.add(target)
      neighbors.set(id,list)
    }
  }
  return {tasks,byIdentity,neighbors}
}

export async function checklistTaskCandidates({card,workspace,records,relations,pendingEdits=[],lookup=createCardTaskLookup(workspace,records,relations)}){
  const source=cardChecklistRows(card),seen=new Map(),counts=new Map()
  const queued=new Map(pendingEdits.filter(edit=>edit.checklistCardId===card.id).map(edit=>[edit.checklistKey,edit]))
  for(const row of source) counts.set(row.normalized,(counts.get(row.normalized)||0)+1)
  const linked=new Map()
  for (const id of lookup.neighbors.get(card.id) ?? []) {
    const task=lookup.tasks.get(id), label=normalizeTaskLabel(task.record.title)
    const matches=linked.get(label) ?? []
    matches.push(task);linked.set(label,matches)
  }
  return Promise.all(source.map(async row=>{
    const title=row.label.trim(),text=row.normalized,occurrence=(seen.get(text)||0)+1;seen.set(text,occurrence)
    const key=`checklist-${await checklistDigest(JSON.stringify([text,occurrence]))}`,receipt=receipts(workspace,card.id)[key]
    const base={key,title,text,occurrence,completed:row.checked,state:'new'}
    if(!text||title.length>500||text.length>500||source.length>200)return {...base,state:'invalid',message:'Use 1–500 characters per title and at most 200 checklist rows.'}
    if (receipt?.taskIdentityKey) {
      const found = lookup.byIdentity.has(receipt.taskIdentityKey)
      const message = found ? 'Task already created. Reusing it preserves its current links.' : 'Task already created but not loaded. Refresh Tasks; it will not be recreated.'
      return {...base,state:found?'existing':'unavailable',taskIdentityKey:receipt.taskIdentityKey,message}
    }
    const pending=queued.get(key)
    if(pending)return {...base,state:'pending',message:pending.status==='review'?'Review this request under edits saved on this device.':'Saved on this device. Waiting for Nextcloud confirmation.'}
    if(receipt)return {...base,message:workspace.properties[card.id].checklistSubtasks?.[key]?'Resume creating this subtask.':'Resume creating the prerequisite this card waits for.'}
    const matches=linked.get(text) ?? []
    if(matches.length>1||matches.length&&counts.get(text)>1)return {...base,state:'ambiguous',message:'Several checklist rows or linked tasks have this name. Link and review them individually.'}
    if (matches.length === 1 && matches[0].key) {
      const task = matches[0]
      if ((task.parentId && task.parentId !== card.id) || workspace.properties?.[task.record.id]?.subtaskParentKey === null) {
        return {...base,state:'unavailable',message:'This task has a saved parent choice. Use Links to change its parent.'}
      }
      const message = task.parentId === card.id ? 'Already a subtask of this card.' : 'Select to add this existing task as a subtask and keep its dependency.'
      return {...base,state:'existing',taskIdentityKey:task.key,message}
    }
    return base
  }))
}
export async function prepareCardTask({card,workspace,collectionId,title,description='',start,due,tags,completed=false,candidate,requestId,subtask=false}){
  if(card?.kind!=='card'||card.source!=='deck')throw new Error('Choose an available Deck card.')
  const nativeKey=identity(workspace,card);if(!nativeKey)throw new Error('Refresh this card before creating its tasks.')
  if(candidate&&['invalid','ambiguous','unavailable','pending'].includes(candidate.state))throw new Error(candidate.message||'Review this checklist row first.')
  const key=candidate?.key||`manual-${requestId||globalThis.crypto.randomUUID()}`
  const existing=readCardTaskEntry(workspace,card.id,key)
  if(existing){
    validateCardTaskReceipts({[key]:existing.receipt})
    if(existing.tags!==undefined)validateCardTaskCategories({[key]:existing.tags},{[key]:existing.receipt})
    return clone(existing)
  }
  const receipt={version:1,requestId:candidate?await cardTaskRequestId(nativeKey,key):key.slice(7),collectionId,title:String(title??candidate?.title??'').trim(),description,completed:candidate?.completed??completed,...(start?{start}:{}),...(due?{due}:{}),...(candidate?{checklist:{text:candidate.text,occurrence:candidate.occurrence}}:{}),...(candidate?.taskIdentityKey?{taskIdentityKey:candidate.taskIdentityKey}:{})}
  const names=candidate?.taskIdentityKey?undefined:normalizeCalDavTags(tags)
  validateCardTaskReceipts({[key]:receipt})
  return {key,receipt,...(names!==undefined?{tags:names}:{}),...(candidate||subtask?{subtask:true}:{})}
}
function canonical(value){return value&&typeof value==='object'?Array.isArray(value)?value.map(canonical):Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value}
export function sameCardTaskReservation(a,b){
  if(a.receipt.taskIdentityKey&&b.receipt.taskIdentityKey&&a.receipt.taskIdentityKey!==b.receipt.taskIdentityKey)return false
  const draft=({receipt:{taskIdentityKey,...receipt},tags,subtask})=>[canonical(receipt),tags,subtask===true]
  return JSON.stringify(draft(a))===JSON.stringify(draft(b))
}
function account(state){return JSON.stringify([state.connection?.serverUrl,state.connection?.username])}

export function canQueueCardChecklist(state,implemented){
  const connection=state?.connection
  if(!implemented||connection?.authorizationMethod!=='direct'||!connection.serverUrl||!connection.username||
    connection.reconnectRequired||connection.recoveryOnly||!state.metadata?.ready||state.storage?.syncStatus==='conflict'||
    !state.queuedNativeOperations?.includes('createTask'))return false
  return true
}

/** Completed receipts are fulfilled, including after deliberately unlinking one.
 * A first-time match to an external task still needs the foreground reservation. */
export function outstandingChecklistCreates(state,cardId,entries){
  if(!entries.length)return null
  const remaining=[]
  let available
  for(const entry of entries){
    if(!entry.receipt.checklist)return null
    const saved=readCardTaskEntry(state.workspace,cardId,entry.key)
    if(saved&&!sameCardTaskReservation(saved,entry))return null
    const taskKey=saved?.receipt.taskIdentityKey
    if(!taskKey){
      if(entry.receipt.taskIdentityKey)return null
      remaining.push(entry)
      continue
    }
    available??=createCardTaskLookup(state.workspace,state.records,[]).byIdentity
    if(!available.has(taskKey))return null
  }
  return remaining
}

export async function prepareCardTaskBatch(state,cardId,entries,expectedAccount){
  if(expectedAccount&&(!expectedAccount.serverUrl||!expectedAccount.username||account(state)!==JSON.stringify([expectedAccount.serverUrl,expectedAccount.username])))throw new Error('The connected account changed. Reopen this card before retrying.')
  if(!Array.isArray(entries)||!entries.length||entries.length>200||new Set(entries.map(e=>e?.key)).size!==entries.length)throw new Error('Choose 1–200 different task rows.')
  const card=state.records.find(item=>item.id===cardId&&item.kind==='card'&&item.source==='deck')
  const cardKey=card&&identity(state.workspace,card)
  if(!cardKey)throw new Error('Refresh this card before creating tasks.')
  for(const {key,receipt,tags,subtask} of entries){
    validateCardTaskReceipts({[key]:receipt})
    if(subtask!==undefined && subtask!==true)throw new Error('Invalid subtask request.')
    if(tags!==undefined)validateCardTaskCategories({[key]:tags},{[key]:receipt})
  }
  await Promise.all(entries.map(async ({key,receipt})=>{
    if(!receipt.checklist)return
    const {text,occurrence}=receipt.checklist
    const [digest,requestId]=await Promise.all([checklistDigest(JSON.stringify([text,occurrence])),cardTaskRequestId(cardKey,key)])
    if(key!==`checklist-${digest}`||receipt.requestId!==requestId)throw new Error('This checklist request identity is invalid. Reopen the checklist before retrying.')
  }))
  const original=state.workspace
  const properties={...original.properties[cardId]}
  const reserved={...properties.cardTasks}
  const categories={...properties.cardTaskCategories}
  const checklistSubtasks={...properties.checklistSubtasks}
  let added=0
  const frozen=entries.map(entry=>{
    const existing=readCardTaskEntry(original,cardId,entry.key)
    if(existing){
      if(!sameCardTaskReservation(existing,entry))throw new Error('This task request changed on another device. Refresh and use its saved details.')
      return clone(existing)
    }
    if(entry.subtask && !entry.receipt.checklist && entry.receipt.taskIdentityKey)throw new Error('A new subtask request cannot identify an existing task.')
    const saved=clone(entry)
    if(saved.subtask && !saved.receipt.checklist){
      properties.manualSubtasks={...properties.manualSubtasks,[saved.key]:{receipt:saved.receipt,...(saved.tags!==undefined?{tags:saved.tags}:{})}}
    }else{
      reserved[saved.key]=saved.receipt
      if(saved.subtask)checklistSubtasks[saved.key]=true
      if(saved.tags!==undefined)categories[saved.key]=saved.tags
    }
    added++
    return saved
  })
  validateCardTaskReceipts(reserved)
  if(Object.keys(reserved).length)properties.cardTasks=reserved
  if(Object.keys(checklistSubtasks).length)properties.checklistSubtasks=checklistSubtasks
  if(properties.cardTaskCategories||Object.keys(categories).length)properties.cardTaskCategories=validateCardTaskCategories(categories,reserved)
  const workspace=added?{...original,properties:{...original.properties,[cardId]:properties}}:original
  const firstTimeMatches = frozen.filter(entry => entry.receipt.checklist && entry.subtask && entry.receipt.taskIdentityKey && !original.properties[cardId]?.cardTasks?.[entry.key])
  if (firstTimeMatches.length) {
    const lookup = createCardTaskLookup(workspace,state.records,subtaskRelations(workspace,state.records))
    const childKeys = new Set([...lookup.tasks.values()].filter(task => task.parentId === cardId).map(task => task.key))
    if (firstTimeMatches.some(entry => !childKeys.has(entry.receipt.taskIdentityKey))) {
      throw new Error('This task’s parent changed. Review its parent in Dependencies before reusing it.')
    }
  }
  return {workspace,cardId,cardKey,entries:frozen,added}
}

export function completeCardTaskReceipt(workspace,records,cardId,entry,task){
  const saved=readCardTaskEntry(workspace,cardId,entry.key)
  if(!saved||!sameCardTaskReservation(saved,entry))throw new Error('Task created, but its saved link request changed. Refresh and review the task.')
  const loaded=task&&records.find(item=>item.id===task.id&&item.source==='tasks'&&item.kind==='task')
  const taskKey=loaded&&identity(workspace,loaded)
  if(!taskKey)throw new Error('Task creation could not be verified. Retry the saved request; do not create another task.')
  if(saved.receipt.taskIdentityKey){
    if(saved.receipt.taskIdentityKey!==taskKey)throw new Error('This request already identifies a different native task. Refresh and review the task.')
    // A completed receipt survives an explicit unlink. Replaying it must preserve that choice.
    return {workspace,linked:false}
  }
  const relations=saved.subtask?[]:allRelations(workspace,records)
  const linked=saved.subtask || !relations.some(edge=>edge.type==='depends_on'&&edge.fromId===cardId&&edge.toId===loaded.id)
  let updatedRelations=workspace.relations
  if(linked && !saved.subtask){
    const check=canAddRelation(relations,cardId,loaded.id,'depends_on',records)
    if(!check.ok)throw new Error(check.message)
    updatedRelations=[...updatedRelations,{id:`card-task-${saved.receipt.requestId}`,type:'depends_on',fromId:cardId,toId:loaded.id}]
  }
  if(saved.subtask && !saved.receipt.checklist){
    const parent=workspace.properties[loaded.id]
    const card=records.find(record=>record.id===cardId)
    if(!card || (parent && Object.hasOwn(parent,'subtaskParentKey') && parent.subtaskParentKey!==identity(workspace,card)))throw new Error('The task’s parent changed. Review it before completing the request.')
    const withParent=setSubtaskParent(workspace,records,loaded.id,cardId)
    const properties=withParent.properties[cardId]
    const manualSubtasks={...properties.manualSubtasks,[entry.key]:{...properties.manualSubtasks[entry.key],receipt:{...saved.receipt,taskIdentityKey:taskKey}}}
    return {workspace:{...withParent,properties:{...withParent.properties,[cardId]:{...properties,manualSubtasks}}},linked:true}
  }
  const properties=workspace.properties[cardId]
  const cardTasks={...properties.cardTasks,[entry.key]:{...saved.receipt,taskIdentityKey:taskKey}}
  return {workspace:{...workspace,relations:updatedRelations,properties:{...workspace.properties,[cardId]:{...properties,cardTasks}}},linked}
}

/** All effects are injected. Cloud reservations precede native writes; native IDs survive uncertain responses. */
export async function createCardTasks({api,cardId,entries,deferLinkSync=false,onState=()=>{},onProgress=()=>{},onLocalReservation}){
  let state=await api.getState()
  const owner=account(state)
  const {serverUrl,username}=state.connection||{},expectedAccount=(deferLinkSync||onLocalReservation)&&serverUrl&&username?{serverUrl,username}:undefined
  if(!state.connection?.connected)throw new Error('Connect to Nextcloud before creating tasks.')
  if((deferLinkSync||onLocalReservation)&&!expectedAccount)throw new Error('Reconnect to Nextcloud before creating tasks.')
  const {cardKey,workspace,added}=await prepareCardTaskBatch(state,cardId,entries,expectedAccount)
  function accept(next,publish=false){if(!next.connection?.connected||account(next)!==owner)throw new Error('The connected account changed. Reopen this card before retrying.');state=next;if(publish)onState(next);return next}
  async function fresh(){return accept(await api.getState())}
  async function synced(){const next=accept(await api.syncWorkspace(expectedAccount),true);if(next.storage.syncStatus!=='synced')throw new Error(next.storage.message||'Planner data is not synced. Retry before creating tasks.');return next}
  function currentCard(){const item=state.records.find(record=>record.kind==='card'&&identity(state.workspace,record)===cardKey);if(!item)throw new Error('The card is no longer available. Refresh before retrying.');return item}
  async function save(workspace,synchronize=true){
    const saved=await api.saveWorkspace(workspace,state.revision,expectedAccount,!synchronize&&deferLinkSync?{coalesceLaunch:true}:undefined)
    if(synchronize)await synced()
    else if(deferLinkSync||onLocalReservation)accept({...state,...saved})
    else await fresh()
  }
  onProgress({completed:0,total:entries.length,title:'',phase:'reserve'})
  if(onLocalReservation){
    if(added) await save(workspace,false)
    onLocalReservation(state)
    await synced()
  }else if(added)await save(workspace)
  else await synced()
  let created=0,reused=0,linked=0,linksSaved=0,publicationAttempted=false
  try{
    for(let index=0;index<entries.length;index++){
      if(index>0)await fresh()
      cardId=currentCard().id
      const entry=entries[index],confirmed=readCardTaskEntry(state.workspace,cardId,entry.key)
      if(!confirmed||!sameCardTaskReservation(confirmed,entry))throw new Error('The saved task request changed. Refresh before retrying.')
      const {receipt,tags}=confirmed
      onProgress({completed:index,total:entries.length,title:receipt.title,phase:'create'})
      if(receipt.taskIdentityKey){if(!state.records.some(item=>item.kind==='task'&&identity(state.workspace,item)===receipt.taskIdentityKey))throw new Error('This task was already created but is not loaded. Refresh Tasks and review it; it will not be recreated.');reused++;continue}
      const collection=state.collections.find(c=>c.id===receipt.collectionId&&c.source==='tasks'&&!c.readonly)
      if(!collection)throw new Error('The saved task list is unavailable or read-only. Restore access before retrying.')
      const {title,description,start,due,completed,requestId}=receipt
      const next=await api.createTask({collectionId:collection.id,title,description,...(start?{start}:{}),...(due?{due}:{}),...(tags!==undefined?{tags:[...tags]}:{}),...(expectedAccount?{expectedAccount}:{}),completed,requestId});accept(next)
      const task=state.records.find(record=>record.id===next.createdRecordId&&record.kind==='task')
      cardId=currentCard().id
      const completion=completeCardTaskReceipt(state.workspace,state.records,cardId,confirmed,task)
      created++
      if(completion.linked)linked++
      if(completion.workspace!==state.workspace){
        await save(completion.workspace,false)
        linksSaved++
      }
    }
    if(linksSaved&&!deferLinkSync){
      onProgress({completed:entries.length,total:entries.length,title:'',phase:'publish'})
      publicationAttempted=true
      await synced()
    }
  }catch(error){
    // Earlier rows are already durable. Publish their identities/links before
    // reporting a later failure on a host that requires a foreground sync.
    if(linksSaved&&!deferLinkSync&&!publicationAttempted)try{await synced()}catch{/* Keep the saved links for normal sync. */}
    const pending=Boolean(linksSaved&&state.storage.syncStatus!=='synced')
    if(linksSaved)onState(state)
    throw new Error(`${error.message}${created?` ${created} task(s) were created or recovered; ${pending?'their planner links are pending. ':''}retry will reuse their saved requests.`:''}`,{cause:error})
  }
  return {state,created,reused,linked,linksPending:Boolean(linksSaved&&state.storage.syncStatus!=='synced')}
}

export function pendingManualCardTaskEntries(workspace, cardId) {
  const properties=workspace.properties?.[cardId]
  const keys=[...Object.keys(properties?.cardTasks||{}),...Object.keys(properties?.manualSubtasks||{})]
  return keys.filter(key=>key.startsWith('manual-')).map(key=>readCardTaskEntry(workspace,cardId,key)).filter(entry=>!entry.receipt.taskIdentityKey)
}

/** Journal and planner receipts represent the same checklist row during publication. */
export function pendingCardTaskPreviews(workspace, pendingEdits = []) {
  const pending = new Map()
  for (const [cardId, properties] of Object.entries(workspace.properties ?? {})) {
    const rows = Object.entries(properties.cardTasks ?? {}).flatMap(([key,receipt]) => receipt.taskIdentityKey ? [] : [{key,title:receipt.title}])
    for(const [key,{receipt}] of Object.entries(properties.manualSubtasks||{}))if(!receipt.taskIdentityKey)rows.push({key,title:receipt.title})
    if (rows.length) pending.set(cardId,rows)
  }
  for(const {checklistCardId:cardId,checklistKey:key,title,status} of pendingEdits){
    if(!cardId||!key||!title||receipts(workspace,cardId)[key]?.taskIdentityKey)continue
    const rows=pending.get(cardId)??[]
    const existing=rows.find(row=>row.key===key)
    if(existing){
      if(status==='review')existing.review=true
    }else{
      rows.push({key,title,...(status==='review'?{review:true}:{})})
      pending.set(cardId,rows)
    }
  }
  return pending
}
