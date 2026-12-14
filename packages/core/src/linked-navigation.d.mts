import type {PlannerView,WorkspaceRecord} from '@nextspace/contracts'
export type LinkedDestination='calendar'|'timeline'|'board'
export type JumpIntent={id:string;view?:LinkedDestination;openDestination?:boolean}
export function inspectorLocation(source:string|undefined,path:(string|undefined)[]):string
export function linkedDestination(currentView:PlannerView,destination?:LinkedDestination,openDestination?:boolean):'overview'|LinkedDestination|undefined
export function linkedNavigation(input:{recordId:string;records:WorkspaceRecord[];visibleIds:string[];currentView:PlannerView;destination?:LinkedDestination;openDestination?:boolean}):{ok:false;message:string}|{ok:true;view:'overview'|'calendar'|'timeline';date?:string;unscheduled:boolean}|{ok:true;view:'board';date?:never}
