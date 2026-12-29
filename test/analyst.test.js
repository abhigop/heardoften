import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import { analystRoutes, availableAnalyst } from '../server/analyst.js'
import { openStore } from '../server/store.js'
import { seedData } from '../server/seed.js'

const admin = { workspaceId: 'research-lab', id: 'a', role: 'admin' }
const viewer = { ...admin, id: 'v', role: 'viewer' }
const now = Date.parse('2026-12-29T04:00:00Z')
const research = 'What are customers saying about exports?'
const example = {
  id: 'real-report',
  text: 'The export fails when filters are applied.',
  source: 'Email',
  person: 'Lex Arun',
  company: 'Blue Pencil',
  email: 'lex@example.test',
  area: 'Reporting',
  createdAt: new Date(now).toISOString(),
  themeId: 'exports',
  segment: 'Enterprise',
  category: 'Bug',
  sentiment: 'Negative',
  urgency: 'Critical',
  followUp: 'Requested',
}
const finding = {
  excerpt: 'E1',
  finding: 'The export fails with filters applied.',
  quote: 'The export fails when filters are applied.',
}
const mini = { SONORA_ANALYST: 'mini-codex' }
function harness(t, options = {}) {
  const store = openStore(':memory:')
  t.after(() => store.db.close())
  const scope = store.scope(admin.workspaceId)
  const routes = new Map()
  const app = { post: (path, guard, handle) => routes.set(path, { guard, handle }) }
  const requireUser = () => {}
  const requireAdmin = () => {}
  const calls = []
  const loadMini = async (url) => {
    calls.push({ url: url.href })
    return {
      AgentRuntime: class {
        constructor(config) {
          calls.push({ config })
        }
        async run(request, opts) {
          calls.push({ request, opts })
          return { output: { findings: [finding] } }
        }
      },
    }
  }
  analystRoutes(
    app,
    store,
    { requireUser, requireAdmin },
    {
      env: {},
      clock: () => now,
      fetch: async () => {
        throw Error('Unexpected network request')
      },
      loadMini,
      ...options,
    },
  )
  const post = async (route, body, user = admin) => {
    const { guard, handle } = routes.get('/api/analyst/' + route)
    assert.equal(guard, route === 'research' ? requireUser : requireAdmin)
    if (guard === requireAdmin && user.role !== 'admin')
      throw Object.assign(Error('Forbidden'), { status: 403 })
    let value
    const res = Object.assign(new EventEmitter(), {
      json: (data) => {
        value = JSON.parse(JSON.stringify(data))
      },
    })
    await handle({ body, user }, res)
    return value
  }
  const add = (patch = {}) => scope.put('feedback', { ...example, ...patch })
  const ask = (question = research, filters = {}, user = admin) =>
    post('research', { question, filters }, user)
  const preview = (...records) =>
    post('preview', { question: research, selection: records.map(({ id, version }) => ({ id, version })) })
  const synthesize = ({ ticket }, user = admin) => post('synthesize', { ticket, confirmed: true }, user)
  return { scope, store, calls, post, add, ask, preview, synthesize }
}

test('local answers count each active report once and keep a different opinion apart from the requested sentiment', async (t) => {
  const { scope, store, add, ask, calls } = harness(t)
  scope.put('theme', { id: 'exports', title: 'Export problems' })
  scope.put('theme', { id: 'reports', title: 'Reporting', ownerId: viewer.id })
  add({ otherThemes: ['reports'] })
  add({ id: 'another', text: 'A spreadsheet export fails again.', source: 'Slack', otherThemes: ['reports'] })
  add({
    id: 'unknown',
    email: '',
    person: 'Anonymous',
    text: 'Downloading the chart fails.',
    company: '',
    otherThemes: ['reports'],
  })
  add({
    id: 'other-side',
    email: 'someone-else@example.test',
    person: 'Una Example',
    sentiment: 'Positive',
    text: 'The export is reliable with the new filters.',
  })
  add({ id: 'archived', archived: true })
  add({ id: 'score', scoreOnly: true })
  add({ id: 'blank', text: '   ' })
  store.scope('other-workspace').put('feedback', { ...example, id: 'private' })
  const data = await ask('What is driving complaints about exports?', {}, viewer)
  assert.equal(data.provider, null)
  assert.equal(data.reports, 3)
  assert.equal(data.people, 1)
  assert.equal(data.anonymous, 1)
  assert.equal(data.companies, 1)
  assert.equal(data.sources, 2)
  assert.equal(data.urgent, 3)
  assert.equal(data.followUp, 3)
  assert.equal(data.topics.length, 1)
  assert.equal(data.topics[0].contrary.id, 'other-side')
  assert.equal(data.topics[0].quote.id, example.id)
  assert.equal(data.topics[0].quote.text, example.text)
  assert.ok(!data.ids.includes('other-side'))
  assert.equal(
    (await ask('What is driving complaints about exports?', { sentiment: ['Negative'] })).topics[0].contrary,
    undefined,
  )
  const secondary = await ask('Summarize this feedback', { themeId: ['reports'] })
  assert.equal(secondary.topics[0].themeId, 'reports')
  assert.equal(secondary.reports, 3)
  assert.equal((await ask('What do customers love?', { sentiment: ['Negative'] })).reports, 3)
  assert.equal((await ask('What are users saying about "spreadsheet export"?')).reports, 1)
  assert.equal((await ask('What do people say about coffee grinders?')).reports, 0)
  assert.equal((await ask('What are Enterprise customers saying about exports from Slack?')).reports, 1)
  assert.deepEqual(calls, [])
})

test('questions against the seeded workspace produce comparable periods and traceable evidence', async (t) => {
  const { scope, ask } = harness(t)
  const data = seedData(new Date(now))
  for (const row of data.themes) scope.put('theme', row)
  for (const row of data.feedback) scope.put('feedback', row)
  const requests = await ask('Which requests are gaining traction?')
  assert.ok(requests.reports > 0 && requests.previous.reports > 0)
  assert.equal(requests.days, 30)
  assert.ok(requests.ids.every((id) => scope.get('feedback', id).category === 'Feature request'))
  assert.equal(
    requests.topics.reduce((n, topic) => n + topic.reports, 0),
    requests.reports,
  )
  const changes = requests.topics.map((topic) => topic.reports - topic.previous)
  assert.deepEqual(
    changes,
    [...changes].sort((a, b) => b - a),
  )
  const scoped = await ask('What are enterprise customers asking for?')
  assert.ok(
    scoped.reports > 0 && scoped.ids.every((id) => scope.get('feedback', id).segment === 'Enterprise'),
  )
  const problems = await ask('What are customers struggling with?')
  assert.ok(
    problems.reports > 0 &&
      problems.ids.every((id) => ['Negative', 'Mixed'].includes(scope.get('feedback', id).sentiment)),
  )
  const urgent = await ask('Which issues are urgent?')
  assert.ok(urgent.reports > 0 && urgent.urgent === urgent.reports)
  const mobile = await ask('What are customers saying about mobile crashes?')
  assert.equal(mobile.topics[0].themeId, 't4')
  const { quote, contrary } = mobile.topics[0]
  assert.ok(scope.get('feedback', quote.id).text.includes(quote.text))
  assert.ok(scope.get('feedback', contrary.id).text.includes(contrary.text))
  assert.ok((await ask('What keeps customers from using mobile uploads?')).reports > 0)
})

test('date windows honor local midnight and the partial day, and explicit filters override inferred ranges', async (t) => {
  const { add, post, ask } = harness(t)
  add({ id: 'first', createdAt: '2026-12-22T18:30:00.000Z' })
  add({ id: 'last', createdAt: '2026-12-22T18:29:59.000Z' })
  add({ id: 'older', createdAt: '2026-12-15T18:29:59.000Z' })
  const period = await post('research', { question: 'What changed last week?', timeZone: 'Asia/Kolkata' })
  assert.deepEqual(period.ids, ['first'])
  assert.deepEqual(period.previousIds, ['last'])
  assert.equal((await ask('What changed last week?', { days: 0 })).reports, 3)
  assert.equal((await ask('What changed last week?', { days: 14 })).days, 14)
  assert.equal(
    (
      await post('research', {
        question: 'Summarize',
        filters: { date: ['2026-12-23'] },
        timeZone: 'Asia/Kolkata',
      })
    ).reports,
    1,
  )
  await assert.rejects(post('research', { question: 'Summary', timeZone: 'invalid time zone' }), {
    status: 400,
  })
  for (const bad of [
    { days: -2 },
    { days: '30' },
    { themeId: [{}] },
    { source: 'email' },
    { workspaceId: ['x'] },
  ]) {
    await assert.rejects(ask('Summary', bad), { status: 400 })
  }
  await assert.rejects(ask('  '), { status: 400 })
  await assert.rejects(ask('z'.repeat(501)), { status: 400 })
})

test('optional local ranking can recover a paraphrase without leaking customer metadata, and keyword search survives a worker failure', async (t) => {
  const seen = []
  const { scope, add, ask } = harness(t, {
    semantic: {
      rank: async (input, themes) => {
        seen.push({ input, themes })
        if (seen.length > 1) throw Error('worker busy')
        return [{ themeId: 'exports', score: 0.75 }]
      },
    },
  })
  scope.put('theme', { id: 'exports', title: 'Export', ownerId: 'private-person', internal: 'secret' })
  add()
  const report = await ask('How can I save a local copy?')
  assert.deepEqual(report.semanticIds, [example.id])
  assert.equal(report.semanticStatus, 'ranked')
  assert.doesNotMatch(JSON.stringify(seen), /private-person|secret|Blue Pencil|Lex Arun/)
  assert.equal((await ask('"save a local copy"')).reports, 0)
  assert.equal(seen.length, 1)
  const fallback = await ask(research)
  assert.equal(fallback.semanticStatus, 'unavailable')
  assert.deepEqual(fallback.ids, [example.id])
})

test('external synthesis stays unavailable in demo, with incomplete config and to non-admin roles', async (t) => {
  for (const settings of [
    {},
    { env: mini, demo: true },
    { env: { SONORA_ANALYST: 'openrouter', SONORA_OPENROUTER_KEY: 'test' } },
    { env: { ...mini, SONORA_MINI_PATH: '../unsafe.js' } },
    {
      env: {
        SONORA_ANALYST: 'openrouter',
        SONORA_OPENROUTER_KEY: 'test',
        SONORA_OPENROUTER_MODEL: 'example/model:online',
      },
    },
  ]) {
    const { add, preview, ask, calls } = harness(t, settings)
    const record = add()
    assert.equal((await ask()).provider, null)
    await assert.rejects(preview(record), { status: 403 })
    assert.deepEqual(calls, [])
  }
  const { ask, post } = harness(t, { env: mini })
  assert.equal((await ask(research, {}, viewer)).provider, null)
  await assert.rejects(post('preview', {}, viewer), { status: 403 })
  await assert.rejects(post('synthesize', {}, viewer), { status: 403 })
})

test('Mini receives only the approved redacted text once and verified citations link to real records', async (t) => {
  const { ask, post, calls, add, synthesize } = harness(t, {
    env: { ...mini, SONORA_MINI_MODEL: 'example-model' },
  })
  const row = add({
    text:
      'Lex Arun at Blue Pencil, lex@example.test, +91 98765 43210. ' +
      example.text +
      ' https://example.test/doc/1234 Token: fabricated-secret. @lexarun',
    internalNote: 'private-note',
  })
  assert.deepEqual((await ask()).provider, { provider: 'mini-codex', model: 'example-model' })
  const preview = await post('preview', {
    question: 'What did Lex at Blue Pencil report?',
    selection: [{ id: row.id, version: row.version }],
  })
  assert.doesNotMatch(
    JSON.stringify(preview.input),
    /Lex|Arun|Blue Pencil|example.test|98765|fabricated-secret|private-note|real-report|Reporting|Enterprise/i,
  )
  assert.ok(preview.input.excerpts[0].text.includes(example.text))
  assert.deepEqual(calls, [])
  await assert.rejects(post('synthesize', { ticket: preview.ticket, confirmed: 'yes' }), { status: 400 })
  await assert.rejects(synthesize(preview, { ...admin, id: 'different' }), { status: 409 })
  await assert.rejects(synthesize(preview, { ...admin, workspaceId: 'different' }), { status: 409 })
  assert.deepEqual(calls, [])
  const result = await post('synthesize', {
    ticket: preview.ticket,
    confirmed: true,
    input: 'changed',
    provider: 'other',
  })
  assert.deepEqual(result.findings, [
    { id: row.id, version: row.version, finding: finding.finding, quote: finding.quote },
  ])
  assert.match(calls[0].url, /\/src\/index\.js$/)
  assert.equal(calls[1].config.maxConcurrent, 1)
  const { request, opts } = calls[2]
  assert.equal(request.model, 'example-model')
  assert.equal(request.provider, 'codex')
  assert.equal(request.schema.additionalProperties, false)
  assert.deepEqual(request.input, preview.input)
  assert.ok(opts.signal instanceof AbortSignal)
  await assert.rejects(synthesize(preview), { status: 409 })
  assert.equal(calls.length, 3)
})

test('stale, archived, score-only, duplicate, expired and out-of-scope source selections fail before a call', async (t) => {
  let clock = now
  const { store, add, preview, synthesize, calls } = harness(t, { env: mini, clock: () => clock })
  const record = add()
  await assert.rejects(preview(record, record), { status: 400 })
  await assert.rejects(preview(), { status: 400 })
  await assert.rejects(preview(...Array(9).fill(record)), { status: 400 })
  await assert.rejects(preview(store.scope('private').put('feedback', { ...example, id: 'secret' })), {
    status: 404,
  })
  await assert.rejects(preview(add({ id: 'archived', archived: true })), { status: 409 })
  await assert.rejects(preview(add({ id: 'score-only', scoreOnly: true })), { status: 409 })
  const p = await preview(record)
  clock += 300001
  await assert.rejects(synthesize(p), { status: 409 })
  const p2 = await preview(record)
  add({ text: 'Updated export report' })
  await assert.rejects(synthesize(p2), { status: 409 })
  await assert.rejects(preview(record), { status: 409 })
  assert.deepEqual(calls, [])
})

const router = {
  SONORA_ANALYST: 'openrouter',
  SONORA_OPENROUTER_KEY: 'test-only-placeholder',
  SONORA_OPENROUTER_MODEL: 'example/model',
}
const completion = (output) => ({
  ok: true,
  json: async () => ({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(output) } }] }),
})
test('OpenRouter uses the single configured model, exact approved body and a closed response schema', async (t) => {
  const requests = []
  const { add, preview, synthesize } = harness(t, {
    env: router,
    fetch: async (url, init) => {
      requests.push({ url, init })
      return completion({ findings: [finding] })
    },
  })
  const disclosure = await preview(add())
  assert.equal(requests.length, 0)
  assert.ok(!JSON.stringify(disclosure).includes(router.SONORA_OPENROUTER_KEY))
  const answer = await synthesize(disclosure)
  assert.equal(requests.length, 1)
  assert.equal(answer.findings[0].id, example.id)
  const { url, init } = requests[0]
  assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions')
  assert.equal(init.redirect, 'error')
  assert.equal(init.headers.Authorization, 'Bearer ' + router.SONORA_OPENROUTER_KEY)
  const body = JSON.parse(init.body)
  assert.deepEqual(JSON.parse(body.messages[1].content), disclosure.input)
  assert.equal(body.model, router.SONORA_OPENROUTER_MODEL)
  assert.equal(body.provider.allow_fallbacks, false)
  assert.equal(body.provider.require_parameters, true)
  assert.equal(body.response_format.json_schema.strict, true)
  assert.equal(body.tools, undefined)
})

test('fabricated citations, altered quotes, invented numbers and provider errors are rejected without retries', async (t) => {
  let attempts = 0
  let outcome
  const { add, preview, synthesize } = harness(t, {
    env: router,
    fetch: async () => {
      attempts++
      if (!outcome) throw Error('private provider error')
      return completion(outcome)
    },
  })
  const record = add({ text: 'Lex Arun writes. ' + example.text })
  for (const invalid of [
    { excerpt: 'E2' },
    { quote: 'Export succeeds every single time.' },
    { quote: '[name] writes.' },
    { finding: 'Exports fail for 75% of users.' },
    { finding: 'The export fails for five customers.' },
    { finding: 'Most export tasks fail.' },
    { finding: 'The mobile app closes.' },
    { finding: 'See https://example.test for export failures.' },
  ]) {
    outcome = { findings: [{ ...finding, ...invalid }] }
    await assert.rejects(synthesize(await preview(record)), { status: 502 })
  }
  outcome = null
  await assert.rejects(
    synthesize(await preview(record)),
    (e) => e.status === 502 && !e.message.includes('private'),
  )
  assert.equal(attempts, 9)
})

test('a second provider attempt stays blocked until the running analysis has finished, and changed evidence invalidates the output', async (t) => {
  let release
  const pending = new Promise((resolve) => {
    release = resolve
  })
  const { add, preview, synthesize } = harness(t, { env: router, fetch: async () => pending })
  const row = add()
  const first = await preview(row)
  const second = await preview(row)
  const active = synthesize(first)
  await assert.rejects(synthesize(second), { status: 429 })
  add({ archived: true })
  release(completion({ findings: [finding] }))
  await assert.rejects(active, { status: 409 })
})

test('account aliases stay unified in the brief and rating and identity filters match only written reports', async (t) => {
  const { add, scope, ask, preview } = harness(t, { env: mini })
  scope.put('account', {
    id: 'customer-profile',
    name: 'Blue Pencil Group',
    aliases: ['Blue Pencil', 'Pencil East'],
  })
  const record = add({
    text: 'Pencil East and Blue Pencil Group have issues with export.',
    rating: { kind: 'NPS', max: 10, value: 2 },
  })
  add({ id: 'later', company: 'Pencil East', rating: { kind: 'NPS', max: 10, value: 9 } })
  add({ id: 'score', scoreOnly: true, rating: { kind: 'NPS', max: 10, value: 2 } })
  add({ id: 'anon', person: 'Anonymous', email: '', company: '', rating: { kind: 'CSAT', max: 5, value: 1 } })
  const all = await ask('Summarize this feedback')
  assert.equal(all.reports, 3)
  assert.equal(all.companies, 1)
  assert.equal(all.topics[0].companies, 1)
  const scoped = await ask('What are customers saying?', {
    ratingBand: ['Detractor'],
    ratingKind: ['NPS'],
    ratingScale: ['NPS / 10'],
    identity: ['Customers'],
  })
  assert.deepEqual(scoped.ids, [record.id])
  assert.equal((await ask('Summary', { identity: ['Companies'] })).reports, 2)
  assert.deepEqual((await ask('What are NPS detractors saying?')).ids, [record.id])
  assert.equal((await ask('What are customers at Blue Pencil Group saying?')).reports, 2)
  assert.doesNotMatch(JSON.stringify((await preview(record)).input), /Pencil/i)
})

test('manual masking is case-insensitive and literal, invalidates the original ticket, and cannot substitute a different prompt', async (t) => {
  const { add, post, calls, preview, synthesize } = harness(t, { env: mini })
  const record = add({ text: 'CASE.A-[x] case.a-[x] caseXa-[x]. ' + example.text })
  const initial = await preview(record)
  const body = { ticket: initial.ticket, hide: 'Case.a-[x]', question: 'Override', input: { excerpts: [] } }
  await assert.rejects(post('preview', body, { ...admin, id: 'someone-else' }), { status: 409 })
  await assert.rejects(post('preview', { ...body, hide: 'missing' }), { status: 400 })
  const updated = await post('preview', body)
  assert.equal(updated.masks, 1)
  assert.equal(updated.input.question, research)
  assert.equal(updated.input.excerpts[0].text, '[hidden] [hidden] caseXa-[x]. ' + example.text)
  await assert.rejects(synthesize(initial), { status: 409 })
  assert.deepEqual(calls, [])
  await synthesize(updated)
  assert.deepEqual(calls[2].request.input, updated.input)
})

const french = 'Impossible de télécharger les factures depuis 3 jours.'
const translation = 'I have been unable to download invoices for 3 days.'
const triageDraft = {
  excerpt: 'E1',
  quote: 'Impossible de télécharger les factures',
  language: 'French',
  translation,
  category: 'Bug',
  urgency: 'High',
  area: 'Billing',
  sentiment: 'Negative',
}
const triagePreview = (post, ...records) =>
  post('preview', {
    purpose: 'triage',
    selection: records.map(({ id, version }) => ({ id, version })),
    question: 'Do not use this custom prompt.',
  })
const triageRun = (post, preview) =>
  post('synthesize', { purpose: 'triage', ticket: preview.ticket, confirmed: true })

test('provider availability is explicit and cannot be enabled in demo', () => {
  assert.equal(availableAnalyst({}), false)
  assert.equal(availableAnalyst(mini), true)
  assert.equal(availableAnalyst({ ...mini, SONORA_ANALYST: 'mini-claude' }), true)
  assert.equal(availableAnalyst(router), true)
  assert.equal(availableAnalyst(mini, true), false)
  assert.equal(availableAnalyst(router, true), false)
  assert.equal(availableAnalyst({ SONORA_ANALYST: 'openrouter', SONORA_OPENROUTER_KEY: 'test-only' }), false)
  assert.equal(availableAnalyst({ ...router, SONORA_OPENROUTER_MODEL: 'openrouter/auto' }), false)
})

test('translation tickets cannot be reused for research or switched to another task, and no write occurs during inference', async (t) => {
  const calls = []
  const { add, post, preview, scope, synthesize } = harness(t, {
    env: { SONORA_ANALYST: 'mini-claude' },
    loadMini: async () => ({
      AgentRuntime: class {
        async run(request) {
          calls.push(request)
          return { output: triageDraft }
        }
      },
    }),
  })
  const row = add({ text: french, area: 'Other', internal: 'private', translation: 'Existing manual text' })
  const second = add({ id: 'other', text: 'Different feedback' })
  await assert.rejects(triagePreview(post, row, second), { status: 400 })
  await assert.rejects(post('preview', { purpose: 'arbitrary', selection: [row] }), { status: 400 })
  const researchTicket = await preview(row)
  await assert.rejects(triageRun(post, researchTicket), { status: 409 })
  const reviewed = await triagePreview(post, row)
  assert.equal(reviewed.purpose, 'triage')
  assert.equal(reviewed.input.excerpts.length, 1)
  assert.equal(reviewed.input.excerpts[0].text, french)
  assert.doesNotMatch(
    JSON.stringify(reviewed.input),
    /custom prompt|private|Existing manual text|Blue Pencil|real-report/,
  )
  await assert.rejects(synthesize(reviewed), { status: 409 })
  await assert.rejects(post('preview', { ticket: reviewed.ticket, hide: 'factures' }), { status: 409 })
  assert.equal(calls.length, 0)
  const result = await triageRun(post, reviewed)
  assert.equal(calls[0].provider, 'claude')
  assert.deepEqual(calls[0].input, reviewed.input)
  assert.deepEqual(calls[0].schema.properties.excerpt.enum, ['E1'])
  assert.ok(calls[0].schema.properties.area.enum.includes('Billing'))
  const { excerpt, ...expected } = triageDraft
  assert.deepEqual(result.draft, { ...expected, id: row.id, version: row.version })
  assert.deepEqual(scope.get('feedback', row.id), row)
  await assert.rejects(triageRun(post, reviewed), { status: 409 })
  assert.equal(calls.length, 1)
})

test('triage preserves the full submitted comment and privacy markers, including manual masks', async (t) => {
  let sent
  const { add, post } = harness(t, {
    env: router,
    fetch: async (url, options) => {
      sent = JSON.parse(options.body)
      return completion({ ...triageDraft, translation: '[name] [hidden] ' + translation })
    },
  })
  const item = add({ text: 'Lex Arun RegionWest ' + 'Merci. '.repeat(165) + french })
  const first = await triagePreview(post, item)
  assert.ok(first.input.excerpts[0].text.endsWith(french))
  const revised = await post('preview', { purpose: 'triage', ticket: first.ticket, hide: 'RegionWest' })
  assert.doesNotMatch(JSON.stringify(revised.input), /Lex|RegionWest/i)
  await assert.rejects(triageRun(post, first), { status: 409 })
  const result = await triageRun(post, revised)
  assert.equal(sent.response_format.json_schema.name, 'heardoften_triage')
  assert.deepEqual(JSON.parse(sent.messages[1].content), revised.input)
  assert.equal(result.draft.translation, '[name] [hidden] ' + translation)
})

test('invalid labels, fabricated excerpts, lost privacy markers, invented numbers and external links reject the whole draft', async (t) => {
  let response
  const { add, post, scope } = harness(t, { env: router, fetch: async () => completion(response) })
  const item = add({ text: 'Lex Arun ' + french })
  for (const wrong of [
    { category: 'Run this code' },
    { area: 'Unlisted' },
    { urgency: 'Blocker' },
    { sentiment: 'Bad' },
    { quote: 'Ne fonctionne jamais' },
    { excerpt: 'E2' },
    { translation },
    { translation: '' },
    { translation: '[name] Cannot export for 9 days.' },
    { translation: '[name] ' + translation + ' https://example.test' },
    { translation: '[name] ' + translation + ' user@example.test' },
    { extra: 'unused output' },
    { language: '<html>' },
  ]) {
    response = { ...triageDraft, translation: '[name] ' + translation, ...wrong }
    await assert.rejects(triageRun(post, await triagePreview(post, item)), { status: 502 })
  }
  assert.deepEqual(scope.get('feedback', item.id), item)
})

test('English reports can receive labels alone, and a saved translation is searchable while citations retain the original', async (t) => {
  const { add, post, ask } = harness(t, {
    env: router,
    fetch: async () =>
      completion({ ...triageDraft, language: 'English', translation: '', quote: example.text }),
  })
  const original = add()
  const result = await triageRun(post, await triagePreview(post, original))
  assert.equal(result.draft.translation, '')
  const translated = add({ id: 'foreign', text: french, translation, themeId: null })
  const report = await ask('"download invoices"')
  assert.deepEqual(report.ids, [translated.id])
  assert.equal(report.topics[0].quote.text, french)
  assert.deepEqual((await ask('invoice')).ids, [translated.id])
})

test('natural time ranges and multi-channel questions keep source names distinct from product references', async (t) => {
  const { ask, add } = harness(t)
  add({ id: 'slack', source: 'Slack' })
  add({ id: 'zendesk', source: 'Zendesk' })
  add({ id: 'other', source: 'Intercom', text: 'Please improve Slack notifications.' })
  const multi = await ask('What did we hear from Zendesk and Slack in the last 4 weeks?')
  assert.equal(multi.days, 28)
  assert.deepEqual(multi.ids.sort(), ['slack', 'zendesk'])
  const product = await ask('What are people saying about Slack notifications?')
  assert.deepEqual(product.ids, ['other'])
  assert.equal((await ask('Feedback via Slack this quarter')).days, 90)
  assert.deepEqual((await ask('Feedback via Slack this quarter')).ids, ['slack'])
  await assert.rejects(ask('How did sentiment change over the last 999 days?'), { status: 400 })
})
