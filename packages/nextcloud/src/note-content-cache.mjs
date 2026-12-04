// Only retain bodies which can be matched to a server-issued note revision.
// The inventory keeps its own budget so evicting text never loses a list cursor.
export class NoteContentCache {
  #entries = new Map()
  #bytes = 0

  get(id, etag) {
    const saved = this.#entries.get(String(id))
    return saved && saved.etag === etag ? saved.content : undefined
  }

  put(id, etag, content) {
    if (!etag || typeof content !== 'string') return
    const key = String(id), previous = this.#entries.get(key)
    if (previous?.etag === etag && previous.content === content) return
    this.delete(key)
    const bytes = 2 * content.length + 128
    if (bytes > 8 * 1024 * 1024) return
    this.#entries.set(key, {etag, content, bytes})
    this.#bytes += bytes
    while (this.#entries.size > 256 || this.#bytes > 8 * 1024 * 1024) this.delete(this.#entries.keys().next().value)
  }

  delete(key) {
    const entry = this.#entries.get(key)
    if (entry) {
      this.#bytes -= entry.bytes
      this.#entries.delete(key)
    }
  }

  retain(rows) {
    for (const [id, entry] of this.#entries) if (rows.get(id)?.etag !== entry.etag) this.delete(id)
  }

  clear() {
    this.#entries.clear()
    this.#bytes = 0
  }
}
