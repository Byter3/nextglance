export function creationAccess<T extends string>(options: {
  allowDraft: boolean
  implemented: T[]
  verified: T[]
  metadataWritable: boolean
  destinationWritable: boolean
  kind: T
}): {types: T[]; canSubmit: boolean}
