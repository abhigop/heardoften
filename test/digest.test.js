import test from 'node:test'
import assert from 'node:assert/strict'
import { digestFilters, digestText, digestWeeks, emergingIssues, weeklyDigest } from '../shared/digest.js'
import { filterItems } from '../shared/model.js'

const byId = {
  a: { id: 'a', title: 'Slow dashboards', ownerId: 'person' },
  b: { id: 'b', title: 'Slow charts' },
  c: { id: 'c', title: 'Merged', mergedInto: 'a' },
}
const make = (id, date = '2026-03-03', opts = {}) => ({
  id: String(id),
  createdAt: date + 'T12:00:00',
  text: 'Slow report. Reach me at someone@example.com',
  source: 'Slack',
  company: 'Acorn',
  area: 'Analytics',
  themeId: 'a',
  sentiment: 'Negative',
  person: 'User ' + id,
  ...opts,
})
const digest = (feedback, filters = {}) =>
  weeklyDigest(
    { feedback, byId, user: { id: 'person' }, accounts: [{ name: 'Acorn', aliases: ['Acorn Ltd'] }] },
    filters,
    '2026-03-08',
  )

test('weekly digest defaults to the last completed Monday to Sunday, including at year rollover', () => {
  assert.equal(digestWeeks('2026-01-04')[0], '2025-12-28')
  assert.equal(digestWeeks('2026-01-05')[0], '2026-01-04')
  assert.equal(digestWeeks('2026-01-06')[0], '2026-01-04')
  assert.equal(digestWeeks('2026-01-06', '2025-02-30').length, 12)
  assert.equal(digestWeeks('2026-01-06', '2026-01-11').length, 12)
  assert.equal(digestWeeks('2026-01-06', '2025-01-01').length, 12)
  assert.equal(digestWeeks('2026-01-06', '2025-01-05').at(-1), '2025-01-05')
})

test('weekly windows are local, aligned on the creation date and exclusive of the next week', () => {
  const at = (id, t) => make(id, undefined, { createdAt: new Date(t).toISOString() })
  const data = digest([
    at(1, '2026-02-22T23:59:59'),
    at(2, '2026-02-23T00:00:00'),
    at(3, '2026-03-01T23:59:59'),
    at(4, '2026-03-02T00:00:00'),
    at(5, '2026-03-08T23:59:59'),
    at(6, '2026-03-09T00:00:00'),
    make(7, undefined, { archived: true }),
  ])
  assert.deepEqual(data.ids, ['5', '4'])
  assert.deepEqual(data.priorIds, ['3', '2'])
  assert.deepEqual(
    data.series.map(([, n]) => n),
    [1, 0, 0, 0, 0, 0, 1],
  )
  assert.equal(data.prevStart, '2026-02-23')
  assert.equal(data.prevEnd, '2026-03-01')
})

test('filters, drill-downs, account aliases and independent people stay consistent', () => {
  const rows = [
    make(1, '2026-02-24'),
    make(2),
    make(3, undefined, { person: 'User 2', company: 'Acorn' }),
    make(4, undefined, { company: 'Acorn Ltd', urgency: 'Critical', followUp: 'Requested' }),
    make(5, undefined, { source: 'Email' }),
    make(6, undefined, { area: 'Mobile' }),
    make(7, undefined, { person: 'Anonymous', company: '' }),
    make(8, undefined, { text: 'Faster loading now' }),
  ]
  const filters = {
    scope: '2026-03-08',
    tab: 'digest',
    days: 30,
    period: ['2024-01-01', '2024-01-02'],
    area: ['Analytics'],
    ownerId: ['me'],
    source: ['Slack'],
    q: 'text:slow',
  }
  const data = digest(rows, filters)
  assert.deepEqual(data.scope, { area: ['Analytics'], ownerId: ['me'], source: ['Slack'], q: 'text:slow' })
  assert.equal(data.current.reports, 4)
  assert.equal(data.previous.reports, 1)
  assert.equal(data.current.people, 2)
  assert.equal(data.current.companies, 1)
  assert.equal(data.current.urgent, 1)
  assert.equal(data.current.open, 1)
  assert.equal(data.alerts.length, 1)
  assert.ok(data.notes.some((n) => n.includes('identified customer')))
  for (const [period, list] of [
    [[data.start, data.end], data.ids],
    [[data.prevStart, data.prevEnd], data.priorIds],
  ]) {
    const drill = filterItems(rows, { ...digestFilters(filters), period }, byId, 'person')
    assert.deepEqual(drill.map((f) => f.id).sort(), [...list].sort())
  }
})

test('alerts ignore praise, score-only responses, archived and merged themes, and one loud customer', () => {
  const prior = [make(0, '2026-02-23')]
  const repeats = [1, 2, 3, 4].map((id) => make(id, undefined, { person: 'One person' }))
  const excluded = [
    { category: 'Praise' },
    { scoreOnly: true },
    { archived: true },
    { sentiment: 'Positive' },
    { themeId: 'c' },
  ]
  assert.deepEqual(
    emergingIssues([...repeats, ...excluded.map((v, i) => make(10 + i, undefined, v))], prior, byId),
    [],
  )
  assert.deepEqual(emergingIssues(repeats, [], byId), [])
  assert.deepEqual(emergingIssues([make(1), make(2), make(3)], prior, byId), [])
  const samples = [1, 2, 3, 4].map((id) => make(id, undefined, { otherThemes: ['a', 'b', 'b', 'c'] }))
  const alerts = emergingIssues(samples, prior, byId)
  assert.deepEqual(
    alerts.map((t) => [t.id, t.previous, t.reports]),
    [
      ['b', 0, 4],
      ['a', 1, 4],
    ],
  )
  const filtered = digest([...samples, ...prior], { themeId: ['a'] })
  assert.deepEqual(
    filtered.topics.map((t) => t.id),
    ['a'],
  )
  assert.deepEqual(
    filtered.alerts.map((t) => t.id),
    ['a'],
  )
  assert.equal(filtered.current.reports, 4)
  const baseline = Array.from({ length: 10 }, (_, i) => make(i))
  assert.deepEqual(
    emergingIssues(
      [...baseline, ...samples.slice(0, 3).map((f) => ({ ...f, otherThemes: [], person: 'Other' }))],
      baseline,
      byId,
    ),
    [],
  )
})

test('quality caveats, evidence and copied summary distinguish no baseline from genuine changes', () => {
  const unlinked = make(22, undefined, { themeId: null })
  const noPrior = digest([unlinked, make(23, undefined, { scoreOnly: true, text: 'NPS 1' })])
  assert.equal(noPrior.current.reports, 2)
  assert.equal(noPrior.topics.length, 0)
  assert.equal(noPrior.latest.id, '22')
  assert.ok(noPrior.notes.some((n) => n.includes('comparison period')))
  assert.ok(noPrior.notes.some((n) => n.includes('no primary theme')))
  const coverage = digest([make(1, '2026-02-24', { source: 'Zendesk' }), make(2), make(3)])
  assert.deepEqual(coverage.silentChannels, ['Zendesk'])
  assert.deepEqual(coverage.newChannels, ['Slack'])
  assert.ok(coverage.notes.some((n) => n.includes('fewer than 10')))
  assert.match(coverage.topics[0].sample.text, /\[email\]/)
  assert.match(digestText(coverage), /Slow dashboards/)
  assert.doesNotMatch(digestText(coverage), /Reach me|someone@|User 2|Acorn/)
  assert.equal(digest([]).current.reports, 0)
})
