/** Keep native Deck dependency storage separate from cross-application links. */
export function deckDependencyPair(records, edge) {
  const from = records.find(record => record.id === edge.fromId)
  const to = records.find(record => record.id === edge.toId)
  return from?.kind === 'card' && from.source === 'deck' && to?.kind === 'card' && to.source === 'deck' ? {from, to} : null
}

export function deckDependencyProblem(records, edge, available = true) {
  const pair = deckDependencyPair(records, edge)
  if (!pair) return 'Both Deck cards must be loaded before editing their dependency.'
  if (!available) return 'Connect and refresh Deck to save this dependency in Nextcloud.'
  if (pair.from.readonly) return 'The card that waits for this work is read only in Deck.'
  if (pair.from.id === pair.to.id) return 'A card cannot depend on itself.'
  return ''
}

/** Reapply just this edge to the most recently acknowledged card. */
export function deckDependencyPatch(record,target,remove){
  const ids=record.nativeDependencies??record.nativeDependents??record.nativeRelatedIds??[]
  const nativeDependencies=remove?ids.filter(id=>id!==target):[...new Set([...ids,target])]
  return {nativeDependencies,nativeDependents:[],nativeRelatedIds:[]}
}

/** A targeted Deck read resolves only references, without projecting the
 * entire account or allocating new planner identities. Ambiguity stays raw. */
export function resolveDeckDependencyIds(record,records,workspace){
  if(record.source!=='deck'||!record.nativeDependencies?.length)return record
  const ids=new Set(), aliases=new Map()
  function register(id,identity){
    if(!id)return
    ids.add(id)
    if(identity?.source!=='deck')return
    for(const key of [identity.key,...(identity.aliases||[])]){
      if(key)aliases.set(key,aliases.has(key)&&aliases.get(key)!==id?null:id)
    }
  }
  for(const entry of workspace?.identities||[])if(entry.source==='deck')register(entry.id,entry)
  for(const row of records)if(row.source==='deck'&&row.kind==='card')register(row.id,row.identity)
  return {...record,nativeDependencies:[...new Set(record.nativeDependencies.map(id=>ids.has(id)?id:aliases.get(id)||id))]}
}

/** Compare the native readback against the IDs in effect after the save. */
export function deckDependencyConfirmed(records, edge, remove, canonical) {
  const ownerId = canonical(edge.fromId)
  const owner = records.find(record => record.id === ownerId)
  if (owner?.source !== 'deck' || owner.kind !== 'card' || !Array.isArray(owner.nativeDependencies)) return false
  const prerequisiteId = canonical(edge.toId)
  if(!prerequisiteId||ownerId===prerequisiteId)return false
  return owner.nativeDependencies.some(id => canonical(id) === prerequisiteId) !== remove
}

/** Recheck the exact card once if the host returned a stale projection. A
 * verification read must never repeat the mutation or inspect an optimistic row. */
export async function confirmedDeckEdit(edge,remove,{write,read,resolve,active}){
  const checkActive=()=>{if(!active())throw new Error('The active account changed. Reopen this card before editing it.')}
  checkActive()
  let state=await write({...edge,remove})
  checkActive()
  const confirmed=()=>deckDependencyConfirmed(state.records,edge,remove,id=>resolve(id,state.recordIdAliases))
  if(!confirmed()&&read){
    const aliases=state.recordIdAliases
    const checked=await read({id:resolve(edge.fromId,aliases)})
    checkActive()
    state=aliases?{...checked,recordIdAliases:{...aliases,...checked.recordIdAliases}}:checked
  }
  if(!confirmed())throw new Error('Deck could not verify the dependency. Retry to check the card again.')
  return state
}

/** Legacy directed links remain recoverable until Deck has acknowledged them. */
export function pendingDeckDependencies(workspace, records) {
  return (workspace?.relations || []).filter(edge => edge.type === 'depends_on' && deckDependencyPair(records, edge))
}
