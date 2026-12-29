import { totalPeople } from './model.js'
import { accountIndex, accountImpact } from './accounts.js'
import { summarizeRatings } from './ratings.js'
import { maskContacts } from './transcript.js'
import { themeEvidence } from './highlights.js'

export const briefDays = [7, 14, 30, 90]
export const rankings = ['Most reports', 'Biggest increase', 'Most urgent', 'Most customers']
export const briefScope = ['area', 'segment', 'source']
export const fromDate = (date, delta) =>
  new Date(Date.parse(date) + delta * 86400000).toISOString().slice(0, 10)
export const calendar = (zone) => {
  const fmt = new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    calendar: 'gregory',
  })
  return (value) => fmt.format(new Date(value))
}
export function quoteText(f, id) {
  const text = maskContacts(themeEvidence(f, id))
    .replace(/https?:\/\/[^\s]+/gi, '[link]')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length <= 240 ? text : text.slice(0, 237).trimEnd().toWellFormed() + '…'
}
function tally(rows, index) {
  const negative = rows.filter((f) => f.sentiment === 'Negative').length
  const ratings = rows.map((f) => f.rating)
  const nps = summarizeRatings(ratings, 'NPS')
  return {
    reports: rows.length,
    people: totalPeople(rows),
    companies: accountImpact(rows, index).companies,
    sources: new Set(rows.map((f) => f.source)).size,
    negative,
    negativePct: rows.length ? Math.round((negative * 100) / rows.length) : null,
    urgent: rows.filter((f) => ['High', 'Critical'].includes(f.urgency)).length,
    nps: nps.score,
    npsCount: nps.count,
    open: rows.filter((f) => f.followUp === 'Requested').length,
  }
}

export function briefSnapshot({ feedback, themes, accounts, members }, params, quotes = {}) {
  const { days, end, zone, rank, scope } = params
  const day = calendar(zone)
  const start = fromDate(end, 1 - days),
    prevStart = fromDate(start, -days)
  const prior = [],
    rows = [],
    dates = new Map(),
    groups = new Map(),
    sources = new Map()
  const index = accountIndex(accounts)
  const roster = new Map(members.map((m) => [m.id, m.name]))
  const topics = new Map(themes.filter((t) => !t.mergedInto).map((t) => [t.id, t]))
  for (let i = 0; i < days; i++) dates.set(fromDate(start, i), 0)
  for (const f of feedback) {
    if (f.archived || briefScope.some((k) => scope[k] && f[k] !== scope[k])) continue
    const when = day(f.createdAt)
    if (when < prevStart || when > end) continue
    const current = when >= start
    if (current) {
      rows.push(f)
      dates.set(when, dates.get(when) + 1)
      sources.set(f.source, (sources.get(f.source) || 0) + 1)
    } else prior.push(f)
    if (f.scoreOnly) continue
    for (const id of new Set([f.themeId, ...(f.otherThemes || [])])) {
      if (!topics.has(id)) continue
      if (!groups.has(id)) groups.set(id, { items: [], previous: 0 })
      const group = groups.get(id)
      if (current) group.items.push(f)
      else group.previous++
    }
  }
  const sortDate = (a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id)
  const themesNow = []
  for (const [id, { items, previous }] of groups) {
    if (!items.length) continue
    const theme = topics.get(id)
    const selected = items.find((f) => f.id === quotes[id])
    themesNow.push({
      id,
      title: theme.title,
      status: theme.status,
      owner: roster.get(theme.ownerId) || 'Unassigned',
      reports: items.length,
      people: totalPeople(items),
      urgent: items.filter((f) => ['High', 'Critical'].includes(f.urgency)).length,
      previous,
      delta: items.length - previous,
      ids: items.sort(sortDate).map((f) => f.id),
      quote: selected ? { text: quoteText(selected, id), id: selected.id } : null,
    })
  }
  const score = ({ reports, delta, urgent, people }) =>
    [reports, delta, urgent, people][rankings.indexOf(rank)]
  themesNow.sort((a, b) => score(b) - score(a) || b.reports - a.reports || (a.id < b.id ? -1 : 1))
  const top = themesNow.slice(0, 5)
  const other = [...sources.entries()].sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))
  return {
    ...params,
    start,
    prevStart,
    prevEnd: fromDate(start, -1),
    current: tally(rows, index),
    previous: tally(prior, index),
    ids: rows.sort(sortDate).map((f) => f.id),
    priorIds: prior.sort(sortDate).map((f) => f.id),
    series: [...dates],
    top,
    mix:
      other.length > 5
        ? [...other.slice(0, 4), ['Remaining sources', other.slice(4).reduce((n, [, count]) => n + count, 0)]]
        : other,
  }
}
