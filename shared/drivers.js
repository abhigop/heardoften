import { dateWindow, dayKey, totalPeople, linked } from './model.js'

const share = ({ count, total }) => (total ? count / total : null)
function summarize(all, id) {
  const rows = all.filter((r) => linked(r, id))
  return {
    total: all.length,
    count: rows.length,
    people: totalPeople(rows),
    sources: new Set(rows.map((f) => f.source)).size,
  }
}
function contrast(older, recent) {
  const before = share(older),
    after = share(recent)
  return {
    older,
    recent,
    before,
    after,
    delta: recent.count - older.count,
    points: before == null || after == null ? null : (after - before) * 100,
  }
}
function period([start, end]) {
  return [dayKey(start), dayKey(end - 1)]
}
export function drivers(rows, id, days = 30, key = 'source', now = new Date()) {
  const recent = dateWindow(days, 1, now),
    older = dateWindow(days, days + 1, now)
  const past = [],
    current = []
  const groups = new Map()
  for (const r of rows) {
    const stamp = Date.parse(r.createdAt)
    if (r.scoreOnly || r.archived || !(stamp >= older[0] && stamp < recent[1])) continue
    const name = r[key] || 'none'
    if (!groups.has(name)) groups.set(name, { old: [], now: [] })
    const group = groups.get(name)
    if (stamp < recent[0]) {
      past.push(r)
      group.old.push(r)
    } else {
      current.push(r)
      group.now.push(r)
    }
  }
  const compare = (a, b) => contrast(summarize(a, id), summarize(b, id))
  const items = [...groups]
    .map(([name, g]) => ({ name, ...compare(g.old, g.now) }))
    .filter((d) => d.older.count || d.recent.count)
  items.sort(
    (a, b) =>
      Math.abs(b.delta) - Math.abs(a.delta) ||
      b.recent.count - a.recent.count ||
      a.name.localeCompare(b.name),
  )
  return { ...compare(past, current), items, dates: { older: period(older), recent: period(recent) } }
}
