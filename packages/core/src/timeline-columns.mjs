const columns = ['title', 'status', 'due']
const sum = widths => widths.title + widths.status + widths.due

export function readTimelineColumnWidths(saved) {
  const widths = {}
  for (const column of columns) {
    const value = saved?.[column]
    if (Number.isFinite(value) && value > 0) widths[column] = Math.round(value)
  }
  return widths
}

/** Leave part of the date grid visible, including when restoring a wide layout on a phone. */
export function timelineColumnLayout({viewportWidth, defaultListWidth, narrowScreen}, preferred) {
  const available = Math.max(1, Math.round(viewportWidth - Math.min(200, viewportWidth * .45)))
  const compact = viewportWidth < 600
  const minimum = {title: Math.min(96, available), status: compact ? 0 : 48, due: compact ? 0 : 52}
  const status = compact ? 0 : narrowScreen ? 96 : 108
  const due = compact ? 0 : narrowScreen ? 72 : 78
  const defaults = {title: defaultListWidth - status - due, status, due}
  const widths = {...defaults, ...readTimelineColumnWidths(preferred)}
  for (const column of columns) {
    widths[column] = compact && column !== 'title' ? 0 : Math.min(available, Math.max(minimum[column], widths[column]))
  }
  const total = sum(widths)
  if (total > available) {
    const scale = (available - sum(minimum)) / (total - sum(minimum))
    for (const column of columns) widths[column] = minimum[column] + Math.floor((widths[column] - minimum[column]) * scale)
    widths.title += available - sum(widths)
  }
  const maximum = {...widths}
  for (const column of columns) maximum[column] += available - sum(widths)
  return {compact, widths, total: sum(widths), minimum, maximum}
}
