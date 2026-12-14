import {validNoteFolder} from './notes-view.mjs'
import {normalizeWidgetConfig} from './widgets.mjs'

export const floatingWindowPages = Object.freeze(['overview', 'calendar', 'timeline', 'board', 'list', 'notes'])
const optionKeys = ['noteId','noteFolder','sourceMode','collectionIds','kinds','statusIds','projectIds','tagNames','assignment','includeUnassigned','showCompleted',
  'query','dateRange','hideUnscheduled','showPriorityQuadrant','groupLinkedTasks','groupBy','sort','boardMode','calendarLayout','transparency','density','theme','creationDefaults']

/** Project with the host's actual account and revision. Saved definitions never supply either identity. */
export function floatingWindowConfig(draft, accountKey, generation = 1) {
  const options = draft.options || {}
  const config = normalizeWidgetConfig({...options, title:draft.title, scopeId:draft.scopeId, page:draft.page,
    kinds:options.kinds ?? (draft.page === 'calendar' ? ['event','task','card'] : undefined),
    version:1, widgetId:1, accountKey, generation})
  if (!config) throw new Error('Invalid floating window settings.')
  return {...config, boardMode:['native','unified'].includes(options.boardMode) ? options.boardMode : 'auto'}
}

/** Validate renderer input before the host resolves its current account and Space. */
export function normalizeFloatingWindowDraft(input) {
  if (!input || !floatingWindowPages.includes(input.page)) return null
  const {scopeId, title} = input
  if (typeof scopeId !== 'string' || !scopeId.trim() || scopeId.length > 512 ||
      ['__proto__','constructor','prototype'].includes(scopeId) ||
      typeof title !== 'string' || !title.trim() || title.trim().length > 80 ||
      /[\u0000-\u001f\u007f]/.test(scopeId + title)) return null
  const draft = {title:title.trim(), page:input.page, scopeId}
  if (input.options === undefined) return draft
  const options = input.options
  if (!options || ![Object.prototype,null].includes(Object.getPrototypeOf(options))) return null
  if (options.showPriorityQuadrant!==undefined && typeof options.showPriorityQuadrant!=='boolean') return null
  for (const key of ['collectionIds','kinds','statusIds','projectIds','tagNames']) {
    if (Object.hasOwn(options,key) && (!Array.isArray(options[key]) || options[key].length > 5000 ||
      options[key].some(value => typeof value !== 'string' || !value.trim() || value.length > 512 || value.includes('\0')))) return null
  }
  if(options.noteFolder!==undefined && (input.page!=='notes' || options.noteId!==undefined || !validNoteFolder(options.noteFolder)))return null
  if (options.noteId !== undefined && (input.page !== 'notes' || typeof options.noteId !== 'string' ||
      !options.noteId.trim() || options.noteId.length > 512 || /[\u0000-\u001f\u007f]/.test(options.noteId) ||
      ['__proto__','constructor','prototype'].includes(options.noteId))) return null
  if (options.sourceMode !== undefined && !['all','selected'].includes(options.sourceMode)) return null
  if (options.kinds?.some(kind=>!(input.page==='notes'?['note']:['event','task','card']).includes(kind))) return null
  for (const key of ['collectionIds','statusIds','projectIds']) {
    if (options[key]?.some(value=>['__proto__','constructor','prototype'].includes(value))) return null
  }
  const normalized = floatingWindowConfig({...draft,options}, 'settings')
  draft.options = Object.fromEntries(optionKeys.filter(key=>Object.hasOwn(options,key) && normalized[key] !== undefined).map(key=>[key,normalized[key]]))
  return draft
}
