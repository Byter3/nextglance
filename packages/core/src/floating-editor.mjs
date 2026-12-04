import {organizationTagKey} from './organization-tags.mjs'

const sourceNames = {event:'Calendar', task:'Task list', card:'Deck board',note:'Notes folder'}

function withUnavailable(options, selected, label) {
  const known = new Set(options.map(option => option.id))
  return [...options, ...selected.filter(id => !known.has(id)).map(id => ({id, title:label}))]
}

/** Match saved IDs even when their collection, tag or destination is temporarily absent. */
export function floatingEditorChoices(catalog, config) {
  const inScope = catalog.sources.filter(source => (config.page === 'notes' ? source.kind === 'note' : source.kind !== 'note') && (config.scopeId === 'all' || source.scopeIds.includes(config.scopeId)))
  const sources = inScope.map(source => ({
    id:source.id, title:source.title, detail:sourceNames[source.kind], color:source.color,
  }))
  const statuses = catalog.statuses.filter(status => status.scopeId === config.scopeId)
  const savedTagNames = new Map(config.tagNames.map(name=>[organizationTagKey(name),name]))
  const tags = catalog.tags.map(tag => ({id:savedTagNames.get(organizationTagKey(tag.title)) ?? tag.title, ...tag}))
  const destinations = {}
  for (const kind of Object.keys(sourceNames)) {
    const targets = []
    for (const source of inScope) {
      if (source.kind !== kind || source.readonly || (config.sourceMode === 'selected' && !config.collectionIds.includes(source.id))) continue
      if (kind === 'card') {
        for (const stack of source.stacks ?? []) targets.push({title:source.title+' · '+stack.title, target:{collectionId:source.id, stackId:stack.id}})
      } else {
        targets.push({title:source.title, target:{collectionId:source.id}})
      }
    }
    const saved = config.creationDefaults[kind]
    if (saved && !targets.some(row => row.target.collectionId === saved.collectionId && row.target.stackId === saved.stackId)) {
      targets.push({title:'Unavailable destination', target:saved})
    }
    destinations[kind] = targets
  }
  return {
    sources:withUnavailable(sources, config.collectionIds, 'Unavailable source'),
    statuses:withUnavailable(statuses, config.statusIds, 'Unavailable status'),
    tags:withUnavailable(tags, config.tagNames, 'Unavailable tag'),
    savedGroups:config.projectIds.map(id => catalog.projects.find(group => group.id === id)?.title ?? 'Unavailable group'),
    destinations,
  }
}
