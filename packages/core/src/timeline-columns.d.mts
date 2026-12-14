export type TimelineColumn = 'title' | 'status' | 'due'
export type TimelineColumnWidths = Record<TimelineColumn, number>
export function readTimelineColumnWidths(saved: unknown): Partial<TimelineColumnWidths>
export function timelineColumnLayout(options: {viewportWidth: number; defaultListWidth: number; narrowScreen?: boolean}, preferred?: Partial<TimelineColumnWidths>): {
  compact: boolean
  widths: TimelineColumnWidths
  total: number
  minimum: TimelineColumnWidths
  maximum: TimelineColumnWidths
}
