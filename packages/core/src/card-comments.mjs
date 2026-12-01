const empty = () => ({phase: 'idle', comments: [], nextOffset: null, loadingOlder: false, error: ''})

export function canReadCardComments(state, card) {
  if (!state || card?.kind !== 'card' || card.source !== 'deck') return false
  const status = state.statuses.find(item => item.source === 'deck')
  return !status?.permissionDenied && !status?.revokedCollectionIds?.includes(card.collectionId) &&
    status?.errorCode !== 'AUTH' && !['unavailable', 'demo'].includes(status?.state) &&
    state.collections.some(board => board.source === 'deck' && board.id === card.collectionId)
}

/** One reader per open card. All discussion data is released with its inspector. */
export function createCardCommentsReader(read, publish) {
  let state = empty()
  let generation = 0

  function update(next) {
    state = next
    publish(state)
  }

  function clear() {
    generation++
    update(empty())
  }

  async function load(offset) {
    const request = ++generation
    if (offset === 0) update({...empty(), phase: 'loading'})
    else update({...state, loadingOlder: true})
    try {
      const page = await read(offset)
      if (request !== generation) return
      const comments = new Map(state.comments.map(comment => [comment.id, comment]))
      for (const comment of page.comments) comments.set(comment.id, comment)
      update({phase: 'ready', comments: [...comments.values()], nextOffset: page.nextOffset, loadingOlder: false, error: ''})
    } catch (error) {
      if (request !== generation) return
      // An IPC rejection can lose its HTTP status. Drop earlier pages in case access was revoked.
      const denied = ['AUTH', 'PERMISSION', 'UNAVAILABLE'].includes(error?.code)
      update({...empty(), phase: 'error', error: denied
        ? 'Comments are unavailable for this card or account.'
        : 'Could not load comments. Check your connection and access to this card.'})
    }
  }

  return {
    clear,
    open() { if (state.phase === 'idle') return load(0) },
    refresh() { return load(0) },
    older() { if (state.phase === 'ready' && !state.loadingOlder && state.nextOffset !== null) return load(state.nextOffset) },
  }
}
