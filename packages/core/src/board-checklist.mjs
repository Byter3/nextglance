import MarkdownIt from 'markdown-it'
import {markdownTasks} from './markdown.mjs'

const parser = new MarkdownIt({html:false})
export const normalizeTaskLabel = value => String(value??'').normalize('NFKC').toLowerCase().replace(/\s+/gu,' ').trim()
const checklistCache = new WeakMap()
export function cardChecklistRows(card) {
  const cached = checklistCache.get(card)
  if (cached && cached.body === card.body) return cached.rows
  const rows = parsedChecklistRows(card.body||'').map(row=>({...row,normalized:normalizeTaskLabel(row.label)}))
  checklistCache.set(card,{body:card.body,rows})
  return rows
}
function label(tokens) {
  return tokens.map(token => token.type === 'softbreak' || token.type === 'hardbreak' ? ' '
    : token.children ? label(token.children)
    : token.type === 'text' || token.type === 'code_inline' ? token.content : '').join('')
}

/** A display projection of native Markdown markers, never separate task records. */
export function checklistTaskLabel(text) {
  return label(parser.parseInline(text, {})).trim()
}

export function boardChecklist(body) {
  const tasks = parsedChecklistRows(body).map(task => ({...task, label:task.label || 'Checklist item'}))
  return {tasks, completed:tasks.filter(task => task.checked).length, total:tasks.length}
}

export function parsedChecklistRows(body) {
  return markdownTasks(body).map(task => ({...task, label:checklistTaskLabel(task.text)}))
}
