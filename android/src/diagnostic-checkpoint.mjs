/** Keep one issued operation and one coalesced pending checkpoint off the planner path. */
export function createDiagnosticCheckpoint({storage, snapshot, onFailure, timers = globalThis, delay = 15_000}) {
  let timer, pending, inFlight = false
  const cancelTimer = () => {
    if (timer !== undefined) timers.clearTimeout(timer)
    timer = undefined
  }
  const run = async () => {
    if (inFlight || !pending) return
    const operation = pending
    pending = undefined
    inFlight = true
    try {
      if (operation === 'clear') await storage.clear()
      else await storage.save(snapshot())
    } catch (error) {onFailure(error)}
    finally {inFlight = false; void run()}
  }
  const issue = operation => {cancelTimer(); pending = operation; void run()}
  return {
    dirty() {
      if (timer !== undefined) return
      timer = timers.setTimeout(() => issue('save'), delay)
      timer?.unref?.()
    },
    save: () => issue('save'),
    clear: () => issue('clear'),
  }
}
