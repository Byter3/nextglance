// The worker message port already detached these public rows from the controller.
// The App replaces a record when editing it. Give it its own array and envelope,
// and share only rows whose entire contents are immutable.
export function createViewSnapshotReader() {
  const immutable = new WeakSet()
  const visiting = new WeakSet()
  const immutableLists = new WeakSet()

  function freezeData(value) {
    if (value === null || typeof value !== 'object' || immutable.has(value)) return true
    const prototype = Object.getPrototypeOf(value)
    if (visiting.has(value) || (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null)) return false
    visiting.add(value)
    const plain = Object.values(value).every(freezeData)
    visiting.delete(value)
    if (plain) {
      Object.freeze(value)
      immutable.add(value)
    }
    return plain
  }

  function viewRows(rows) {
    if (!immutableLists.has(rows)) {
      // Objects with mutable internal slots (e.g. Date) still need a private copy.
      if (!rows.every(freezeData)) return rows.map(row => freezeData(row) ? row : structuredClone(row))
      immutableLists.add(rows)
    }
    return rows.slice()
  }

  return state => {
    const {records, collections, ...envelope} = state
    return {...structuredClone(envelope), records: viewRows(records), collections: viewRows(collections)}
  }
}
