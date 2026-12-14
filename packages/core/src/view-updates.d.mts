export function isDeviceViewPatch(patch:unknown):boolean
export function plannerNavigationAvailable(input:{hasState:boolean;modalOpen?:boolean;loginWaiting?:boolean}):boolean
export function creationRequiresRemote(input:{kind:string;collectionId?:string;project?:{collectionIds:string[]};widget?:boolean;localDestination?:boolean;needsServer?:boolean}):boolean
