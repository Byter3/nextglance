import {jsonEqual} from '@nextspace/nextcloud-client/runtime.mjs'
import {davProjectionWindow} from '@nextspace/nextcloud-client/dav-checkpoint-policy.mjs'

// Only the foreground's completed history pass can certify what background
// discovery may reuse. The native transaction independently checks its active
// archive, source view, settings, access, and upload queue before saving this.
export function foregroundDavReceipt({result,archive,sourceRevision,acknowledgedSequence,calendarHistoryDays,startedAt}) {
  const checkpoint = result.davCheckpoint
  if (!sourceRevision || !/^[a-f0-9]{64}$/.test(result.davDiscoveryStamp??'') ||
      !archive || archive.acknowledgedSequence!==acknowledgedSequence || archive.calendarHistoryDays!==calendarHistoryDays ||
      !checkpoint?.collections?.length || checkpoint.accountKey!==archive.accountKey ||
      !['tasks','calendar'].every(source=>result.statuses.some(status=>status.source===source && status.state==='connected' &&
        !status.cached && !status.metadataStale && !status.permissionDenied && !status.revokedCollectionIds?.length)) ||
      !jsonEqual(checkpoint,archive.davCheckpoint)) return undefined
  const {from,to}=davProjectionWindow(startedAt,{calendarHistoryDays})
  if (checkpoint.collections.some(collection=>collection.components.includes('VEVENT') && (collection.from!==from || collection.to!==to))) return undefined
  return {version:1,discoveryStamp:result.davDiscoveryStamp,sourceRevision,acknowledgedSequence,calendarHistoryDays,from,to,collectionCount:checkpoint.collections.length}
}
