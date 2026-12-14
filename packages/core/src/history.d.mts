export const DEFAULT_COMPLETED_DAYS: 14
type CompletionRows = readonly {kind:string;completed?:boolean;completedAt?:string}[]
export type CompletionSelectionClock = {records:CompletionRows;days:number;at:number;day:string;offset:number;validThrough:number}
export function completionSelectionClock(records:CompletionRows, days:number, now:Date, previous?:CompletionSelectionClock): CompletionSelectionClock
export function normalizeCalendarHistoryDays(value: unknown): number | null
export function normalizeCompletedDays(value: unknown): number | null
export function normalizeCalendarWindow(value: unknown): {from:number;to:number} | null
export function paddedCalendarWindow(from: number, to: number): {from:number;to:number} | null
export function savedCalendarPanWindow(firstDay:number,lastDay:number,daysPerSecond?:number):{from:number;to:number}|null
export function workCompletionVisible(record: {kind:string;status?:string;completed?:boolean;completedAt?:string}, days: number|null, now: number, showCancelled?: boolean): boolean
