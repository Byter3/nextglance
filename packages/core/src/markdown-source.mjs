/** Textareas expose a single LF for each native line ending. */
export function textareaMarkdown(source) {
  return source.replace(/\r\n?/g, '\n')
}

/** Preserve the literal source outside the edited span, including mixed line endings. */
export function applyTextareaEdit(source, edited) {
  if (!source.includes('\r')) return edited
  let from = 0, start = 0
  while (from < source.length && start < edited.length) {
    const character = source[from]
    if ((character === '\r' ? '\n' : character) !== edited[start]) break
    from += source.startsWith('\r\n', from) ? 2 : 1
    start++
  }
  let to = source.length, end = edited.length
  while (to > from && end > start) {
    const character = source[to - 1]
    if ((character === '\r' ? '\n' : character) !== edited[end - 1]) break
    to -= character === '\n' && source[to - 2] === '\r' ? 2 : 1
    end--
  }
  const replacement = edited.slice(start, end)
  let inserted = replacement
  if (replacement.includes('\n')) {
    const breaks = /\r\n?|\n/
    const nearby = source.slice(from).match(breaks) || source.match(breaks)
    inserted = replacement.replaceAll('\n', nearby[0])
  }
  return source.slice(0, from) + inserted + source.slice(to)
}
