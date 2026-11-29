export const CALDAV_TAG_LIMIT: 100
export const CALDAV_TAG_LENGTH_LIMIT: 200
export function normalizeCalDavTags(value: undefined): undefined
export function normalizeCalDavTags(value: readonly string[]): string[]
export function normalizeCalDavTags(value: unknown): string[] | undefined
