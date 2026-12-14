export const HIGH_PRIORITY = 'High Priority'
export const HIGH_PRIORITY_COLOR = '#d74a4a'

export function isHighTaskPriority(priority) {
  return Number.isInteger(priority) && priority >= 1 && priority <= 4
}

export function taskImportanceFields(tags, priority, marked) {
  if (marked) {
    return {
      tags: tags.includes(HIGH_PRIORITY) ? tags : [...tags, HIGH_PRIORITY],
      priority: isHighTaskPriority(priority) ? priority : 1,
    }
  }
  return {
    tags: tags.filter(tag => tag !== HIGH_PRIORITY),
    priority: isHighTaskPriority(priority) ? 0 : priority,
  }
}
