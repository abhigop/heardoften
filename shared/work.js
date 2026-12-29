import { owners, linked, dateWindow, dayKey, totalPeople } from './model.js'

export function risingThemes(rows, themes, now = new Date()) {
  const [start, end] = dateWindow(7, 1, now)
  const [before] = dateWindow(7, 8, now)
  const counts = new Map()
  for (const r of rows) {
    const at = Date.parse(r.createdAt)
    if (at < before || at >= end || r.scoreOnly || r.archived) continue
    for (const id of new Set([r.themeId, ...(r.otherThemes || [])])) {
      if (!id) continue
      if (!counts.has(id)) counts.set(id, { current: [], previous: [] })
      counts.get(id)[at < start ? 'previous' : 'current'].push(r)
    }
  }
  return themes
    .flatMap((t) => {
      const group = counts.get(t.id)
      if (!group) return []
      const { current, previous } = group
      const increase = current.length - previous.length
      const voices = totalPeople(current)
      if (increase < 3 || increase < previous.length * 0.4 || voices < 2) return []
      return [{ theme: t, current, previous, voices, increase }]
    })
    .sort((a, b) => b.increase - a.increase || b.voices - a.voices)
}

export function workQueues(
  { feedback, themes, user, byId, work, views = [] },
  team = false,
  now = new Date(),
) {
  const mine = (id) => team || id === user.id
  const relevant = feedback.filter((f) => mine(owners(f, byId)))
  const review = relevant.filter((f) => !f.reviewed)
  const follow = relevant
    .filter((f) => f.followUp === 'Requested')
    .sort(
      (a, b) =>
        (a.followUpDue || 'z').localeCompare(b.followUpDue || 'z') || a.createdAt.localeCompare(b.createdAt),
    )
  const overdue = follow.filter((f) => f.followUpDue && f.followUpDue < dayKey(now))
  const owned = themes.filter((t) => mine(t.ownerId) && !['Closed', 'Shipped'].includes(t.status))
  const watching = work.watches
    .flatMap((w) => {
      const t = byId[w.id]
      if (!t || t.mergedInto) return []
      const incoming = feedback.filter((f) => linked(f, w.id) && f.receivedAt > w.seen)
      const changed = t.updatedAt > w.seen
      return [
        { theme: t, incoming, changed, notes: w.notes, unread: !!(changed || incoming.length || w.notes) },
      ]
    })
    .sort((a, b) => Number(b.unread) - Number(a.unread))
  const alerts = views.filter((v) => v.alerts)
  const mentions = work.mentions
  return {
    review,
    follow,
    overdue,
    owned,
    watching,
    mentions,
    alerts,
    count:
      alerts.filter((v) => v.incoming?.length).length +
      mentions.length +
      watching.filter((w) => w.unread).length +
      overdue.length,
  }
}
