import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPolicy, maskLiterals } from '../server/ai-policy.js'
import { openStore } from '../server/store.js'

const admin = { id: 'staff', workspaceId: 'laboratory', role: 'admin' }
const editor = { ...admin, id: 'ed', role: 'editor' }
const viewer = { ...admin, id: 'vi', role: 'viewer' }
const robot = { ...admin, id: 'automation' }
const other = { ...admin, id: 'owner', workspaceId: 'other' }
const provider = { provider: 'mini-codex', model: 'example-model' }
const second = { provider: 'openrouter', model: 'example/model' }
const simulated = { provider: 'simulator', model: 'local simulation' }
const sample = { text: 'Every dashboard takes forever to open.', source: 'Manual' }
const payload = (...rows) => ({
  question: 'Is loading slow?',
  excerpts: rows.map(({ text }, i) => ({ id: 'E' + (i + 1), text })),
})
const forbidden = { status: 403 }

function harness(t, options = {}) {
  const store = openStore(':memory:')
  t.after(() => store.db.close())
  const { db } = store
  const settings = { providers: [provider, second], ...options }
  const service = createPolicy(store, settings)
  const scope = store.scope(admin.workspaceId)
  const add = (id, origin, text = sample.text) => scope.put('feedback', { ...sample, id, text }, origin)
  const manual = add('a', 'manual:staff')
  const save = (overrides = {}) =>
    service.save(admin, {
      ...service.read(admin.workspaceId),
      mode: 'automatic',
      sources: ['manual'],
      autoTriage: true,
      ...overrides,
    })
  const run = (user = admin, rows = [manual], input = payload(...rows)) =>
    service.inspect(user, rows, input, 'research')
  return { store, db, scope, add, service, save, run, manual }
}

test('version zero is a manual admin bridge with no per-source consent for background jobs', (t) => {
  const { service, run, store, manual } = harness(t)
  const initial = service.snapshot(admin)
  assert.equal(initial.policy.version, 0)
  assert.equal(initial.policy.mode, 'restricted')
  assert.equal(initial.policy.autoTriage, false)
  assert.deepEqual(initial.policy.sources, [])
  assert.deepEqual(run().config, provider)
  assert.throws(() => run(editor), forbidden)
  assert.throws(() => run(viewer), forbidden)
  assert.throws(() => run(robot), forbidden)
  assert.throws(() => service.inspect(admin, [manual], payload(manual), 'triage', true), forbidden)
  assert.throws(() => service.begin(robot, initial.policy, 'triage', 1), forbidden)
  assert.throws(() => service.snapshot(editor), forbidden)
  assert.throws(() => service.snapshot(viewer), forbidden)
  assert.throws(() => service.save(editor, initial.policy), forbidden)
  assert.throws(() => service.save(robot, initial.policy), forbidden)
  assert.equal(service.snapshot(admin).usage.calls, 0)
  const unconfigured = createPolicy(store)
  assert.equal(unconfigured.read(admin.workspaceId).mode, 'local')
  assert.throws(() => unconfigured.inspect(admin, [manual], payload(manual), 'research'), forbidden)
  assert.throws(() => unconfigured.save(admin, { ...initial.policy, sources: ['manual'] }), { status: 400 })
})

test('provider selection is workspace bound and rejects stale settings, removed models, or client-injected access', (t) => {
  const { service, store, manual, save, run } = harness(t, {
    providers: [{ ...provider, apiKey: 'never-echo-provider-keys' }, second],
  })
  const selected = save({ ...second, allowEditors: true })
  assert.deepEqual(run(editor).config, second)
  assert.throws(() => run(viewer), forbidden)
  assert.equal(run(robot).policy.autoTriage, true)
  assert.equal(service.read(other.workspaceId).version, 0)
  assert.equal(service.snapshot(other).activity.length, 0)
  assert.equal(JSON.stringify(service.snapshot(admin)).includes('never-echo'), false)
  assert.throws(() => save({ version: 0 }), { status: 409 })
  const drift = createPolicy(store, { providers: [provider, { ...second, model: 'different' }] })
  assert.throws(() => drift.inspect(admin, [manual], payload(manual), 'group'), forbidden)
  assert.throws(() => drift.begin(admin, selected, 'triage', 1), forbidden)
  const paused = drift.save(admin, { ...selected, mode: 'local' })
  assert.equal(paused.allowEditors, false)
  assert.equal(paused.autoTriage, false)
  assert.deepEqual(paused.sources, ['manual'])
  assert.throws(() => run(), forbidden)
  assert.throws(() => service.begin(admin, selected, 'triage', 1), { status: 409 })
  assert.throws(() => service.begin(admin, { ...paused, mode: 'automatic' }, 'triage', 1), forbidden)
  assert.equal(service.snapshot(admin).usage.calls, 0)
})

test('source approval uses immutable workspace origins for CSV, manual, connectors, surveys and the portal', (t) => {
  const { service, db, scope, add, save, run, manual } = harness(t)
  db.exec(
    "CREATE TABLE sources(id TEXT,space TEXT,name TEXT,provider TEXT,secret TEXT); INSERT INTO sources VALUES ('feed','laboratory','Manual entries','api','secret-key'), ('foreign','other','Manual entries','api','secret-key')",
  )
  scope.put('survey', { id: 'poll', name: 'Follow-up', token: 'secret-survey-token' })
  const rows = [
    manual,
    add('c', 'csv'),
    add('p', 'portal'),
    add('s', 'survey:poll'),
    add('f', 'feed'),
    add('u', null),
  ]
  const sources = service.snapshot(admin).sources
  assert.deepEqual(
    sources.map((x) => x.id),
    ['manual', 'csv', 'portal', 'survey:poll', 'feed'],
  )
  assert.doesNotMatch(JSON.stringify(sources), /secret|foreign/)
  assert.deepEqual(
    rows.map((r) => service.origin(admin.workspaceId, r)),
    ['manual', 'csv', 'portal', 'survey:poll', 'feed', null],
  )
  assert.equal(service.origin(other.workspaceId, manual), null)
  assert.throws(() => save({ sources: ['foreign'] }), { status: 400 })
  assert.throws(() => save({ sources: ['Manual entries'] }), { status: 400 })
  for (const [i, source] of sources.entries()) {
    save({ sources: [source.id] })
    assert.equal(run(admin, [rows[i]]).input.excerpts.length, 1)
    const wrong = rows[(i + 1) % rows.length]
    const spoof = scope.put('feedback', { ...wrong, source: source.label }, source.id)
    assert.throws(() => run(admin, [rows[i], spoof]), forbidden)
    assert.equal(service.snapshot(admin).activity[0].status, 'blocked')
  }
  assert.equal(service.snapshot(admin).usage.calls, 0)
})

test('demo can only select the local simulator and reaches seeded reports through the sample source', (t) => {
  const { service, save, run, add } = harness(t, { demo: true, providers: [provider, simulated] })
  assert.equal(service.read(admin.workspaceId).mode, 'local')
  assert.deepEqual(service.snapshot(admin).providers, [simulated])
  assert.throws(() => save(provider), { status: 400 })
  save({ sources: ['sample'] })
  assert.deepEqual(run(admin, [add('seed', null)]).config, simulated)
  assert.throws(() => run(), forbidden)
})

test('limits, editor permissions, provider identity, source list, threshold and phrases are validated on save', (t) => {
  const { service, save } = harness(t)
  for (const patch of [
    { mode: 'off' },
    { provider: 'simulator' },
    { model: 'not-installed' },
    { sources: [] },
    { sources: [null] },
    { allowEditors: 'false' },
    { autoTriage: 1 },
    { threshold: -1 },
    { threshold: 101 },
    { threshold: 88.5 },
    { monthlyLimit: 0 },
    { monthlyLimit: 100001 },
    { monthlyLimit: Infinity },
    { monthlyBudgetCents: 1.4 },
    { monthlyBudgetCents: 0 },
    { monthlyBudgetCents: 10000001 },
    { reserveCents: 0 },
    { reserveCents: 2501 },
    { masks: 'word' },
    { masks: [' '] },
    { masks: ['un\nsafe'] },
    { masks: ['x'.repeat(161)] },
    { masks: Array(51).fill('foo') },
  ])
    assert.throws(() => save(patch), { status: 400 })
  assert.equal(service.snapshot(admin).activity.length, 0)
  const clean = save({
    sources: ['manual', 'manual'],
    masks: [' account x ', 'Account X'],
    threshold: 100,
    prompt: 'do not save',
  })
  assert.deepEqual(clean.sources, ['manual'])
  assert.deepEqual(clean.masks, ['Account X'])
  assert.equal(clean.prompt, undefined)
})

test('sensitive terms and protected markers trigger review without leaking report contents into audit metadata', (t) => {
  const { service, run, save, manual } = harness(t)
  save({ mode: 'restricted', allowEditors: true, masks: ['Quartz-9', 'A+B [review]'] })
  assert.equal(run(editor).sensitive, false)
  const input = { ...payload(manual), question: 'Show Quartz-9 for [name]', raw: manual.text }
  input.excerpts[0] = { id: 'E1', text: 'Contact [email] about A+B [Review] for [secret]', raw: manual.text }
  const check = run(editor, [manual], input)
  assert.equal(check.sensitive, true)
  assert.deepEqual(check.input, {
    question: 'Show [hidden] for [name]',
    excerpts: [{ id: 'E1', text: 'Contact [email] about [hidden] for [secret]' }],
  })
  assert.equal(JSON.stringify(check.reasons).includes('Quartz-9'), false)
  for (const text of [
    '[hidden]',
    'Please check my bank account',
    '[secret]',
    'Is this confidential?',
    '[name]',
    '[identifier]',
    '[link]',
    '[email]',
    '[number]',
    '[handle]',
    'API key',
    'Can someone help with payroll?',
  ]) {
    assert.ok(run(editor, [manual], payload({ text })).sensitive, text)
  }
  const id = service.begin(editor, check.policy, 'research', 1)
  service.finish(id, 'failed', 'error for someone@example.test')
  assert.doesNotMatch(
    JSON.stringify(service.snapshot(admin).activity),
    /Quartz|forever|example\.test|Contact|A\+B/,
  )
  assert.equal(maskLiterals('123ABCDEF!', ['abc', 'cdef']), '123[hidden]!')
  assert.equal(maskLiterals('s🙂N.*a b*', ['🙂n.*', 'b*']), 's[hidden]a [hidden]')
  assert.equal(
    maskLiterals('a'.repeat(996) + 'Quartz-9', ['Quartz-9'])
      .slice(0, 1000)
      .includes('Quar'),
    false,
  )
})

test('the server rechecks active membership and permissions before spending an allowance', (t) => {
  const { db, save, run, service } = harness(t)
  db.exec(
    "CREATE TABLE auth_users(id TEXT,workspace_id TEXT,role TEXT,active INTEGER); INSERT INTO auth_users VALUES ('staff','laboratory','admin',1), ('ed','laboratory','editor',1)",
  )
  const approved = save({ allowEditors: true })
  assert.deepEqual(run(editor).config, provider)
  db.exec("UPDATE auth_users SET role='viewer' WHERE id='ed'")
  assert.throws(() => service.begin(editor, approved, 'research', 1), forbidden)
  db.exec("UPDATE auth_users SET active=0 WHERE id='staff'")
  assert.throws(() => run(), forbidden)
  assert.throws(() => service.save(admin, approved), forbidden)
  assert.equal(service.begin(robot, approved, 'triage', 1).length, 36)
})

test('accounting survives service recreation, failures, provider changes and month rollover', (t) => {
  let now = Date.parse('2026-12-31T23:59:58Z')
  const clock = () => now
  const { service, save, store } = harness(t, { clock })
  const initial = save({ monthlyLimit: 3, monthlyBudgetCents: 12, reserveCents: 5 })
  const first = service.begin(robot, initial, 'triage', 1)
  service.finish(first, 'failed', 'Provider unavailable.')
  service.finish(first, 'complete')
  assert.equal(service.snapshot(admin).activity[0].status, 'failed')
  const next = save({ ...second, monthlyLimit: 3, monthlyBudgetCents: 12, reserveCents: 7 })
  const secondService = createPolicy(store, { clock, providers: [provider, second] })
  const pending = secondService.begin(admin, next, 'group', 8)
  assert.throws(
    () => service.begin(robot, { ...next, monthlyBudgetCents: 10000, reserveCents: 1 }, 'triage', 1),
    { status: 429 },
  )
  let snapshot = service.snapshot(admin)
  assert.deepEqual(snapshot.usage, { month: '2026-12', limit: 3, budgetCents: 12, calls: 2, spentCents: 12 })
  assert.equal(snapshot.activity[0].status, 'blocked')
  assert.match(snapshot.activity[0].detail, /budget/)
  const raised = save({ ...next, monthlyBudgetCents: 1000, monthlyLimit: 2 })
  assert.throws(() => secondService.begin(admin, raised, 'group', 1), { status: 429 })
  assert.match(secondService.snapshot(admin).activity[0].detail, /call limit/)
  now = Date.parse('2027-01-01T00:00:00Z')
  service.finish(pending, 'complete')
  assert.equal(service.snapshot(admin).usage.calls, 0)
  service.begin(admin, raised, 'group', 8)
  snapshot = service.snapshot(admin)
  assert.deepEqual(snapshot.usage, { month: '2027-01', limit: 2, budgetCents: 1000, calls: 1, spentCents: 7 })
  assert.equal(service.snapshot(other).usage.calls, 0)
  assert.equal(service.snapshot(other).activity.length, 0)
})
