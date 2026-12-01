export function creationAccess<T extends string>(options: {
  allowDraft: boolean
  implemented: T[]
  verified: T[]
  metadataWritable: boolean
  independentNativeCreate?: boolean
  destinationWritable: boolean
  kind: T
}): {types: T[]; canSubmit: boolean}
