import type {DeckComment, DeckCommentPage, State, WorkspaceRecord} from '@nextspace/contracts'

export function canReadCardComments(state: State | null, card: WorkspaceRecord | undefined): boolean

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
  open(): Promise<void> | undefined
  refresh(): Promise<void>
  older(): Promise<void> | undefined
}
