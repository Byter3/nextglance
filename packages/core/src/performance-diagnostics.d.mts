import type {DiagnosticInput, DiagnosticSummary} from '@nextspace/contracts'
export const DIAGNOSTIC_ENUMS: Readonly<Record<string, readonly string[]>>
export const DIAGNOSTIC_NUMBERS: readonly string[]
export function sanitizeDiagnosticInput(value: unknown): DiagnosticInput|null
export function diagnosticDurationMs(platform?:string):number
export function createPerformanceDiagnostics(options?:{now?:()=>number;wallNow?:()=>number; platform?:string; appVersion?:string; canSaveFile?:boolean}):{
 start():DiagnosticSummary; stop(reason?:string):DiagnosticSummary; clear():DiagnosticSummary; summary():DiagnosticSummary; record(event:unknown):void; read():string;
 checkpoint():string; restore(report:string,gapMs?:number):DiagnosticSummary; recentFailures(limit?:number):Array<DiagnosticInput&{atMs:number}>;
 recordAt(event:unknown,relativeMs:number):void;recordDropped(count:number):void
}
