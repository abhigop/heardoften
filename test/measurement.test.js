import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openStore } from '../server/store.js'
import { changeFeed } from '../server/changes.js'
import { readChanges } from '../shared/sync.js'
import { repeatGroups, repeatReason } from '../shared/repeats.js'
import { outcome, indexThemes } from '../shared/outcomes.js'
import { cohortMatrix } from '../shared/cohorts.js'
import { risingThemes, workQueues } from '../shared/work.js'
import { dayKey, filterItems } from '../shared/model.js'

const sample = (id, iso, overrides = {}) => ({
  id,
  createdAt: iso + 'T12:30:00',
  segment: 'Business',
  themeId: 't1',
  email: id + '@example.test',
  text: 'I lose all filters when refreshing a dashboard.',
  source: 'Intercom',
  sentiment: 'Negative',
  ...overrides,
})
const launch = { id: 't1', releaseDate: '2026-03-09', ownerId: 'alex', status: 'Shipped' }
const items = [
  sample('a', '2026-03-01'),
  sample('b', '2026-03-07', { otherThemes: ['t2', 't2'] }),
  sample('c', '2026-03-08', { urgency: 'High' }),
  sample('d', '2026-03-09'),
  sample('e', '2026-03-10', { rating: { kind: 'NPS', max: 10, value: 0 } }),
  sample('f', '2026-03-11', {
    email: 'e@example.test',
    sentiment: 'Positive',
    rating: { kind: 'NPS', max: 10, value: 10 },
  }),
  sample('g', '2026-03-12', { segment: 'SMB', rating: { kind: 'Stars', max: 5, value: 5 } }),
]
test('release windows compare equal full local days through DST and do not count launch day', () => {
  const result = outcome(launch, items, 14, '2026-03-12')
  assert.equal(result.n, 2)
  assert.deepEqual(
    result.before.items.map((i) => i.id),
    ['b', 'c'],
  )
  assert.equal(result.before.urgent, 1)
  assert.deepEqual(
    result.after.items.map((i) => i.id),
    ['e', 'f'],
  )
  assert.equal(result.after.customers, 1)
  assert.equal(result.difference, -50)
  assert.equal(result.small, true)
  assert.equal(outcome(launch, items, 7, '2026-03-10').n, 0)
  assert.equal(outcome(launch, items, 7, '2026-04-10').n, 7)
  assert.equal(outcome({}, items), null)
  assert.equal(indexThemes(items).get('t2').length, 1)
})
test('cohort totals are unique and ratios and NPS use only the correct denominators', () => {
  const all = cohortMatrix(items, 'themeId', 'segment', 'Reports')
  assert.equal(all.overall.value, 7)
  assert.equal(all.rows[0].value, 7)
  assert.equal(all.rows[1].value, 1)
  const one = cohortMatrix(items, 'themeId', 'source', 'NPS')
  assert.deepEqual(one.rows[0].values.get('Intercom'), { value: 0, base: 2 })
  assert.deepEqual(one.rows[1].values.get('Intercom'), { value: null, base: 0 })
  assert.equal(cohortMatrix(items, 'themeId', 'segment', 'Negative share').overall.value, 86)
  assert.equal(cohortMatrix(items, 'themeId', 'segment', 'Customers').overall.value, 6)
  assert.equal(cohortMatrix(items, 'themeId', 'segment', 'Urgent share').overall.value, 14)
})
test('a repost needs text and shared provenance, distinct people and short praise stay separate', () => {
  const a = items[0],
    b = { ...a, id: 'copy', source: 'Email' },
    c = { ...b, id: 'other', email: 'new@example.test' }
  assert.equal(repeatGroups([a, b, c]).length, 1)
  assert.equal(repeatReason(a, c), '')
  assert.equal(repeatReason({ ...a, text: 'Love it!' }, { ...b, text: 'Love it!' }), '')
  assert.equal(repeatGroups([a, { ...b, separateFrom: [a.id] }]).length, 0)
  assert.equal(repeatGroups([a, { ...b, archived: true }]).length, 0)
  assert.equal(repeatGroups([a, { ...b, scoreOnly: true }]).length, 0)
  const url = 'https://test.example/tickets/149'
  assert.ok(repeatReason({ ...a, url }, { ...b, url, email: '' }))
  assert.equal(repeatReason({ ...a, url }, { ...c, url }), '')
})
test('work queue inherits owners, avoids inflating trends and ignores the partial day', () => {
  const now = new Date('2026-03-12T13:00:00')
  const reports = items.map((item, i) => ({
    ...item,
    followUp: i === 0 ? 'Requested' : 'None',
    followUpDue: '2026-03-10',
  }))
  const queues = workQueues(
    {
      feedback: reports,
      user: { id: 'alex' },
      byId: { t1: launch },
      themes: [launch],
      work: { watches: [], mentions: [] },
    },
    false,
    now,
  )
  assert.equal(queues.follow.length, 1)
  assert.equal(queues.overdue.length, 1)
  assert.equal(queues.owned.length, 0)
  const [rising] = risingThemes(reports, [launch], now)
  assert.equal(rising.current.length, 5)
  assert.equal(rising.previous.length, 1)
  assert.equal(rising.voices, 4)
  assert.equal(
    risingThemes(
      reports.map((f) => ({ ...f, email: 'same@example.test' })),
      [launch],
      now,
    ).length,
    0,
  )
  assert.equal(filterItems(reports, { coverage: ['Unassigned'] }, { t1: launch }, 'alex').length, 0)
  const translated = { ...items[0], translation: 'Zurücksetzen' }
  assert.equal(filterItems([translated], { q: 'zurücksetzen' }, {}, 'alex').length, 1)
})

test('paged sync coalesces edits between pages and cancels when the signed-in identity changes', async (t) => {
  const store = openStore(':memory:')
  t.after(() => store.db.close())
  const s = store.scope('test')
  const feed = changeFeed(store.db)
  const user = { id: 'a', role: 'editor' }
  s.put('feedback', items[0])
  s.put('theme', launch)
  s.put('account', { id: 'a' })
  s.put('meta', { id: 'private' })
  store.scope('other').put('feedback', items[4])
  let requests = 0
  const request = async (url) => {
    const cursor = Number(new URL('https://example.test' + url).searchParams.get('since'))
    const data = feed(s.space, cursor, s.version(), 1)
    if (++requests === 1) s.put('feedback', { ...items[0], text: 'Changed during sync' })
    return { ...data, user }
  }
  const rows = await readChanges(
    request,
    0,
    user,
    () => true,
    () => {},
  )
  assert.equal(requests, 4)
  assert.equal(rows.feedback.length, 1)
  assert.equal(rows.feedback[0].text, 'Changed during sync')
  assert.equal(rows.themes.length, 1)
  assert.equal(rows.accounts.length, 1)
  assert.equal(rows.version, s.version())
  assert.deepEqual(
    await readChanges(
      request,
      0,
      { id: 'b', role: 'editor' },
      () => true,
      () => {},
    ),
    { reauth: true },
  )
  assert.equal(
    await readChanges(
      request,
      0,
      user,
      () => false,
      () => {},
    ),
    null,
  )
})
