const {deniedSource} = require('./security.cjs')
const validators=import('@nextspace/core/card-comments.mjs')

/** Resolve the renderer's local ID in the active account, including on read-only boards. */
function createDeckCommentsHandler(getSession,operation='readDeckComments') {
  function getCardContext(id) {
    const {client, store} = getSession()
    const record = store.recordSnapshot(id, 'deck')
    if (record?.kind !== 'card' || !store.collectionSnapshot(record.collectionId, 'deck') ||
        deniedSource(store.statusSnapshot(), 'deck', record.collectionId)) {
      throw Object.assign(new Error('This Deck card is unavailable. Refresh to check your access.'), {code:'UNAVAILABLE'})
    }
    return {client, store, record}
  }
  const field={readDeckComments:'offset',createDeckComment:'message',readDeckCommentAvatar:'actorId'}[operation]
  return async input=>{
    if(!field || !input || typeof input!=='object' || Array.isArray(input) ||
        Object.keys(input).some(key=>key!=='id' && key!==field) ||
        typeof input.id!=='string' || !input.id.trim() || input.id.length>2048 || /[\u0000-\u001f\u007f]/.test(input.id))throw Error('Choose an available Deck card.')
    const {id,offset=0,message,actorId}=input
    if(operation==='readDeckComments'&&(!Number.isSafeInteger(offset)||offset<0))throw Error('Choose a valid page of comments.')
    const {client,store,record}=getCardContext(id)
    const checkActive=()=>{
      const current=getCardContext(id)
      if(current.client!==client || current.store!==store || current.record.collectionId!==record.collectionId ||
          String(current.record.remote?.nativeId)!==String(record.remote?.nativeId))throw Object.assign(new Error('The card or account changed. Reopen its comments.'), {code:'CANCELLED'})
    }
    if(operation!=='readDeckComments'){
      const {validDeckCommentMessage,validDeckActorId}=await validators
      if(operation==='createDeckComment'&&!validDeckCommentMessage(message))throw Error('Enter a comment of up to 1,000 characters.')
      if(operation==='readDeckCommentAvatar'&&!validDeckActorId(actorId))throw Error('Choose a valid comment author.')
      checkActive()
    }
    const options=operation==='readDeckComments'?{offset}:operation==='createDeckComment'?{message}:{actorId}
    const result=await client[operation](record,{...options,checkActive})
    checkActive()
    return result
  }
}

module.exports = {createDeckCommentsHandler}
