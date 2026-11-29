/** Draft access is a presentation capability. Submission always needs a live grant. */
export function creationAccess({allowDraft, implemented, verified, metadataWritable, destinationWritable, kind}) {
  return {
    types: allowDraft ? implemented : verified,
    canSubmit: metadataWritable && destinationWritable && verified.includes(kind),
  }
}
