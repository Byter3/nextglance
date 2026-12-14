import {deviceViewKeys} from './workspace-merge.mjs'

/** Device preference edits must not serialize the full planner/native cache.
 * Unknown or shared keys deliberately retain the normal durable save path. */
export function isDeviceViewPatch(patch){
  return Boolean(patch)&&typeof patch==='object'&&!Array.isArray(patch)&&Object.keys(patch).every(key=>deviceViewKeys.includes(key))
}

export function plannerNavigationAvailable({hasState, modalOpen, loginWaiting}) {
  return Boolean(hasState && !modalOpen && !loginWaiting)
}

export function creationRequiresRemote({kind, collectionId, project, widget, needsServer, localDestination}) {
  if (needsServer) return true
  if (kind === 'event' && widget && !project && collectionId && localDestination===true) return false
  if (kind === 'note' && !project) return false
  if (kind !== 'task') return Boolean(project || widget)
  return Boolean(project && !project.collectionIds.includes(collectionId))
}
