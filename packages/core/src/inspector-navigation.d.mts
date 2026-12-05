export type InspectorTab = 'Details' | 'Schedule' | 'Dependencies' | 'Attachments' | 'Comments'
export function inspectorTabs(kind: string, hasAttachments?: boolean): InspectorTab[]
