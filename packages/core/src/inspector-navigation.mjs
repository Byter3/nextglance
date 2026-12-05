export function inspectorTabs(kind, hasAttachments = false) {
  const workOrEvent = ['task', 'card', 'event'].includes(kind)
  const tabs = ['Details']
  if (workOrEvent) tabs.push('Schedule')
  tabs.push('Dependencies')
  if (workOrEvent || kind === 'note' || hasAttachments) tabs.push('Attachments')
  if (kind === 'card') tabs.push('Comments')
  return tabs
}
