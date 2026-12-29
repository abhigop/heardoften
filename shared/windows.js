import { dateWindow, dayKey } from './model.js'
import { validPeriod } from './search.js'

// Count calendar days in UTC for arithmetic, then build the actual interval
// at local midnight. This also handles a region's spring and autumn changes.
export function comparisonRange(filters, now = new Date(), maxDays = Infinity) {
  const dates = filters.period
  const span = validPeriod(dates) ? 1 + (Date.parse(dates[1]) - Date.parse(dates[0])) / 86400000 : 0
  if (span && span <= maxDays) {
    const start = new Date(dates[0] + 'T00:00:00'),
      end = new Date(dates[1] + 'T00:00:00')
    end.setDate(end.getDate() + 1)
    const before = new Date(start)
    before.setDate(before.getDate() - span)
    return {
      days: span,
      range: [+start, +end],
      lastRange: [+before, +start],
      partial: dates[1] === dayKey(now),
      custom: true,
    }
  }
  const days = filters.days || 30
  return {
    days,
    range: dateWindow(days, 0, now),
    lastRange: dateWindow(days, days, now),
    partial: true,
    custom: false,
  }
}
