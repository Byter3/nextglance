import {jsonEqual} from '@nextspace/nextcloud-client/runtime.mjs'
import {sections, fragments, sourceArchivePartText, sourceArchiveBaseline} from './segmented-source-archive.mjs'

/** Reuse fragments of the validated opposite SQLite slot. All references are
 * fenced by that slot's native revision when publication commits. */
export function headlessArchiveParts(value, generation, slot, previous) {
  const baseline = previous ? sourceArchiveBaseline(previous,generation-1) : undefined
  const parts = []
  for (const piece of sections(value,generation)) {
    const saved = baseline?.get(piece.key)
    if (saved && saved.prefix === piece.prefix && saved.text === piece.text && jsonEqual(saved.item,piece.item)) {
      const last = parts.at(-1)
      if (Array.isArray(last) && last[0]+last[1] === saved.start) last[1] += saved.length
      else parts.push([saved.start,saved.length])
    } else {
      for (const text of fragments(sourceArchivePartText(piece))) parts.push(text)
    }
  }
  return {slot,parts}
}
