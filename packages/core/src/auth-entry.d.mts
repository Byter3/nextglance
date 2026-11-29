import type {State,WorkspaceApi} from '@nextspace/contracts'
export function isConnectionAuthorized(connection:State['connection']|null|undefined):boolean
export function browserPollCanRetry(options:{nativeAndroid:boolean;code?:unknown}):boolean
export function createBrowserAuthorizationChecks(ports:{
  poll:WorkspaceApi['pollLogin']; onPending():void; onSuccess(state:State):void
  onFailure(error:unknown,retry:boolean):void; canCheck(nativeAndroid:boolean):boolean
}):{start(flowId:string,nativeAndroid:boolean):void;check():Promise<void>;stop():void}
export function connectionEntry(options?:{
  connection?:State['connection']|null
  mobileHost?:boolean
  nativeFilesAvailable?:boolean
  initialStartup?:boolean
}):{promptReconnect:boolean;primary:'files'|'browser';browserLabel:string;methodLabel?:string;canSwitchDirect?:boolean}
