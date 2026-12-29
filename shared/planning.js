import { totalPeople } from './model.js'
import { accountImpact } from './accounts.js'
export const levels = [
  { value: 0.25, label: 'Minimal · 0.25' },
  { value: 0.5, label: 'Low · 0.5' },
  { value: 1, label: 'Medium · 1' },
  { value: 2, label: 'High · 2' },
  { value: 3, label: 'Massive · 3' },
]
export function estimateProblem(e) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return 'Enter a planning estimate.'
  if (!Number.isSafeInteger(e.reach) || e.reach < 1 || e.reach > 1e9)
    return 'Reach must be a positive whole number up to one billion.'
  if (!levels.some((l) => l.value === e.impact)) return 'Select an impact level.'
  if (!Number.isInteger(e.confidence) || e.confidence < 1 || e.confidence > 100)
    return 'Enter confidence as a whole number from 1 to 100.'
  if (!Number.isInteger(e.effort * 10) || e.effort < 0.1 || e.effort > 10000 || typeof e.effort !== 'number')
    return 'Enter 0.1 to 10,000 person-months, to one decimal place.'
  return ''
}
export const rice = (e) =>
  estimateProblem(e) ? null : (e.reach * e.impact * (e.confidence / 100)) / e.effort
export function planStats(selection, index, accounts) {
  const unique = new Map()
  let tenths = 0,
    unknown = 0
  for (const t of selection) {
    if (rice(t.estimate) === null) unknown++
    else tenths += Math.round(t.estimate.effort * 10)
    for (const f of index.get(t.id) || []) if (!f.archived) unique.set(f.id, f)
  }
  const rows = [...unique.values()]
  return {
    effort: tenths / 10,
    unknown,
    people: totalPeople(rows),
    reports: rows.length,
    impact: accountImpact(rows, accounts),
  }
}
