import { dayKey, fields, filterItems, personKey, totalPeople } from './model.js'
import { briefSnapshot, fromDate, quoteText } from './brief.js'
import { indexThemes } from './outcomes.js'
import { validPeriod } from './search.js'

// Use the viewer's local calendar day. Advancing an instant by 24 hours would skip
// or repeat a day across a daylight saving change.
export function digestWeeks(today = dayKey(new Date()), requested) {
  const weekday = new Date(today + 'T12:00:00Z').getUTCDay()
  const sunday = fromDate(today, -(weekday || 7))
  const weeks = Array.from({ length: 12 }, (_, i) => fromDate(sunday, -7 * i))
  if (
    requested &&
    validPeriod([requested, sunday]) &&
    requested >= '1970-01-18' &&
    new Date(requested + 'T12:00:00Z').getUTCDay() === 0 &&
    !weeks.includes(requested)
  )
    weeks.push(requested)
  return weeks
}

// The weekly calendar replaces all time filters. Other constraints apply equally
// to both weeks and to the report links.
export function digestFilters(filters) {
  return Object.fromEntries(
    Object.entries(filters).filter(
      ([key, value]) =>
        Object.hasOwn(fields, key) && !['days', 'period', 'date'].includes(key) && value?.length,
    ),
  )
}

function problem(f) {
  return (
    !f.archived &&
    !f.scoreOnly &&
    !!f.text?.trim() &&
    f.category !== 'Praise' &&
    (['Bug', 'Performance', 'Usability'].includes(f.category) ||
      ['Negative', 'Mixed'].includes(f.sentiment) ||
      ['High', 'Critical'].includes(f.urgency))
  )
}

function clip(f, id) {
  return { id: f.id, source: f.source, text: quoteText(f, id) }
}

// Hold the same absolute and relative growth minimums as My work. Requiring an
// increase in distinct customers avoids turning one customer's retries into an alert.
export function emergingIssues(current, previous, byId, themeIds) {
  if (!previous.some((f) => !f.archived && !f.scoreOnly && f.text?.trim())) return []
  const before = indexThemes(previous.filter(problem))
  const alerts = []
  for (const [id, items] of indexThemes(current.filter(problem))) {
    const theme = byId[id]
    if (!theme || theme.mergedInto || (themeIds?.length && !themeIds.includes(id))) continue
    const prior = before.get(id) || []
    const change = items.length - prior.length
    if (change < 3 || change < prior.length * 0.4) continue
    const people = totalPeople(items)
    const priorPeople = totalPeople(prior)
    if (people < 2 || people <= priorPeople) continue
    const newest = items.reduce((a, b) => (a.createdAt > b.createdAt ? a : b))
    alerts.push({
      id,
      title: theme.title,
      reports: items.length,
      previous: prior.length,
      change,
      people,
      priorPeople,
      sources: new Set(items.map((f) => f.source)).size,
      sample: clip(newest, id),
    })
  }
  return alerts.sort((a, b) => b.change - a.change || b.people - a.people || a.id.localeCompare(b.id))
}

export function weeklyDigest({ feedback, byId, accounts, user }, filters, end) {
  const start = fromDate(end, -6)
  const scope = digestFilters(filters)
  const window = [
    new Date(fromDate(start, -7) + 'T00:00:00').getTime(),
    new Date(fromDate(end, 1) + 'T00:00:00').getTime(),
  ]
  const selected = filterItems(feedback, scope, byId, user.id, window).filter((f) => !f.archived)
  const themes = Object.values(byId).filter((t) => !scope.themeId?.length || scope.themeId.includes(t.id))
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  const summary = briefSnapshot(
    { feedback: selected, themes, accounts, members: [] },
    { days: 7, end, zone, rank: 'Most reports', scope: {} },
  )
  const lookup = new Map(selected.map((f) => [f.id, f]))
  const rows = summary.ids.map((id) => lookup.get(id))
  const prior = summary.priorIds.map((id) => lookup.get(id))
  const alerts = emergingIssues(rows, prior, byId, scope.themeId)
  const topics = summary.top.map((t) => ({
    ...t,
    sample: clip(lookup.get(t.ids[0]), t.id),
  }))
  const latest = rows.find((f) => !f.scoreOnly && f.text)
  const unnamed = rows.filter((f) => !personKey(f)).length
  const counts = new Map()
  for (const [samples, field] of [
    [rows, 'current'],
    [prior, 'previous'],
  ]) {
    for (const { source } of samples) {
      if (!counts.has(source)) counts.set(source, { source, current: 0, previous: 0 })
      counts.get(source)[field]++
    }
  }
  const mix = [...counts.values()].sort(
    (a, b) => b.current - a.current || b.previous - a.previous || a.source.localeCompare(b.source),
  )
  const newChannels = mix.filter((o) => !o.previous).map((o) => o.source)
  const silentChannels = mix.filter((o) => !o.current).map((o) => o.source)
  const notes = []
  if (!prior.some((f) => !f.scoreOnly && f.text?.trim()))
    notes.push('No written reports in the previous week. Growth alerts need a comparison period.')
  else {
    if (Math.min(rows.length, prior.length) < 10)
      notes.push('One week has fewer than 10 reports. Small changes may look large.')
    if (newChannels.length || silentChannels.length)
      notes.push(
        'The mix of sources changed. Check for imports or interrupted connections before interpreting growth.',
      )
  }
  if (unnamed)
    notes.push(
      unnamed +
        (unnamed === 1 ? ' report lacks' : ' reports lack') +
        ' an identified customer. These count toward volume but not identified customers.',
    )
  const unlinked = rows.filter((f) => !f.scoreOnly && !f.themeId).length
  if (unlinked)
    notes.push(
      unlinked +
        (unlinked === 1 ? ' written report has' : ' written reports have') +
        ' no primary theme. New issues may be underrepresented.',
    )
  const lead = alerts[0] || topics[0]
  const takeaway = alerts.length
    ? lead.title + ' saw the largest increase among emerging issues, up ' + lead.change + ' problem reports.'
    : lead
      ? lead.title +
        ' was ' +
        (topics[1]?.reports === lead.reports ? 'tied for the most' : 'the most') +
        ' reported theme, with ' +
        lead.reports +
        (lead.reports === 1 ? ' report.' : ' reports.')
      : ''
  return {
    ...summary,
    scope,
    alerts,
    topics,
    notes,
    takeaway,
    mix,
    latest: latest && clip(latest),
    newChannels,
    silentChannels,
  }
}

export function digestText(data) {
  const { current, previous, start, end, zone, scope, alerts, topics, notes } = data
  return [
    'Weekly feedback · ' + start + ' to ' + end + ' (' + zone + ')',
    Object.keys(scope).length ? 'Filtered view. Counts reflect this selection.' : 'All active feedback.',
    data.takeaway,
    'Reports · ' + current.reports + ' this week, ' + previous.reports + ' last week.',
    'Identified customers · ' + current.people + ' this week, ' + previous.people + ' last week.',
    'Companies · ' + current.companies + ' this week, ' + previous.companies + ' last week.',
    'Negative reports · ' + current.negative + ' this week, ' + previous.negative + ' last week.',
    'High or critical · ' + current.urgent + ' this week, ' + previous.urgent + ' last week.',
    ...alerts
      .slice(0, 3)
      .map(
        (t) =>
          'Emerging issue · ' +
          t.title +
          ' rose from ' +
          t.previous +
          ' to ' +
          t.reports +
          ' problem reports from ' +
          t.people +
          ' identified customers.',
      ),
    ...topics
      .slice(0, 3)
      .map(
        (t) =>
          'Theme · ' +
          t.title +
          ' · ' +
          t.reports +
          (t.reports === 1 ? ' report, ' : ' reports, ') +
          t.people +
          (t.people === 1 ? ' identified customer.' : ' identified customers.'),
      ),
    ...notes,
  ]
    .filter(Boolean)
    .join('\n')
}
