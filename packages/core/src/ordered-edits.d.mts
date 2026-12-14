import type {WorkspaceRecord,PendingNativeEdit} from '@nextspace/contracts'
export function davDeleteRoute(input:{record:WorkspaceRecord;pending?:PendingNativeEdit[];local:boolean;live:boolean}):'local'|'live'|null
export function davDeleteCandidate(record:WorkspaceRecord | undefined):boolean
export function matchesReviewedDavDelete(reviewed:WorkspaceRecord | undefined,candidate:WorkspaceRecord | undefined):boolean
