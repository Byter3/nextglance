import type {State} from '@nextspace/contracts'
import type {SourceFreshnessUpdate} from './index'
export function createLatestPublication<T>(input:{schedule:(run:()=>void)=>unknown;cancelScheduled:(id:unknown)=>void;canAdopt?:()=>boolean;adopt:(value:T)=>void|Promise<void>;onError?:(reason:unknown)=>void}):{offer:(value:T)=>void;hasPending:()=>boolean;isIdle:()=>boolean;resume:()=>void;clear:()=>void;dispose:()=>void}
export function canApplySourceFreshness(current:State, baseline:State, update:SourceFreshnessUpdate):boolean
