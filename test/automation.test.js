import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fixture } from './team-fixture.js'
const english = 'The mobile app crashes every time I open it.'
const other = 'La aplicación se cierra al abrirla.'
const draft = {
  category: 'Bug',
  area: 'Mobile',
  sentiment: 'Negative',
  urgency: 'High',
  language: 'English',
  translation: '',
  quote: english,
  excerpt: 'E1',
}
const path = '/ai/review'
const configure = async (admin, patch = {}) => {
  const { policy } = await admin('/ai/policy')
  return admin(
    '/ai/policy',
    {
      confirmed: true,
      policy: {
        ...policy,
        mode: 'automatic',
        autoTriage: true,
        sources: ['manual'],
        allowEditors: true,
        masks: ['NorthMarsh'],
        ...patch,
      },
    },
    200,
    'PUT',
  )
}
async function setup(t, respond) {
  const sent = []
  const fx = await fixture(t, {
    autoAi: false,
    analystEnv: { HEARDOFTEN_ANALYST: 'mini-codex', HEARDOFTEN_ANALYST_PROVIDERS: 'mini-claude' },
    loadMini: async () => ({
      AgentRuntime: class {
        async run(request) {
          sent.push(request)
          return { output: respond ? await respond(request) : draft }
        }
      },
    }),
  })
  return { ...fx, sent, run: () => fx.ctx.ai.runOne() }
}
const preview = (actor, f, code = 200) =>
  actor('/analyst/preview', { purpose: 'triage', selection: [{ id: f.id, version: f.version }] }, code)
const submit = (actor, ticket, code = 200) =>
  actor('/analyst/synthesize', { purpose: 'triage', ticket, confirmed: false }, code)
const job = (actor, id, body, code = 200) => actor(path + '/' + id, body, code)
test('automatic mode uses the approved model, only new approved reports, and one shared spending ledger', async (t) => {
  const { admin, run, scope, sent, member } = await setup(t, () => ({
    ...draft,
    quote: other,
    translation: english,
    language: 'Spanish',
  }))
  const old = await admin('/feedback', { text: other })
  const { member: editor } = await member('editor')
  const { member: viewer } = await member('viewer')
  const config = await configure(admin, { provider: 'mini-claude', monthlyBudgetCents: 6, reserveCents: 4 })
  assert.equal(config.providers.length, 2)
  assert.ok((await editor('/workspace')).analyst)
  await editor('/ai/policy', undefined, 403)
  await viewer('/ai/review', undefined, 403)
  await preview(viewer, old, 403)
  const excluded = await admin('/import', { items: [{ text: other, source: 'Manual' }] })
  await preview(editor, scope.get('feedback', excluded.results[0].id), 403)
  assert.equal(await run(), false)
  const fresh = await editor('/feedback', { text: other })
  assert.equal(sent.length, 0)
  assert.equal(await run(), true)
  assert.equal(sent[0].provider, 'claude')
  assert.equal(scope.get('feedback', fresh.id).translation, english)
  assert.equal(scope.get('feedback', fresh.id).area, 'Mobile')
  assert.equal(scope.get('feedback', fresh.id).text, other)
  assert.equal(scope.get('feedback', old.id).translation, undefined)
  const ticket = await preview(editor, old)
  assert.equal(ticket.decision, 'automatic')
  await submit(editor, ticket.ticket, 429)
  assert.equal(sent.length, 1)
  const { usage, activity } = await admin('/ai/policy')
  assert.equal(usage.spentCents, 4)
  assert.equal(usage.calls, 1)
  assert.ok(!JSON.stringify(activity).includes(other))
  assert.equal((await admin(path)).counts.applied, 1)
})
test('restricted mode releases clean reports and holds sensitive requests until an admin confirms the exact masked body', async (t) => {
  const { admin, member, run, sent } = await setup(t)
  const { member: editor } = await member('editor')
  await configure(admin, { mode: 'restricted' })
  await admin('/feedback', { text: english })
  const sensitive = await admin('/feedback', { text: english + ' Contact lee@example.test at NorthMarsh.' })
  await run()
  await run()
  assert.equal(sent.length, 1)
  const { items } = await admin(path + '?status=approval')
  const [row] = items
  const detail = await job(admin, row.id)
  const body = JSON.stringify(detail.input)
  assert.doesNotMatch(body, /NorthMarsh|lee@example/)
  assert.match(body, /hidden/)
  assert.match(body, /email/)
  await job(editor, row.id, undefined, 404)
  const approval = { action: 'approve', confirmed: true, version: row.version }
  await job(admin, row.id, { ...approval, confirmed: false }, 400)
  await job(admin, row.id, approval)
  await job(admin, row.id, approval, 409)
  await run()
  assert.equal(sent.length, 2)
  assert.deepEqual(sent[1].input, detail.input)
  const p = await preview(editor, sensitive)
  assert.equal(p.decision, 'approval')
  await editor('/analyst/synthesize', { ticket: p.ticket, purpose: 'triage', confirmed: true }, 403)
  const { id } = await editor('/ai/request', { ticket: p.ticket, purpose: 'triage' })
  await editor('/ai/request', { ticket: p.ticket, purpose: 'triage' }, 409)
  assert.equal((await job(editor, id)).input, undefined)
  await job(editor, id, { ...approval, version: 1 }, 403)
  await job(admin, id, { ...approval, version: 1 })
  await run()
  assert.equal((await job(editor, id)).draft.category, 'Bug')
  assert.equal(sent.length, 3)
})
test('policy changes invalidate pending, in-flight and interactive work; clients cannot override the provider', async (t) => {
  let release
  const { admin, member, run, sent, scope } = await setup(
    t,
    () =>
      new Promise((resolve) => {
        release = () => resolve(draft)
      }),
  )
  const { member: editor } = await member('editor')
  const { policy } = await configure(admin)
  const record = await admin('/feedback', { text: english })
  await admin('/feedback', { text: 'Report loading is slow.' })
  const { ticket } = await preview(editor, record)
  const processing = run()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(sent.length, 1)
  await admin('/ai/policy', { policy, confirmed: false }, 400, 'PUT')
  await configure(admin, { mode: 'local' })
  release()
  await processing
  assert.equal(await run(), false)
  await submit(editor, ticket, 409)
  assert.equal((await admin(path)).counts.skipped, 2)
  assert.equal(scope.get('feedback', record.id).version, record.version)
  assert.equal(sent.length, 1)
})
test('weak agreement queues human review, server ignores client labels and stale reports cannot be changed', async (t) => {
  const { admin, member, run, scope } = await setup(t, () => ({ ...draft, category: 'Usability' }))
  const { member: editor } = await member('editor')
  await configure(admin, { threshold: 98 })
  const row = await editor('/feedback', { text: english })
  await run()
  const [item] = (await editor(path)).items
  assert.equal(item.status, 'review')
  assert.equal(item.confidence, 65)
  const accept = { action: 'apply', version: item.version, confirmed: true, category: 'Pricing' }
  await job(editor, item.id, accept)
  assert.equal(scope.get('feedback', row.id).category, 'Usability')
  await job(editor, item.id, accept, 409)
  const next = await editor('/feedback', { text: english + ' I tried again.' })
  await run()
  const [review] = (await admin(path + '?status=review')).items
  const changed = scope.get('feedback', next.id)
  scope.put('feedback', { ...changed, reviewed: true })
  await job(admin, review.id, { ...accept, version: review.version }, 409)
})
test('connector retries, role revocation and failed batches never produce extra provider requests', async (t) => {
  const { admin, member, run, sent, push, scope } = await setup(t)
  const { member: editor, user } = await member('editor')
  const { token } = await admin('/sources', { provider: 'api', name: 'App feedback' }, 201)
  const api = (await admin('/ai/policy')).sources.find((s) => s.label.includes('App feedback'))
  await configure(admin, { sources: [api.id] })
  const payload = { externalId: 'one', text: english }
  await push(token, payload)
  await push(token, payload, 200)
  await push(token, [{ externalId: 'two', text: 'Sample report' }, { externalId: 'three' }], 400)
  await run()
  assert.equal(await run(), false)
  const f = scope.list('feedback')[0]
  const { ticket } = await preview(editor, f)
  await admin('/auth/members/' + user.id, { active: false }, 200, 'PATCH')
  await submit(editor, ticket, 401)
  assert.equal(sent.length, 1)
})

test('failed providers never retry without approval and cannot leak exception messages', async (t) => {
  let failOnce = true
  const { admin, sent, run } = await setup(t, () => {
    if (failOnce) {
      failOnce = false
      throw Error('secret raw customer message')
    }
    return draft
  })
  await configure(admin, { mode: 'restricted', monthlyLimit: 2 })
  await admin('/feedback', { text: english + ' payroll' })
  await run()
  const [held] = (await admin(path)).items
  const action = (item, verb) => job(admin, item.id, { action: verb, version: item.version, confirmed: true })
  await action(held, 'approve')
  await run()
  const [failed] = (await admin(path)).items
  assert.equal(failed.status, 'failed')
  assert.equal(await run(), false)
  assert.equal(sent.length, 1)
  assert.doesNotMatch(JSON.stringify(await admin('/ai/policy')), /secret raw/)
  const { item } = await action(failed, 'retry')
  assert.equal(item.status, 'approval')
  await action(item, 'approve')
  await run()
  assert.equal(sent.length, 2)
  assert.equal((await admin('/ai/policy')).usage.calls, 2)
})

test('switching policies cancels previously approved requests and rejects stale settings', async (t) => {
  const { admin, member, run, sent } = await setup(t)
  const { member: editor } = await member('editor')
  const active = await configure(admin, { mode: 'restricted', autoTriage: false })
  const report = await editor('/feedback', { text: english + ' payroll' })
  const p = await preview(editor, report)
  const { id } = await editor('/ai/request', { ticket: p.ticket, purpose: 'triage' })
  const { item } = await job(admin, id)
  await job(admin, id, { action: 'approve', version: item.version, confirmed: true })
  await configure(admin, { allowEditors: false })
  await admin('/ai/policy', { policy: active.policy, confirmed: true }, 409, 'PUT')
  assert.equal(await run(), false)
  assert.equal(sent.length, 0)
  await preview(editor, report, 403)
})
