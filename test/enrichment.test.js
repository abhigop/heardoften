import test from 'node:test'
import assert from 'node:assert/strict'
import { openStore } from '../server/store.js'
import { analyze } from '../server/engine.js'
import { assessDraft, applyDraft } from '../server/enrichment.js'
import { relatedReports } from '../server/related.js'
import { discover } from '../server/discovery.js'
import { repeatGroups } from '../shared/repeats.js'

const original = 'El panel tarda mucho en cargar.'
const translated = 'Our dashboard is slow to load.'
function fixture(t) {
  const store = openStore(':memory:')
  t.after(() => store.db.close())
  const scope = store.scope('team')
  const add = (patch = {}) =>
    scope.put('feedback', {
      id: 'f',
      text: original,
      title: '',
      company: 'Birch',
      source: 'Chat',
      person: 'Sam',
      tags: [],
      otherThemes: [],
      supplied: [],
      reviewed: false,
      archived: false,
      ownerId: null,
      createdAt: '2026-06-01T06:00:00Z',
      themeId: null,
      receivedVersion: scope.version() + 1,
      area: 'Other',
      category: 'Other',
      urgency: 'Low',
      sentiment: 'Neutral',
      ...patch,
    })
  const theme = (id, patch = {}) =>
    scope.put('theme', {
      id,
      area: 'Reporting',
      title: 'Slow dashboard loading',
      ...patch,
    })
  const rule = (then, patch = {}) =>
    scope.put('rule', {
      id: 'r',
      name: 'Dashboard cases',
      enabled: true,
      when: { phrases: ['dashboard'] },
      then,
      createdAt: '2026-05-01T00:00:00Z',
      ...patch,
    })
  return { store, scope, add, theme, rule }
}
function draft(f, patch = {}) {
  return {
    id: f.id,
    version: f.version,
    quote: f.text,
    language: 'Spanish',
    translation: translated,
    category: 'Performance',
    area: 'Reporting',
    urgency: 'Medium',
    sentiment: 'Negative',
    ...patch,
  }
}

test('agreement points are deterministic and ignore unknown classifications and redaction tokens', (t) => {
  const { add } = fixture(t)
  const f = add()
  const score = (patch) => assessDraft(f, draft(f, patch))
  assert.equal(score({}).confidence, 100)
  assert.equal(score({}).eligible, true)
  assert.match(score({}).reason, /Local labels agree/)
  assert.equal(score({ category: 'Bug' }).confidence, 65)
  assert.equal(score({ area: 'Billing' }).confidence, 70)
  assert.equal(score({ urgency: 'High' }).confidence, 80)
  assert.equal(score({ sentiment: 'Mixed' }).confidence, 85)
  const vague = score({
    translation: '[email] [hidden] Received today.',
    category: 'Other',
    area: 'Other',
    urgency: 'Low',
    sentiment: 'Neutral',
  })
  assert.equal(vague.confidence, 35)
  assert.equal(vague.eligible, false)
  const english = add({ text: translated })
  assert.equal(assessDraft(english, draft(english, { language: 'English', translation: '' })).confidence, 100)
})

test('serious conflicts cannot be auto-applied even if the numerical threshold is low', (t) => {
  const { scope, add } = fixture(t)
  for (const patch of [
    { sentiment: 'Positive' },
    { urgency: 'Critical' },
    { category: 'Praise' },
    { translation: 'The site is down.', urgency: 'Medium' },
    { quote: 'Invented quote' },
    { area: 'Unrecognized' },
  ]) {
    const f = add()
    const d = draft(f, patch)
    assert.equal(assessDraft(f, d).eligible, false)
    assert.throws(() => applyDraft(scope, f, d, 'Automation', true), { status: 409 })
    assert.deepEqual(scope.get('feedback', f.id), f)
  }
  for (const urgency of ['High', 'Critical']) {
    const f = add({ urgency })
    assert.equal(assessDraft(f, draft(f)).eligible, false)
    const { record } = applyDraft(scope, f, draft(f), 'Reviewer', false)
    assert.equal(record.urgency, urgency)
    assert.equal(record.translation, translated)
    assert.ok(record.supplied.includes('translation'))
    assert.ok(!record.supplied.includes('urgency'))
  }
})

test('verified translation enriches search, matches a distinct existing theme and leaves the source intact', (t) => {
  const { store, scope, add, theme } = fixture(t)
  theme('old', { mergedInto: 'active' })
  theme('active')
  const f = add({ title: 'Panel principal', rating: { value: 4, kind: 'Stars', max: 5 }, tags: ['Imported'] })
  const d = draft(f, { ownerId: 'model-supplied', archive: true, themeId: 'wrong', text: 'replacement' })
  const { record, fields } = applyDraft(scope, f, d, 'Automation', true)
  assert.equal(record.themeId, 'active')
  assert.ok(record.matchScore >= 0.8)
  assert.ok(record.matchReasons.length)
  assert.equal(record.translation, translated)
  assert.equal(record.suggestedTitle, analyze({ text: translated }).title)
  assert.deepEqual(record.tags, ['Imported', 'Dashboards', 'Performance'])
  for (const k of ['category', 'area', 'urgency', 'sentiment']) assert.equal(record[k], d[k])
  for (const k of [
    'text',
    'title',
    'rating',
    'ownerId',
    'receivedVersion',
    'archived',
    'reviewed',
    'supplied',
    'source',
    'createdAt',
  ])
    assert.deepEqual(record[k], f[k])
  assert.ok(fields.includes('themeId'))
  const entries = store.db.prepare('SELECT actor,action,detail FROM history WHERE subject=?').all(f.id)
  assert.equal(entries.length, 1)
  assert.equal(entries[0].actor, 'Automation')
  assert.ok(entries[0].detail.includes('translation'))
  assert.ok(!entries[0].detail.includes(translated))
  assert.equal(scope.list('theme').length, 2)
  assert.throws(() => applyDraft(scope, f, d, 'Automation', true), { status: 409 })
})

test('a rewrite or polarity inversion can require review even with full agreement on the translation', (t) => {
  const { add } = fixture(t)
  const english = add({ text: 'There is a delay on my dashboard.' })
  const positive = add({ sentiment: 'Positive' })
  for (const [f, d] of [
    [english, draft(english, { language: 'English' })],
    [positive, draft(positive)],
  ]) {
    const score = assessDraft(f, d)
    assert.equal(score.confidence, 100)
    assert.equal(score.eligible, false)
    assert.match(score.reason, /rewriting|conflicts/)
  }
})

test('duplicate or conflicting theme candidates remain unlinked and visible for discovery', async (t) => {
  const { scope, add, theme } = fixture(t)
  const f = add()
  const independent = add({
    id: 'second',
    text: translated,
    person: 'Priya',
    source: 'Email',
    area: 'Reporting',
    category: 'Performance',
  })
  const { record } = applyDraft(scope, f, draft(f), 'Automation', true)
  assert.equal(record.themeId, null)
  assert.equal(scope.list('theme').length, 0)
  assert.deepEqual(
    (await relatedReports(record, [record, independent], null)).matches.map((x) => x.id),
    ['second'],
  )
  assert.equal((await discover(scope.list('feedback'), null)).groups.length, 1)
  // Translation equivalence alone must never collapse two customers into one voice.
  assert.equal(repeatGroups([record, independent]).length, 0)
  assert.equal(repeatGroups([record, { ...record, id: 'repost', source: 'Email' }]).length, 1)
  theme('billing', { area: 'Billing' })
  const next = add({ id: 'next' })
  assert.equal(applyDraft(scope, next, draft(next), 'Automation', true).record.themeId, null)
  theme('billing', { area: 'Reporting' })
  theme('near')
  const third = add({ id: 'third' })
  assert.equal(applyDraft(scope, third, draft(third), 'Automation', true).record.themeId, null)
})

test('matching rules apply only to eligible fields and active members after translation', (t) => {
  const { scope, add, rule, theme } = fixture(t)
  theme('existing')
  theme('destination', { title: 'Dashboard issues' })
  rule({ ownerId: 'pat', themeId: 'destination', area: 'Security', urgency: 'Low', tag: 'On call' })
  const owners = new Set(['pat'])
  const f = add({ area: 'Custom', supplied: ['area'] })
  const { record } = applyDraft(scope, f, draft(f), 'Automation', true, owners)
  assert.equal(record.routedBy, 'Dashboard cases')
  assert.equal(record.ownerId, 'pat')
  assert.equal(record.area, 'Custom')
  assert.equal(record.themeId, 'destination')
  assert.ok(record.tags.includes('On call'))
  const disabled = add({ id: 'disabled' })
  assert.equal(
    applyDraft(scope, disabled, draft(disabled), 'Automation', true, new Set()).record.ownerId,
    null,
  )
  const preassigned = add({ id: 'assigned', ownerId: 'sam', themeId: 'existing', urgency: 'High' })
  const held = applyDraft(
    scope,
    preassigned,
    draft(preassigned, { urgency: 'High' }),
    'Reviewer',
    false,
    owners,
  ).record
  assert.equal(held.ownerId, 'sam')
  assert.equal(held.themeId, 'existing')
  assert.equal(held.urgency, 'High')
  const inherited = add({ id: 'inherited', themeId: 'existing' })
  theme('existing', { ownerId: 'sam' })
  assert.equal(
    applyDraft(scope, inherited, draft(inherited), 'Automation', true, owners).record.ownerId,
    null,
  )
})

test('provenance, explicit unlinks and earlier routing win over inferred changes', (t) => {
  const { scope, add, theme, rule } = fixture(t)
  theme('existing')
  rule({ ownerId: 'pat', themeId: 'existing', area: 'Security', tag: 'Automatic' })
  const guarded = ['area', 'ownerId', 'themeId', 'category', 'urgency', 'sentiment', 'tags']
  const f = add({ supplied: guarded, category: 'Inquiry', area: 'Custom', tags: ['Customer'] })
  const { record } = applyDraft(scope, f, draft(f), 'Automation', true, new Set(['pat']))
  for (const k of guarded) assert.deepEqual(record[k], f[k], k)
  assert.equal(record.routedBy, undefined)
  assert.equal(record.translation, translated)
  const unlinked = add({ id: 'unlinked', manualLink: true })
  assert.equal(applyDraft(scope, unlinked, draft(unlinked), 'Automation', true).record.themeId, null)
  for (const patch of [{ routedBy: 'Earlier rule', ownerId: 'supervisor' }, { supplied: undefined }]) {
    const row = add(patch)
    const saved = applyDraft(scope, row, draft(row), 'Automation', true, new Set(['pat'])).record
    for (const k of ['area', 'category', 'urgency', 'sentiment', 'ownerId', 'themeId', 'routedBy'])
      assert.deepEqual(saved[k], row[k])
  }
})

test('no-op jobs do not create revisions, and stale, archived, rated-only or reviewed reports are rejected', (t) => {
  const { store, scope, add } = fixture(t)
  for (const patch of [{ reviewed: true }, { archived: true }, { scoreOnly: true }]) {
    const f = add(patch)
    for (const automatic of [true, false]) {
      assert.throws(() => applyDraft(scope, f, draft(f), 'Test', automatic), { status: 409 })
      assert.equal(scope.version(), f.version)
    }
  }
  const f = add({
    text: translated,
    category: 'Performance',
    area: 'Reporting',
    urgency: 'Medium',
    sentiment: 'Negative',
  })
  const d = draft(f, { language: 'English', translation: '' })
  assert.deepEqual(applyDraft(scope, f, d, 'Automation', true), { record: f, fields: [] })
  assert.equal(scope.version(), f.version)
  assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM history').get().n, 0)
  const edited = scope.put('feedback', { ...f, translation: 'Approved translation' })
  assert.throws(() => applyDraft(scope, f, d, 'Automation', true), { status: 409 })
  assert.throws(() => applyDraft(scope, edited, d, 'Reviewer', false), { status: 409 })
  assert.equal(
    applyDraft(scope, edited, draft(edited), 'Reviewer', false).record.translation,
    'Approved translation',
  )
})
