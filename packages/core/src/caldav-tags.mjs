export const CALDAV_TAG_LIMIT = 100
export const CALDAV_TAG_LENGTH_LIMIT = 200

/** Validate outgoing CalDAV category names without changing their spelling. */
export function normalizeCalDavTags(value) {
  if (value === undefined) return undefined
  const invalid = () => Object.assign(new Error('Enter up to 100 tags, each between 1 and 200 characters.'), {code: 'VALIDATION'})
  if (!Array.isArray(value) || value.length > CALDAV_TAG_LIMIT) throw invalid()
  const tags = new Set()
  for (const name of value) {
    if (typeof name !== 'string' || name.length > CALDAV_TAG_LENGTH_LIMIT || /[\x00-\x1f]/.test(name) || !name.trim()) throw invalid()
    tags.add(name.trim())
  }
  return [...tags]
}
