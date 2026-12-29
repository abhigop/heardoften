import { dayKey, totalPeople, linked } from './model.js'
export const launchWindows = [7, 14, 30]
export function moveDay(iso, offset) {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + offset)
  return d.toISOString().slice(0, 10)
}
export function indexThemes(items) {
  const result = new Map()
  for (const item of items)
    for (const id of new Set([item.themeId, ...(item.otherThemes || [])])) {
      if (!id) continue
      if (!result.has(id)) result.set(id, [])
      result.get(id).push(item)
    }
  return result
}

function period(rows, days) {
  const dates = new Set(days)
  const items = rows.filter((r) => dates.has(dayKey(r.createdAt)))
  const issues = items.filter((r) => r.sentiment === 'Negative').length
  return {
    days,
    items,
    total: items.length,
    customers: totalPeople(items),
    negative: issues,
    rate: items.length ? Math.round((issues * 100) / items.length) : null,
    urgent: items.filter((r) => ['High', 'Critical'].includes(r.urgency)).length,
  }
}
export function outcome(theme, rows, span = 14, today = dayKey(new Date())) {
  const launch = theme.releaseDate
  if (!launch) return null
  const elapsed = Math.round((Date.parse(today) - Date.parse(launch)) / 86400000)
  const n = Math.max(0, Math.min(elapsed - 1, span))
  const days = Array.from({ length: n }, (_, i) => i)
  const after = period(
    rows,
    days.map((i) => moveDay(launch, 1 + i)),
  )
  const before = period(
    rows,
    days.map((i) => moveDay(launch, i - n)),
  )
  const difference = after.rate == null || before.rate == null ? null : after.rate - before.rate
  return {
    n,
    span,
    launch,
    before,
    after,
    difference,
    small: Math.min(before.total, after.total) < 5,
    follow: rows.filter((f) => f.followUp === 'Requested').length,
  }
}
