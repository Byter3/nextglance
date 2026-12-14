/** A weak validator can identify cached data but cannot guard a write. */
export const httpEtag = value => typeof value === 'string' && value.length <= 1000 && /^(?:W\/)?"[\x21\x23-\x7e\x80-\xff]*"$/.test(value) ? value : null
