import {knownNetworkFailureMessage} from './connection-failure.mjs'

const empty = () => ({phase: 'idle', comments: [], nextOffset: null, loadingOlder: false, error: ''})

const readFailureMessages = Object.freeze({
  NETWORK: 'Could not reach Nextcloud to load comments. Check your connection and retry.',
  OFFLINE: 'You are offline. Reconnect to load comments.',
  TIMEOUT: 'Nextcloud took too long to return the comments. Retry the discussion.',
  FILES_TRANSPORT: 'The connection through Nextcloud Files was interrupted. Retry the discussion.',
  AUTH: 'Sign in to Nextcloud again to read comments.',
  PERMISSION: 'This account does not have permission to read these comments.',
  UNAVAILABLE: 'Comments are unavailable for this card or account.',
  FORMAT: 'Deck returned a discussion in an unexpected format.',
  LIMIT: 'Deck returned a discussion that was too large to open.',
  CANCELLED: 'The request was interrupted. Reopen or retry the discussion.',
  NEXTCLOUD: 'Could not load comments. Check your connection and access to this card.',
})

/** Only these user-facing reasons may cross the host bridge into the discussion. */
export function cardCommentReadFailure(error) {
  const code = typeof error?.code === 'string' && Object.hasOwn(readFailureMessages, error.code)
    ? error.code : 'NEXTCLOUD'
  const networkMessage = code === 'NETWORK' && knownNetworkFailureMessage(error.message)
  return {code, message: networkMessage || readFailureMessages[code]}
}

export function validDeckCommentMessage(message) {
  return typeof message === 'string' && message.length <= 2000 &&
    Boolean(message.trim()) && !message.includes('\0') && Array.from(message).length <= 1000
}

export function validDeckActorId(id) {
  return typeof id === 'string' && Boolean(id.trim()) && id.length <= 255 && id !== '.' && id !== '..' &&
    !/[/\\%\u0000-\u001f\u007f]/.test(id) && !/[\uD800-\uDFFF]/u.test(id)
}

/** A POST can be applied even if the response is lost. Keep the draft and require a discussion check. */
export function createCardCommentComposer(post, publish) {
  const initial = () => ({draft:'', sending:false, checkDelivery:false, error:''})
  let state = initial(), generation = 0
  function update(patch) { state = {...state,...patch}; publish(state) }
  return {
    edit(draft) { if (!state.sending) update({draft}) },
    checked() { if (state.checkDelivery) update({checkDelivery:false,error:''}) },
    clear() { generation++; update(initial()) },
    async submit() {
      if (state.sending || state.checkDelivery || !validDeckCommentMessage(state.draft)) return
      const current = generation
      update({sending:true,error:''})
      try {
        const comment = await post(state.draft)
        if (generation !== current) return
        update(initial())
        return comment
      } catch (error) {
        if (generation !== current) return
        const accessError = ['AUTH','PERMISSION','UNAVAILABLE','OFFLINE'].includes(error?.code)
        update({sending:false,checkDelivery:true,error:accessError
          ? 'Check your connection and access to this card. Your draft is here. Refresh the discussion before posting again.'
          : 'Posting was not confirmed. Refresh the discussion to check whether your comment arrived before posting again.'})
      }
    },
  }
}

/** Keep thumbnail reads bounded and reuse each actor's result while the card is open. */
export function createCardCommentAvatars(read, publish) {
  const seen = new Set(), waiting = []
  let generation = 0, running = 0, active = true
  function pump() {
    while (active && running < 3 && waiting.length) {
      const id = waiting.shift(), request = generation
      running++
      Promise.resolve().then(()=>request === generation ? read(id) : undefined).then(image=>{
        if (image && request === generation) publish(id,image.dataUrl)
      }).catch(()=>{}).finally(()=>{running--;pump()})
    }
  }
  function showActors(ids, visible) {
    active = visible
    for (const id of ids) {
      if (validDeckActorId(id) && !seen.has(id)) { seen.add(id); waiting.push(id) }
    }
    pump()
  }
  return {
    showActors,
    show(comments, visible) {
      showActors(comments.flatMap(comment=>[comment.actorId,comment.replyTo?.actorId]),visible)
    },
    clear() { generation++; active=false; waiting.length=0; seen.clear() },
  }
}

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
      // Drop earlier pages in case the failed read reflects a loss of access.
      update({...empty(), phase: 'error', error: cardCommentReadFailure(error).message})
    }
  }

  return {
    clear,
    confirmed(comment) {
      ++generation
      const existing = state.comments.some(row => row.id === comment.id)
      update({...empty(),phase:'ready',comments:[comment,...state.comments.filter(row=>row.id!==comment.id)],
        nextOffset:state.nextOffset === null ? null : state.nextOffset + (existing ? 0 : 1)})
    },
    open() { if (state.phase === 'idle') return load(0) },
    refresh() { return load(0) },
    older() { if (state.phase === 'ready' && !state.loadingOlder && state.nextOffset !== null) return load(state.nextOffset) },
  }
}
