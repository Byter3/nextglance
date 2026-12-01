export type InspectorTab = 'Details' | 'Schedule' | 'Links' | 'Attachments' | 'Comments'
export function inspectorTabs(kind: string, hasAttachments?: boolean): InspectorTab[]
