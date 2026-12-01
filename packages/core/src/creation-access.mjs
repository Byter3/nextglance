/** Draft access is a presentation capability. Submission always needs a live grant. */
export function creationAccess({allowDraft, implemented, verified, metadataWritable, destinationWritable, kind, independentNativeCreate=false}) {
  return {
    types: allowDraft ? implemented : verified,
    canSubmit: (metadataWritable || independentNativeCreate) && destinationWritable && verified.includes(kind),
  }
}
