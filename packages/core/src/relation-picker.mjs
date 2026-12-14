import { createRelationIndex } from './planner.mjs'
import { organizationSourcePool } from './organization-tags.mjs'

/** Picker candidates use the owning Space pool; graph validation stays global. */
export function dependencyCandidates(workspace,records,scopeId='all'){
  const work=records.filter(record=>['task','card'].includes(record.kind))
  if(scopeId==='all')return work
  const space=workspace.spaces?.find(value=>value.id===scopeId)
  const child=workspace.categories?.find(value=>value.id===scopeId)||workspace.projects?.find(value=>value.id===scopeId&&!value.archived)
  if(child?.spaceId==='all')return work
  const pool=new Set(organizationSourcePool(workspace,space?.id||child?.spaceId))
  return work.filter(record=>pool.has(record.collectionId))
}

/** Restrict search results only. Validation still uses the entire relationship graph. */
export function dependencyPickerItems(records, currentId, allowedIds, kind='all'){
  const allowed=allowedIds==null?null:new Set(allowedIds)
  return records.filter(item=>item.id!==currentId && (item.kind==='task'||item.kind==='card') &&
    (kind==='all'||item.kind===kind) && (!allowed||allowed.has(item.id)))
}

/** UI arrows describe the order of work; depends_on is stored from the waiting item. */
export function relationPickerIntent(recordId, targetId, mode, direction = 'incoming', role = 'preparation') {
  if (mode === 'dependency') return {
    fromId: direction === 'outgoing' ? targetId : recordId,
    toId: direction === 'outgoing' ? recordId : targetId,
    type: 'depends_on',
  }
  if (mode === 'event-work') return { fromId: recordId, toId: targetId, type: 'for_event', role }
  return { fromId: recordId, toId: targetId, type: mode === 'note' ? 'reference' : 'related' }
}

export function relationPickerEligibility(record, target, mode, direction, relations, records) {
  return createRelationPickerIndex(records,relations).eligibility(record,target,mode,direction)
}

/** The creation form describes dependencies from the new item's perspective. */
export function creationPeerDependency(currentItemId, side) {
  return {targetId:currentItemId, direction:side === 'incoming' ? 'outgoing' : 'incoming'}
}

/** Validate staged links against the latest scope and graph using the acknowledged item. */
export function planCreationDependencies({record,records,candidateIds,links,relations,deckAvailable}) {
  const candidates=new Set(candidateIds), all=records.some(item=>item.id===record.id)?records:[record,...records];
  const accepted=[], rejected=[], edges=[...relations];
  let index=createRelationPickerIndex(all,edges);
  for (const {targetId,direction} of links) {
    const check=candidates.has(targetId) && ['incoming','outgoing'].includes(direction)
      ? index.eligibility(record,index.byId.get(targetId),'dependency',direction,{deckAvailable})
      : {ok:false,message:'Choose work from this Space’s sources.'};
    if (!check.ok) {
      rejected.push({targetId,direction,message:check.message});
      continue;
    }
    const intent=relationPickerIntent(record.id,targetId,'dependency',direction);
    accepted.push(intent);
    edges.push(intent);
    index=createRelationPickerIndex(all,edges);
  }
  return {accepted,rejected};
}

export function createRelationPickerIndex(records,relations){
  const index=createRelationIndex(relations,records)
  return {byId:index.byId,eligibility(record,target,mode,direction,options){
  if (!record || !target) return { ok: false, message: 'Choose an available item.' }
  if (record.id === target.id) return { ok: false, message: 'This is the current item.' }
  if (mode === 'dependency' && ![record, target].every(item => ['task', 'card'].includes(item.kind))) return { ok: false, message: 'Dependencies connect tasks and Deck cards.' }
  if (mode === 'note' && !['note', 'page'].includes(target.kind)) return { ok: false, message: 'Choose a note or Collective page.' }
  if (mode === 'event-work' && target.kind !== 'event') return { ok: false, message: 'Choose a calendar event.' }
  const intent = relationPickerIntent(record.id, target.id, mode, direction)
  if(options&&record.kind==='card'&&record.source==='deck'&&target.kind==='card'&&target.source==='deck'){
    if(intent.type!=='depends_on')return {ok:false,message:'Choose Link existing under Dependencies to connect Deck cards.'}
    if(options.deckAvailable===false)return {ok:false,message:'Connect and refresh Deck to save this dependency in Nextcloud.'}
    if(index.byId.get(intent.fromId)?.readonly)return {ok:false,message:'The card that waits for this work is read only in Deck.'}
  }
  // References and general associations are presented as one connection in either direction.
  if (intent.type !== 'depends_on' && (index.has(intent.type,intent.fromId,intent.toId)||index.has(intent.type,intent.toId,intent.fromId))) return { ok: false, message: 'Already linked.' }
  index.prepare(record.id)
  const result = index.canAdd(intent.fromId,intent.toId,intent.type)
  if (!result.ok && result.message === 'These items already have this relationship.') return { ok: false, message: 'Already linked in this direction.' }
  if (!result.ok && result.message === 'This would create a circular dependency.') return { ok: false, message: 'Would create a dependency cycle.' }
  return result
  }}
}
