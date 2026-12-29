import { totalPeople } from './model.js'
import { summarizeRatings } from './ratings.js'

export const groupBys = ['themeId', 'area', 'category']
export const comparedBy = ['segment', 'source', 'sentiment', 'urgency']
export const measures = ['Reports', 'Customers', 'Negative share', 'Urgent share', 'NPS']
function metric(items, measure) {
  const n = items.length
  if (measure === 'Customers') return { value: totalPeople(items), base: n }
  if (measure === 'NPS') {
    const { count, score } = summarizeRatings(
      items.map((i) => i.rating),
      'NPS',
    )
    return { value: score, base: count }
  }
  if (measure.endsWith('share')) {
    const amount = items.filter((f) =>
      measure === 'Negative share' ? f.sentiment === 'Negative' : ['High', 'Critical'].includes(f.urgency),
    ).length
    return { value: n ? Math.round((amount * 100) / n) : null, base: n }
  }
  return { value: n, base: n }
}
export function cohortMatrix(items, rowKey, columnKey, measure, themeIds = []) {
  const cols = new Map(),
    groups = new Map()
  for (const f of items) {
    const c = f[columnKey] || 'none'
    if (!cols.has(c)) cols.set(c, [])
    cols.get(c).push(f)
    for (const k of new Set(
      rowKey === 'themeId' ? [f.themeId || 'none', ...(f.otherThemes || [])] : [f[rowKey] || 'none'],
    )) {
      if (rowKey === 'themeId' && themeIds.length && !themeIds.includes(k)) continue
      if (!groups.has(k)) groups.set(k, { members: [], byCol: new Map() })
      const g = groups.get(k)
      g.members.push(f)
      if (!g.byCol.has(c)) g.byCol.set(c, [])
      g.byCol.get(c).push(f)
    }
  }
  const columns = [...cols]
    .sort((a, b) => b[1].length - a[1].length)
    .map(([key, list]) => ({ key, n: list.length, ...metric(list, measure) }))
  let max = 1
  const rows = [...groups]
    .map(([key, { members, byCol }]) => {
      const values = new Map()
      for (const [c, list] of byCol) {
        const cell = metric(list, measure)
        max = Math.max(max, cell.value ?? 0)
        values.set(c, cell)
      }
      return { key, n: members.length, values, ...metric(members, measure) }
    })
    .sort((a, b) => b.n - a.n)
  return { columns, rows, max, overall: metric(items, measure) }
}
