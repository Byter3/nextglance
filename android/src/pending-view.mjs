import {nativeKey} from './native-edits.mjs'
import {durablePendingRow,isDurableDeletion} from './durable-edits.mjs'

// The public row intentionally carries no write authority. Only the presentation
// lookup falls back to its saved collection and ID when the private key is absent.
const displayKey=(record,aliases)=>JSON.stringify([record.source,record.collectionId,aliases?.[record.id]??record.id])

export function projectPendingView(state, rows, accountKey, {waitForCreateAlias = false} = {}) {
  const native=new Map(), display=new Map(), created=[], awaitingDavReceipt=new Map()
  const hiddenNative=new Set(),hiddenDisplay=new Set()
  const aliases=state.recordIdAliases
  let publishedIds,publishedNoteIds
  for(const row of rows) {
    if(!durablePendingRow(row))continue
    const {entry}=row
    if(entry.accountKey!==accountKey || !entry.collection || !entry.optimistic)continue
    const {source,id}=entry.collection
    if(state.statuses.some(status=>status.source===source&&(status.permissionDenied||status.revokedCollectionIds?.includes(id))))continue
    if(!entry.record){
      if(aliases?.[entry.optimistic.id])continue
      const confirmed=row.confirmedRecord??row.outcome?.record
      // Discovery can see a newly uploaded DAV resource before the Activity
      // adopts its durable receipt. Keep the pending display until its alias
      // and the verified record can replace it together. A review exposes the
      // server copy independently for comparison.
      const davCreate = entry.operation==='createTask' && source==='tasks' || entry.operation==='createEvent' && source==='calendar'
      if(waitForCreateAlias && row.status!=='review' && entry.href && davCreate){
        awaitingDavReceipt.set(entry.href,{source,collectionId:id,uid:source==='tasks'?entry.id:'nextspace-'+entry.id})
      }else if(confirmed?.source===source){
        publishedIds??=new Set(state.records.map(record=>record.id))
        if(publishedIds.has(confirmed.id))continue
        if(confirmed.fileId){
          publishedNoteIds??=new Set(state.records.filter(record=>record.source==='notes').map(record=>record.fileId))
          if(publishedNoteIds.has(confirmed.fileId))continue
        }
      }
      created.push(entry.optimistic)
    }else if(row.status!=='review' && isDurableDeletion(entry.operation)){
      hiddenNative.add(nativeKey(entry.record))
      hiddenDisplay.add(displayKey(entry.record,aliases))
    }else if(row.status!=='review'){
      const key=nativeKey(entry.record), projection=displayKey(entry.record,aliases)
      const patch={...native.get(key),...entry.optimistic}
      native.set(key,patch)
      display.set(projection,patch)
    }
  }
  const records=native.size?state.records.map(record=>{
    const patch=record.identity?.key?native.get(nativeKey(record)):display.get(displayKey(record,aliases))
    return patch?{...record,...patch}:record
  }):state.records
  const visible=awaitingDavReceipt.size||hiddenNative.size?records.filter(record=>{
    if(record.identity?.key?hiddenNative.has(nativeKey(record)):hiddenDisplay.has(displayKey(record,aliases)))return false
    const expected=awaitingDavReceipt.get(record.remote?.href)
    return !expected||expected.source!==record.source||expected.collectionId!==record.collectionId||expected.uid!==record.remote?.uid
  }):records
  return created.length?[...visible,...created]:visible
}
