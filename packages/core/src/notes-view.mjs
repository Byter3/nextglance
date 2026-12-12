import {normalizeColor} from './record-presentation.mjs'

/** Native Notes folders and Files tags are independent selections. */
export function noteFolder(record) {
  if (typeof record.remote?.category === 'string') return record.remote.category
  return record.collectionTitle === 'Uncategorized (default)' ? '' : record.collectionTitle || ''
}

export function validNoteFolder(path) {
  return typeof path==='string' && path.length<=200 && !/[\\\u0000-\u001f\u007f]/.test(path) &&
    (path==='' || path.split('/').every(part=>part.trim() && part!=='.' && part!=='..'))
}

export function collectionNoteFolder(collection) {
  return typeof collection.remote?.category==='string' ? collection.remote.category :
    collection.title==='Uncategorized (default)' ? '' : collection.title
}

export function noteExcerpt(record) {
  return (record.body ?? record.noteExcerpt ?? '').slice(0, 512).replace(/[\uD800-\uDBFF]$/, '')
}

export function needsNotePreview(record) {
  return typeof record.body !== 'string' && record.noteExcerpt !== '' &&
    (typeof record.noteExcerpt !== 'string' || record.noteExcerptFormat !== 'markdown')
}

export function noteFolderPaths(paths) {
  const root = new Map()
  for (const path of paths) {
    let node = root
    for (const name of path.split('/')) {
      if (!name) continue
      if (!node.has(name)) node.set(name,new Map())
      node = node.get(name)
    }
  }
  const folders = []
  function visit(parent, children) {
    for (const name of [...children.keys()].sort((a,b)=>a.localeCompare(b))) {
      const path = parent ? parent + '/' + name : name
      folders.push(path)
      visit(path,children.get(name))
    }
  }
  visit('',root)
  return folders
}

export function noteColor(record, workspace) {
  if (record?.kind !== 'note') return undefined
  return normalizeColor(workspace?.properties?.[record.id]?.noteColor)
}

export function withNoteColor(properties,record,value) {
  if (record?.kind !== 'note' || !record.id) return properties
  const color=normalizeColor(value)
  if (value && !color || properties[record.id]?.noteColor === color) return properties
  const updated={...properties}, entry={...properties[record.id]}
  if (color) entry.noteColor=color
  else delete entry.noteColor
  if (Object.keys(entry).length) updated[record.id]=entry
  else delete updated[record.id]
  return updated
}

/** Index only readable records in the current view. An attachment may be seen from either end. */
export function noteAttachments(records, relations) {
  const references = relations.filter(edge => edge.type === 'reference' || edge.type === 'related')
  if (!references.length) return new Map()
  const endpoints = new Set(references.flatMap(edge=>[edge.fromId,edge.toId]))
  const byId = new Map()
  for (const record of records) if (endpoints.has(record.id)) byId.set(record.id,record)
  const byNote = new Map()
  for (const edge of references) {
    const from = byId.get(edge.fromId), to = byId.get(edge.toId)
    const [note, item] = from?.kind === 'note' ? [from, to] : [to, from]
    if (note?.kind !== 'note' || !['task','card','event'].includes(item?.kind)) continue
    let items = byNote.get(note.id)
    if (!items) byNote.set(note.id, items = new Map())
    items.set(item.id, item)
  }
  return new Map([...byNote].map(([id,items]) => [id, [...items.values()]]))
}

export function selectNotes(records, {folder, favorite, tagId, members} = {}) {
  return records.filter(record => record.source === 'notes' && record.kind === 'note' &&
    (folder === undefined || noteFolder(record) === folder) && (!favorite || record.favorite === true) &&
    (!tagId || (members ? members.has(record.id) : record.fileTags?.some(tag => tag.id === tagId))))
    .sort((a,b) => (b.updatedAt || '').localeCompare(a.updatedAt || '') || a.title.localeCompare(b.title) || a.id.localeCompare(b.id))
}
