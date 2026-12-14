import {isDeepStrictEqual as equal} from 'node:util'
import {widgetAppearance} from '@nextspace/core/theme-cache.mjs'
import {isClosed} from '@nextspace/core/planner.mjs'

// Host snapshots are immutable copies. Diff them once per store publication,
// before sending any large snapshot to the worker or waking a window.
export function floatingChanges(previous,next) {
  if (!previous || previous===next) return null
  const statusContent=state=>state.statuses.map(({source,state:status,permissionDenied,revokedCollectionIds})=>({source,status,permissionDenied,revokedCollectionIds}))
  const pending=state=>state.pendingNativeEdits?.filter(row=>row.checklistCardId)??[]
  const planner=({updatedAt,...content})=>content
  if (previous.priorityUrgencyHours!==next.priorityUrgencyHours || (previous.workspace!==next.workspace && !equal(planner(previous.workspace),planner(next.workspace))) || !equal(previous.collections,next.collections) ||
      !equal(previous.recordIdAliases,next.recordIdAliases) || !equal(pending(previous),pending(next)) || !equal(previous.queuedNativeOperations,next.queuedNativeOperations) ||
      !equal(statusContent(previous),statusContent(next)) || !equal(previous.connection,next.connection) ||
      !equal(widgetAppearance(previous),widgetAppearance(next))) return null
  const sameOrder=previous.records===next.records || previous.records.length===next.records.length && next.records.every((row,i)=>previous.records[i].id===row.id)
  const byId=sameOrder ? null : new Map(previous.records.map(row=>[row.id,row]))
  const ids=new Set(), sources=new Set(), noteFolders=new Set(), collectionIds=new Set()
  const rows=[]
  let structure=false, completionChanged=false
  if(previous.records!==next.records)for (const [position,row] of next.records.entries()) {
    const old=sameOrder ? previous.records[position] : byId.get(row.id)
    if ((old!==row && !equal(old,row)) || previous.records[position]?.id!==row.id) {
      if(sameOrder && rows.length<=256)rows.push([position,row])
      ids.add(row.id);sources.add(row.source)
      collectionIds.add(row.collectionId)
      if (old && isClosed(old)!==isClosed(row)) completionChanged=true
      if (row.source==='notes')noteFolders.add(row.collectionId)
      if (old?.source==='notes')noteFolders.add(old.collectionId)
      if (!old || old.source!==row.source || old.collectionId!==row.collectionId ||
          !equal(old.identity,row.identity) || (row.source!=='notes' && (!equal(old.tags,row.tags) || !equal(old.tagDetails,row.tagDetails))) || !equal(old.attachmentFileIds,row.attachmentFileIds) ||
          !equal(old.fileId,row.fileId) || !equal(old.nativeDependencies,row.nativeDependencies) ||
          !equal(old.nativeDependents,row.nativeDependents) || !equal(old.nativeRelatedIds,row.nativeRelatedIds)) structure=true
    }
    byId?.delete(row.id)
  }
  if(byId)for(const old of byId.values()){ids.add(old.id);sources.add(old.source);if(old.source==='notes')noteFolders.add(old.collectionId);structure=true}
  const isolatedEvents=sources.size===1 && sources.has('calendar') && !next.workspace.relations.some(edge=>ids.has(edge.fromId)||ids.has(edge.toId))
  // A denial can change readable()'s positions. Never apply a positional
  // patch there, after an order change, or for a large bulk refresh.
  const delta=sameOrder && rows.length<=256 && !next.statuses.some(status=>status.permissionDenied || status.revokedCollectionIds?.length)
    ? {length:next.records.length,rows,reuseMetadata:true} : undefined
  return {ids,sources,noteFolders,collectionIds,structure,completionChanged,isolatedEvents,delta}
}

export function floatingNeedsContent(change,child,page) {
  if (!change || !child.data) return true
  if (child.item) {
    const record=child.data.record
    if (change.ids.has(child.recordId)) return true
    if (record?.kind!=='card') return false
    const dependencies=record.dependencies||[]
    // Completing a sibling prerequisite can make this card the final blocker.
    return change.structure || (change.completionChanged && dependencies.some(item=>!item.incoming)) ||
      [...record.subtasks,...dependencies].some(item=>change.ids.has(item.id))
  }
  if (change.structure) return true
  const config=child.data.config
  if(config?.sourceMode==='selected' && !config.collectionIds.some(id=>change.collectionIds.has(id)))return false
  if (page==='notes') {
    if(child.data.view?.rows.some(row=>row.attachmentIds?.some(id=>change.ids.has(id))))return true
    if (!change.sources.has('notes'))return false
    if (config?.noteId)return change.ids.has(config.noteId)
    if (config?.sourceMode==='selected')return config.collectionIds.some(id=>change.noteFolders.has(id))
    return true
  }
  if (change.isolatedEvents && child.data.config?.kinds && !child.data.config.kinds.includes('event'))return false
  return ['tasks','deck','calendar'].some(source=>change.sources.has(source))
}

export function floatingFreshness(snapshot,view) {
  if (!view.verifiedSources) return null
  const stamps=view.verifiedSources.map(source=>snapshot.statuses.find(row=>row.source===source)?.lastSyncedAt)
  const sourceVerifiedAt=stamps.length && stamps.every(value=>typeof value==='string' && Number.isFinite(Date.parse(value))) ? stamps.sort()[0] : undefined
  return {sourceVerifiedAt,metadataVerifiedAt:snapshot.deviceSync?.plannerVerifiedAt||snapshot.storage?.lastSyncedAt}
}
