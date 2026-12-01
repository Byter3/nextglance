const {deniedSource} = require('./security.cjs')

/** Resolve the renderer's local ID in the active account, including on read-only boards. */
function createDeckCommentsHandler(getSession) {
  function getCardContext(id) {
    const {client, store} = getSession()
    const record = store.recordSnapshot(id, 'deck')
    if (record?.kind !== 'card' || !store.collectionSnapshot(record.collectionId, 'deck') ||
        deniedSource(store.statusSnapshot(), 'deck', record.collectionId)) {
      throw new Error('This Deck card is unavailable. Refresh to check your access.')
    }
    return {client, store, record}
  }
  return async input => {
    if (!input || typeof input !== 'object' || Array.isArray(input) ||
        Object.keys(input).some(key => key !== 'id' && key !== 'offset') ||
        typeof input.id !== 'string' || !input.id.trim() || input.id.length > 2048 ||
        /[\u0000-\u001f\u007f]/.test(input.id)) throw new Error('Choose an available Deck card.')
    const {id, offset = 0} = input
    if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('Choose a valid page of comments.')
    const {client, store, record} = getCardContext(id)
    const result = await client.readDeckComments(record, {offset})
    const current = getCardContext(id)
    if (current.client !== client || current.store !== store || current.record.collectionId !== record.collectionId ||
        String(current.record.remote?.nativeId) !== String(record.remote?.nativeId)) {
      throw new Error('The card or account changed. Reopen its comments.')
    }
    return result
  }
}

module.exports = {createDeckCommentsHandler}
