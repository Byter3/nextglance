import type {DeckComment, DeckCommentPage, State, WorkspaceRecord} from '@nextspace/contracts'

export function cardCommentReadFailure(error:unknown): {code:string;message:string}
export function canReadCardComments(state: State | null, card: WorkspaceRecord | undefined): boolean
export function validDeckCommentMessage(message:unknown): boolean
export function validDeckActorId(id:unknown): boolean
export function createCardCommentAvatars(read:(id:string)=>Promise<{dataUrl:string}>,publish:(id:string,dataUrl:string)=>void): {
  showActors(ids:string[],visible:boolean):void
  show(comments:DeckComment[],visible:boolean):void
  clear():void
}
export interface CommentComposerState {draft:string;sending:boolean;checkDelivery:boolean;error:string}
export function createCardCommentComposer(post:(message:string)=>Promise<DeckComment>,publish:(state:CommentComposerState)=>void): {
  edit(draft:string):void
  checked():void
  clear():void
  submit():Promise<DeckComment|undefined>
}

export interface CardCommentsState {
  phase: 'idle' | 'loading' | 'ready' | 'error'
  comments: DeckComment[]
  nextOffset: number | null
  loadingOlder: boolean
  error: string
}

export function createCardCommentsReader(
  read: (offset: number) => Promise<DeckCommentPage>,
  publish: (state: CardCommentsState) => void,
): {
  clear(): void
  confirmed(comment:DeckComment): void
  open(): Promise<void> | undefined
  refresh(): Promise<void>
  older(): Promise<void> | undefined
}
