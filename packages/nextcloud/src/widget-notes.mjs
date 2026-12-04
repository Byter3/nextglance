import {projectWidgets, projectFloatingWindows} from '@nextspace/core/widgets.mjs'
import {noteExcerpt} from '@nextspace/core/notes-view.mjs'
import {organizationTagKey} from '@nextspace/core/organization-tags.mjs'

const isNote = row => row?.kind === 'note' && row.source === 'notes'
const fileId = row => String(row?.fileId ?? row?.remote?.nativeId ?? '')
const validId = value => typeof value === 'string' && /^[1-9]\d{0,15}$/.test(value)

/** Update only the selected Files tags. A filter proof establishes membership,
 * not permission to assign a tag, and cannot remove unrelated assignments. */
export function applyWidgetNoteMembership(records, membership = []) {
  if (!Array.isArray(membership)) throw new TypeError('Invalid Notes tag membership list.')
  if (!membership.length) return records
  const proofs = new Map()
  for (const proof of membership) {
    const key = organizationTagKey(proof?.title)
    if (!key || proofs.has(key) || !(proof.id === null || validId(proof.id)) ||
        !Array.isArray(proof.fileIds) || !proof.fileIds.every(validId) || proof.id === null && proof.fileIds.length) throw new TypeError('Invalid Notes tag membership proof.')
    proofs.set(key, {...proof, files:new Set(proof.fileIds)})
  }
  return records.map(row => {
    if (!isNote(row) || !validId(fileId(row))) return row
    const id = fileId(row), current = row.fileTags || []
    let updated = current
    for (const [key,proof] of proofs) {
      const needsTag = proof.files.has(id)
      const matches = tag => tag.id === proof.id || organizationTagKey(tag.title) === key
      const prior = updated.filter(matches)
      if (!needsTag && !prior.length || needsTag && prior.length === 1 && prior[0].id === proof.id && prior[0].title === proof.title) continue
      updated = updated.filter(tag => !matches(tag))
      if (needsTag) updated.push({assignable:false, ...prior.find(tag => tag.id === proof.id), id:proof.id, title:proof.title})
    }
    if (updated === current) return row
    return {...row, fileTags:updated, tagDetails:updated, tags:[...(row.favorite === true ? ['Favorite'] : []),...updated.map(tag => tag.title)]}
  })
}

/** Select the first visible summaries only. Already verified empty excerpts
 * count as complete. Pins take priority and repeated rows consume one read. */
export function visibleWidgetNoteDetails(state,configs,snapshots,{visibleIds} = {}) {
  const rowById = new Map(state.records.filter(isNote).map(row => [row.id,row]))
  const configById = new Map(configs.map(config => [config.widgetId,config]))
  const visible = visibleIds?.length ? new Set(visibleIds) : undefined
  const result = new Map()
  for (const snapshot of [...snapshots].sort((a,b) => Number(Boolean(configById.get(b.widgetId)?.noteId)) - Number(Boolean(configById.get(a.widgetId)?.noteId)))) {
    const config = configById.get(snapshot.widgetId)
    if (snapshot.state !== 'ready' || config?.page !== 'notes' || snapshot.accountKey !== config.accountKey) continue
    const visibleRows = (snapshot.rows ?? []).filter(row => row.kind === 'note' && (!visible || visible.has(row.recordId))).slice(0,8)
    for (const {recordId} of visibleRows) {
      const row = rowById.get(recordId)
      if (row && typeof row.body !== 'string' && typeof row.noteExcerpt !== 'string') result.set(row.id,row)
      if (result.size === 25) return [...result.values()]
    }
  }
  return [...result.values()]
}

/** Hydrate the Notes actually published by widgets for one verified account.
 * The host owns the generation fence and applies patches after checking the row
 * revision again. Tag proofs may be reused until the next Notes verification. */
export async function hydrateWidgetNotes({client,state,records,configs,options,checkActive = () => {},tagMembership,visibleIds}) {
  checkActive()
  const selected = configs.filter(config => config?.page === 'notes' && config.accountKey === options.accountKey)
  const denied = state.statuses?.find(status => status.source === 'notes' && status.permissionDenied)
  if (!selected.length || denied) return {tagMembership:[], patches:[]}
  const requested = new Map(selected.flatMap(config => config.tagNames ?? []).map(name => [organizationTagKey(name),name]))
  if (!tagMembership) {
    tagMembership = []
    if (requested.size) {
      const catalog = await client.listNoteTags()
      checkActive()
      const byName = new Map(catalog.map(tag => [organizationTagKey(tag.title),tag]))
      const readable = records.filter(isNote)
      for (const [key,title] of requested) {
        const tag = byName.get(key)
        let ids = []
        if (tag) {
          try { ids = await client.noteTagMemberFileIds(tag.id,readable,{bulkOnly:true}) }
          catch (error) {
            checkActive()
            if (error?.code === 'UNAVAILABLE') continue
            throw error
          }
        }
        checkActive()
        tagMembership.push({id:tag?.id ?? null,title:tag?.title ?? title,fileIds:[...ids]})
      }
    }
  }
  const rows = applyWidgetNoteMembership(state.records,tagMembership)
  const patches = new Map()
  for (let i=0; i<rows.length; i++) {
    const row = rows[i]
    if (row !== state.records[i]) patches.set(row.id,{id:row.id, fileId:fileId(row),etag:row.etag, fileTags:row.fileTags,tagDetails:row.tagDetails,tags:row.tags})
  }
  const display = {...state,records:rows}
  // The floating renderer can scroll beyond a launcher's 25 rows.
  const project = visibleIds?.length ? projectFloatingWindows : projectWidgets
  const snapshots = project(display,selected,options)
  const missing = visibleWidgetNoteDetails(display,selected,snapshots,{visibleIds})
  const privateRows = new Map(records.filter(isNote).map(row => [fileId(row),row]))
  let next = 0
  async function readVisible() {
    while (next < missing.length) {
      checkActive()
      const row = missing[next++], id = fileId(row), native = privateRows.get(id)
      if (!native || !native.etag || row.etag && row.etag !== native.etag) continue
      let detail
      try { detail = await client.readNote(native) }
      catch (error) {
        if (['AUTH','CANCELLED'].includes(error?.code)) throw error
        // A missing/unavailable note cannot prevent independent stickies being filled.
        continue
      }
      checkActive()
      if (String(detail.id) !== id || detail.etag !== native.etag || typeof detail.content !== 'string') continue
      patches.set(row.id,{...patches.get(row.id),id:row.id,fileId:id,etag:native.etag,noteExcerpt:noteExcerpt({body:detail.content})})
    }
  }
  await Promise.all(Array.from({length:Math.min(3,missing.length)},readVisible))
  checkActive()
  return {tagMembership, patches:[...patches.values()]}
}
