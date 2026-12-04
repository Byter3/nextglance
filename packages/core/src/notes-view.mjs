/** Native Notes folders and Files tags are independent selections. */
export function noteFolder(record) {
  if (typeof record.remote?.category === 'string') return record.remote.category
  return record.collectionTitle === 'Uncategorized (default)' ? '' : record.collectionTitle || ''
}

export function noteExcerpt(record) {
  return (record.body ?? record.noteExcerpt ?? '').slice(0, 512).replace(/\s+/gu, ' ').trim().slice(0, 240)
}

export function selectNotes(records, {folder, favorite, tagId, members} = {}) {
  return records.filter(record => record.source === 'notes' && record.kind === 'note' &&
    (folder === undefined || noteFolder(record) === folder) && (!favorite || record.favorite === true) &&
    (!tagId || (members ? members.has(record.id) : record.fileTags?.some(tag => tag.id === tagId))))
    .sort((a,b) => (b.updatedAt || '').localeCompare(a.updatedAt || '') || a.title.localeCompare(b.title) || a.id.localeCompare(b.id))
}
