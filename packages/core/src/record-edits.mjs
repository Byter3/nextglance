import {validDay} from './calendar-date-context.mjs'

const deckTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/

function deckBoundaryInstant(value) {
  if (value == null || value === '') return null
  if (typeof value !== 'string' || !deckTimestamp.test(value) || !validDay(value.slice(0, 10)) || Number(value.slice(11, 13)) >= 24) return NaN
  return Date.parse(value)
}

export function deckDateRangeMatches(saved, current) {
  if (!saved || !current) return false
  return ['start', 'due'].every(field => deckBoundaryInstant(saved[field]) === deckBoundaryInstant(current[field]))
}

/** A Deck description draft owns only its original Markdown field. */
export function deckDescriptionMatches(baseDescription, currentDescription) {
  return typeof baseDescription === 'string' && baseDescription === (currentDescription ?? '')
}

/** Check the field on the card and account that supplied the editor draft. */
export function matchesDeckDescriptionDraft(baseline, current, {account, draftId, currentId}) {
  return Boolean(baseline && current?.kind === 'card' && current.source === 'deck' &&
    draftId === currentId && baseline.account === account &&
    current.collectionId === baseline.collectionId && current.identity?.key === baseline.nativeKey &&
    deckDescriptionMatches(baseline.description, current.body))
}

/** Compare only fields in a normalized edit after an exact authorized read. */
export function recoverLocalEdit({base, desired, current}) {
  if (!current) return {decision:'review', fields:[]}
  const matches = (left, right, field) => JSON.stringify(left[field]) === JSON.stringify(right[field])
  const remaining = Object.keys(desired).filter(field => !matches(current, desired, field))
  if (!remaining.length) return {decision:'confirmed', fields:[]}
  const overlaps = remaining.filter(field => !matches(current, base, field))
  return overlaps.length ? {decision:'review', fields:overlaps} : {decision:'retry', fields:remaining}
}

export function canRetryRecordEdit(baseline, fresh, patches) {
  if (!fresh || fresh.readonly || fresh.id !== baseline.id || fresh.source !== baseline.source || fresh.collectionId !== baseline.collectionId) return false
  const fields = new Set(patches.flatMap(Object.keys))
  if (baseline.source === 'deck' && (fields.has('start') || fields.has('due'))) {
    const stack = baseline.stackId ?? baseline.remote?.stackId
    const freshStack = fresh.stackId ?? fresh.remote?.stackId
    if (stack == null || freshStack == null || String(stack) !== String(freshStack) || !deckDateRangeMatches(baseline, fresh)) return false
    fields.delete('start')
    fields.delete('due')
  }
  return [...fields].every(field => JSON.stringify(fresh[field]) === JSON.stringify(baseline[field]))
}

// A write can return the permanent ID before the host publishes its registry.
// Keep that evidence separate from visible IDs until the whole model can align.
export function editTarget(id,aliases,acknowledged){
  let current=id
  const seen=new Set()
  while(!seen.has(current)){
    seen.add(current)
    const next=acknowledged.get(current)??(aliases&&Object.hasOwn(aliases,current)?aliases[current]:undefined)
    if(!next||typeof next!=='string'||next===current)return current
    current=next
  }
  return id
}

/** Optimistic edits are serialized per item, while unrelated items stay usable.
 * Only an acknowledged item is reconciled; a stale whole-state response must
 * never erase another pending edit or freshly changed planner metadata. */
export function createRecordEdits({read, write, changed = () => {}, failed = () => {}}) {
  const queues = new Map(), failures = new Map(), waiters = []
  const clone = value => structuredClone(value)
  function signal() {
    changed([...queues.values()].reduce((count, queue) => count + queue.operations.length, 0))
    if (!queues.size) waiters.splice(0).forEach(resolve => resolve())
  }
  function visible(queue) {
    return queue.operations.reduce((record, operation) => {
      // Rebase a queued edge on the last server response, including changes
      // from other editors which were absent at click time.
      if (operation.project) operation.patch = operation.project(record)
      return {...record, ...operation.patch}
    }, clone(queue.acknowledged))
  }
  async function drain(id, queue) {
    while (queue.operations.length) {
      const operation = queue.operations[0]
      try {
        const acknowledged = await operation.save(clone(queue.acknowledged))
        if (!acknowledged || acknowledged.id !== id) throw new Error('Nextcloud did not return the updated item. Refresh to check the save.')
        queue.acknowledged = clone(acknowledged)
        queue.operations.shift()
        write(id, visible(queue))
        operation.resolve(true)
      } catch (error) {
        const operations = queue.operations.splice(0)
        failures.set(id, {baseline:clone(queue.acknowledged), operations:operations.map(({patch, save, project}) => ({patch, save, project}))})
        write(id, clone(queue.acknowledged))
        operations.forEach(operation => operation.resolve(false))
        failed(id, error, operations.map(operation => clone(operation.patch)))
      }
      if (!queue.operations.length) {
        queues.delete(id)
        queue.waiters?.forEach(resolve=>resolve())
      }
      signal()
    }
  }
  function enqueue(id, patch, save, project) {
    const current = read(id)
    if (!current) return Promise.resolve(false)
    failures.delete(id)
    let queue = queues.get(id), start = false
    if (!queue) { queue = {acknowledged: clone(current), operations: []}; queues.set(id, queue); start = true }
    const result = new Promise(resolve => queue.operations.push({patch: clone(patch), save, project, resolve}))
    write(id, visible(queue))
    signal()
    if (start) void drain(id, queue)
    return result
  }
  return {
    enqueue,
    protectedIds() { return [...new Set([...queues.keys(),...failures.keys()])] },
    retry(id, fresh) {
      const failure = failures.get(id)
      const operations = failure?.operations
      if (!operations?.length) return Promise.resolve(false)
      if (fresh) {
        if (!canRetryRecordEdit(failure.baseline, fresh, operations.map(operation => operation.patch))) return Promise.resolve(false)
        write(id, clone(fresh))
      }
      failures.delete(id)
      return Promise.all(operations.map(operation => enqueue(id, operation.patch, operation.save, operation.project))).then(results => results.every(Boolean))
    },
    canRetry(id, fresh) {
      const failure = failures.get(id)
      return Boolean(failure && canRetryRecordEdit(failure.baseline, fresh, failure.operations.map(operation => operation.patch)))
    },
    discard(id) { failures.delete(id) },
    idle(id) {
      if (id === undefined) return queues.size ? new Promise(resolve => waiters.push(resolve)) : Promise.resolve()
      const queue=queues.get(id)
      return queue ? new Promise(resolve => (queue.waiters??=[]).push(resolve)) : Promise.resolve()
    },
  }
}
