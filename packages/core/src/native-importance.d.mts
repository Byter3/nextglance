export const HIGH_PRIORITY: 'High Priority'
export const HIGH_PRIORITY_COLOR: string
export function isHighTaskPriority(priority: unknown): boolean
export function taskImportanceFields(tags: string[], priority: number, marked: boolean): {tags: string[]; priority: number}
