import {isDeepStrictEqual as equal} from 'node:util'
import {widgetAppearance} from '@nextspace/core/theme-cache.mjs'

// Host snapshots are immutable copies. Diff them once per store publication,
// before sending any large snapshot to the worker or waking a window.
export function floatingChanges(previous,next) {
  if (!previous || previous===next) return null
  const statusContent=state=>state.statuses.map(({lastSyncedAt,...status})=>status)
  if (!equal(previous.workspace,next.workspace) || !equal(previous.collections,next.collections) ||
      !equal(previous.recordIdAliases,next.recordIdAliases) || !equal(previous.pendingNativeEdits,next.pendingNativeEdits) ||
      !equal(statusContent(previous),statusContent(next)) || !equal(previous.connection,next.connection) ||
      !equal(widgetAppearance(previous),widgetAppearance(next))) return null
  const byId=new Map(previous.records.map(row=>[row.id,row]))
  const ids=new Set(), sources=new Set(), noteFolders=new Set()
  let structure=false
  for (const [position,row] of next.records.entries()) {
    const old=byId.get(row.id)
    if (!equal(old,row) || previous.records[position]?.id!==row.id) {
      ids.add(row.id);sources.add(row.source)
      if (row.source==='notes')noteFolders.add(row.collectionId)
      if (old?.source==='notes')noteFolders.add(old.collectionId)
      if (!old || old.source!==row.source || old.collectionId!==row.collectionId ||
          !equal(old.identity,row.identity) || (row.source!=='notes' && !equal(old.tags,row.tags)) || !equal(old.attachmentFileIds,row.attachmentFileIds) ||
          !equal(old.fileId,row.fileId) || !equal(old.nativeDependencies,row.nativeDependencies) ||
          !equal(old.nativeDependents,row.nativeDependents) || !equal(old.nativeRelatedIds,row.nativeRelatedIds)) structure=true
    }
    byId.delete(row.id)
  }
  for(const old of byId.values()){ids.add(old.id);sources.add(old.source);if(old.source==='notes')noteFolders.add(old.collectionId);structure=true}
  return {ids,sources,noteFolders,structure}
}

export function floatingNeedsContent(change,child,page) {
  if (!change || !child.data) return true
  if (child.item) {
    const record=child.data.record
    if (change.ids.has(child.recordId)) return true
    if (record?.kind!=='card') return false
    return change.structure || [...record.subtasks,...(record.dependencies||[])].some(item=>change.ids.has(item.id))
  }
  if (change.structure) return true
  if (page==='notes') {
    const config=child.data.config
    if(child.data.view?.rows.some(row=>row.attachmentIds?.some(id=>change.ids.has(id))))return true
    if (!change.sources.has('notes'))return false
    if (config?.noteId)return change.ids.has(config.noteId)
    if (config?.sourceMode==='selected')return config.collectionIds.some(id=>change.noteFolders.has(id))
    return true
  }
  return ['tasks','deck','calendar'].some(source=>change.sources.has(source))
}

export function floatingFreshness(snapshot,view) {
  if (!view.verifiedSources) return null
  const stamps=view.verifiedSources.map(source=>snapshot.statuses.find(row=>row.source===source)?.lastSyncedAt)
  const sourceVerifiedAt=stamps.length && stamps.every(value=>typeof value==='string' && Number.isFinite(Date.parse(value))) ? stamps.sort()[0] : undefined
  return {sourceVerifiedAt,metadataVerifiedAt:snapshot.deviceSync?.plannerVerifiedAt||snapshot.storage?.lastSyncedAt}
}
