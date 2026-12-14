export function editTarget(id:string,aliases:Record<string,string>|undefined,acknowledged:ReadonlyMap<string,string>):string
export function deckDateRangeMatches(saved:{start?:unknown;due?:unknown},current:{start?:unknown;due?:unknown}):boolean
export function recoverLocalEdit(options:{base:Record<string,unknown>;desired:Record<string,unknown>;current:Record<string,unknown>|null}):{decision:'confirmed'|'retry'|'review';fields:string[]}
export function canRetryRecordEdit<T extends {id:string}>(baseline:T,fresh:T,patches:Partial<T>[]):boolean
export function createRecordEdits<T extends {id:string}>(options: {
  read(id:string):T|undefined
  write(id:string, record:T):void
  changed?(pending:number):void
  failed?(id:string, error:unknown, patches:Partial<T>[]):void
}): {
  enqueue(id:string, patch:Partial<T>, save:(acknowledged:T)=>Promise<T|undefined>, project?:(current:T)=>Partial<T>):Promise<boolean>
  protectedIds():string[]
  canRetry(id:string, fresh:T):boolean
  retry(id:string, fresh?:T):Promise<boolean>
  discard(id:string):void
  idle(id?:string):Promise<void>
}
export function deckDescriptionMatches(baseDescription:unknown,currentDescription:unknown):boolean
export interface DeckDescriptionDraft {account:string;collectionId?:string;nativeKey?:string;description:string}
export function matchesDeckDescriptionDraft(baseline:DeckDescriptionDraft|undefined,current:{source:string;kind:string;collectionId?:string;identity?:{key:string};body?:string}|undefined, scope:{account:string;draftId:string;currentId:string}):boolean
