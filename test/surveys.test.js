import test from 'node:test'
import assert from 'node:assert/strict'
import { Router } from 'express'
import { createAuth } from '../server/auth.js'
import { openStore } from '../server/store.js'
import { seedWorkspace } from '../server/workflow.js'
import { surveyRoutes } from '../server/surveys.js'
import { summarizeRatings } from '../shared/ratings.js'
import { dateWindow } from '../shared/model.js'

// Exercise the real Express routes, auth guards and SQLite transactions in-process.
async function fixture(t, { samples = false, prepare } = {}) {
  const app = Router()
  const store = openStore(':memory:')
  t.after(() => store.db.close())
  const auth = createAuth(app, store.db, { demo: true })
  const scope = store.scope(auth.demoWorkspaceId)
  if (samples) seedWorkspace(store, auth.demoWorkspaceId)
  if (prepare) prepare(scope)
  surveyRoutes(app, store, auth, { demo: samples })
  const call = (method, url, body, cookie, ip = '127.0.0.1') =>
    new Promise((resolve, reject) => {
      const req = {
        method,
        url,
        body,
        headers: { cookie },
        ip,
        get(key) {
          return this.headers[key.toLowerCase()]
        },
      }
      const result = { code: 200, headers: {} }
      const res = {
        status(code) {
          result.code = code
          return this
        },
        set(k, v) {
          result.headers[k] = v
          return this
        },
        cookie(k, v) {
          result.cookie = k + '=' + v
          return this
        },
        json(data) {
          resolve({ ...result, data })
        },
      }
      app.handle(req, res, (err) => {
        if (err?.publicMessage)
          return resolve({ ...result, code: err.status, data: { error: err.publicMessage } })
        reject(err || Error('Unexpected route ' + url))
      })
    })
  async function login(id) {
    const result = await call('POST', '/api/auth/demo', { id })
    assert.equal(result.code, 200)
    assert.ok(result.cookie)
    return result.cookie
  }
  const admin = await login('u1'),
    editor = await login('u2'),
    viewer = await login('u4')
  const list = async (as = editor) => (await call('GET', '/api/surveys', undefined, as)).data.campaigns
  const create = async (input = {}, as = editor) => {
    const { code, data } = await call(
      'POST',
      '/api/surveys',
      { name: 'Internal beta', kind: 'NPS', question: 'Would you recommend us?', ...input },
      as,
    )
    assert.equal(code, 201, JSON.stringify(data))
    return (await list()).find((c) => c.id === data.id)
  }
  const read = async (token) => call('POST', '/api/survey/read', { token })
  const submit = async (token, extra = {}, ip) =>
    call('POST', '/api/survey/respond', { token, nonce: 'a'.repeat(32), value: 7, ...extra }, undefined, ip)
  const patch = (survey, body, as = admin) =>
    call('PATCH', '/api/surveys/' + survey.id, { version: survey.version, ...body }, as)
  return { call, admin, editor, viewer, list, create, read, submit, patch, scope, store, auth }
}

test('Survey editors and admins can manage campaigns. Viewer reports have no access token.', async (t) => {
  const { call, create, viewer, admin, editor, list, patch, store } = await fixture(t)
  assert.equal((await call('GET', '/api/surveys')).code, 401)
  assert.equal((await call('POST', '/api/surveys', {})).code, 401)
  assert.equal((await call('POST', '/api/surveys', {}, viewer)).code, 403)
  const a = await create()
  const b = await create({ name: 'New survey' }, admin)
  assert.match(a.token, /^[a-zA-Z0-9_-]{43}$/)
  assert.notEqual(a.token, b.token)
  assert.equal((await list(viewer)).length, 2)
  assert.equal(
    (await list(viewer)).some((c) => 'token' in c),
    false,
  )
  assert.equal((await patch(a, { active: false }, viewer)).code, 403)
  assert.equal((await patch(a, { rotate: true }, viewer)).code, 403)
  assert.equal((await patch(a, { active: false }, editor)).code, 200)
  assert.equal((await patch(a, { active: true })).code, 409)
  assert.equal((await patch(b, { active: 'false' })).code, 400)
  assert.equal((await patch(b, { active: false, version: undefined })).code, 409)
  store.scope('unrelated').put('survey', { ...a, id: 'other', token: 'z'.repeat(43) })
  assert.equal((await list()).length, 2)
  assert.equal((await patch({ ...a, id: 'other' }, { active: false })).code, 404)
})

test('Public read returns only the questionnaire, even after a confidential response', async (t) => {
  const { create, read, submit, scope, list } = await fixture(t)
  const c = await create({
    displayName: 'Example product',
    negativeQuestion: 'What should change?',
    neutralQuestion: 'What would help?',
    positiveQuestion: 'What made you happy?',
    thanks: 'Thank you!',
  })
  const before = await read(c.token)
  assert.equal(before.code, 200)
  assert.deepEqual(before.data, {
    kind: 'NPS',
    displayName: c.displayName,
    question: c.question,
    negativeQuestion: c.negativeQuestion,
    neutralQuestion: c.neutralQuestion,
    positiveQuestion: c.positiveQuestion,
    thanks: c.thanks,
    receiptKey: before.data.receiptKey,
  })
  assert.match(before.data.receiptKey, /^[a-f0-9]{24}$/)
  assert.equal(JSON.stringify(before.data).includes(c.name), false)
  const answer = {
    value: 0,
    text: 'The mobile app crashes after login.',
    followUp: true,
    email: 'sample@example.test',
    source: 'Spoof',
    person: 'Spoof',
    company: 'Spoof',
    ownerId: 'u1',
    sentiment: 'Positive',
    rating: { kind: 'Stars', value: 5, max: 5 },
    archived: true,
    externalId: 'spoof',
    themeId: 'spoof',
    url: 'https://example.test/',
    reviewed: true,
  }
  const result = await submit(c.token, answer)
  assert.deepEqual(result.data, { accepted: true })
  assert.deepEqual((await read(c.token)).data, before.data)
  const f = scope.list('feedback')[0]
  assert.equal(f.source, 'Survey · Internal beta')
  assert.equal(f.text, answer.text)
  assert.equal(f.email, answer.email)
  assert.equal(f.followUp, 'Requested')
  assert.equal(f.scoreOnly, false)
  assert.equal(f.person, '')
  assert.equal(f.company, '')
  assert.equal(f.url, '')
  assert.equal(f.archived, false)
  assert.equal(f.reviewed, false)
  assert.equal(f.ownerId, null)
  assert.notEqual(f.themeId, 'spoof')
  assert.notEqual(f.externalId, 'spoof')
  assert.deepEqual(f.rating, { kind: 'NPS', value: 0, max: 10 })
  assert.deepEqual((await list())[0].responses, [f.id])
})

test('Links can pause, resume and rotate without losing scores or bypassing deduplication', async (t) => {
  const { create, read, submit, patch, list, scope } = await fixture(t)
  const first = await create()
  const original = await read(first.token)
  assert.deepEqual((await submit(first.token)).data, { accepted: true })
  const [item] = scope.list('feedback')
  assert.equal(item.text, 'NPS 7/10')
  assert.equal(item.scoreOnly, true)
  assert.equal(item.followUp, 'None')
  assert.equal(item.email, '')
  assert.equal(item.themeId, null)
  await patch(first, { active: false })
  const paused = (await list())[0]
  const invalid = await read('a'.repeat(43))
  assert.equal(invalid.code, 404)
  assert.deepEqual(await read(paused.token), invalid)
  assert.equal((await submit(paused.token, { nonce: 'b'.repeat(32) })).code, 404)
  assert.equal((await patch(paused, { active: true })).code, 200)
  const resumed = (await list())[0]
  assert.equal((await read(first.token)).code, 200)
  assert.equal((await patch(resumed, { rotate: true })).code, 200)
  const rotated = (await list())[0]
  assert.notEqual(rotated.token, first.token)
  assert.deepEqual(await read(first.token), invalid)
  assert.equal((await submit(first.token)).code, 404)
  assert.deepEqual((await read(rotated.token)).data, original.data)
  assert.deepEqual((await submit(rotated.token, { value: 10, text: 'Second comment' })).data, {
    accepted: true,
  })
  assert.deepEqual(scope.list('feedback'), [item])
  assert.deepEqual(rotated.responses, [item.id])
  const other = await create({ name: 'Second campaign' })
  assert.equal((await submit(other.token)).code, 200)
  assert.equal(scope.list('feedback').length, 2)
})

test('Every scale enforces integer bounds and produces the expected score and group counts', async (t) => {
  const { create, submit, list, scope } = await fixture(t)
  for (const [kind, max, min, answers, expected, groups] of [
    ['NPS', 10, 0, [0, 6, 7, 8, 9, 10, 10], 14, [2, 2, 3]],
    ['CSAT', 5, 1, [1, 2, 3, 4, 5], 40, [2, 1, 2]],
    ['CES', 7, 1, [1, 3, 4, 5, 6, 7], 4.3, [2, 2, 2]],
    ['Stars', 5, 1, [1, 3, 4, 5, 5], 3.6, [1, 1, 3]],
  ]) {
    const { token, id } = await create({ kind, name: kind })
    for (const value of [min - 1, max + 1, 2.5, String(min), null]) {
      assert.equal((await submit(token, { value }, 'test-' + kind)).code, 400)
    }
    for (const [index, value] of answers.entries()) {
      const nonce = String(index).padStart(32, '0')
      assert.equal((await submit(token, { value, nonce }, 'test-' + kind)).code, 200)
    }
    const rows = (await list()).find((c) => c.id === id).responses.map((id) => scope.get('feedback', id))
    assert.equal(rows.length, answers.length)
    assert.ok(
      rows.every((f) => f.rating.max === max && f.rating.kind === kind && f.scoreOnly && f.themeId === null),
    )
    const stats = summarizeRatings(
      rows.map((f) => f.rating),
      kind,
      max,
    )
    assert.equal(stats.score, expected)
    assert.deepEqual([stats.negative, stats.neutral, stats.positive], groups)
    assert.equal(stats.distribution[min], 1)
    assert.equal(stats.count, answers.length)
  }
})

test('Invalid configurations, implicit contact, fake identities and spam do not create records', async (t) => {
  const { create, submit, call, editor, list, scope } = await fixture(t)
  const c = await create()
  for (const body of [
    { name: '   ' },
    { name: 'Internal Beta ' },
    { name: 'a'.repeat(81) },
    { kind: 'Score' },
    { kind: 'bad' },
    { question: '   ' },
    { positiveQuestion: 'a'.repeat(181) },
    { displayName: 2 },
    { thanks: {} },
  ]) {
    const result = await call(
      'POST',
      '/api/surveys',
      { name: 'Second', kind: 'NPS', question: 'How likely?', ...body },
      editor,
    )
    assert.ok([400, 409].includes(result.code))
  }
  assert.equal((await list()).length, 1)
  for (const fields of [
    { nonce: '' },
    { nonce: [] },
    { followUp: true },
    { followUp: 'Requested' },
    { followUp: null },
    { email: 'hi@example.org' },
    { followUp: true, email: 'invalid@address' },
    { text: 37 },
    { text: 'a'.repeat(4001) },
  ])
    assert.equal((await submit(c.token, fields)).code, 400)
  assert.deepEqual((await submit(c.token, { website: 'spam' })).data, { accepted: true })
  for (let i = 0; i < 30; i++) assert.equal((await submit(c.token, { website: 'spam' }, 'flood')).code, 200)
  const rate = await submit(c.token, {}, 'flood')
  assert.equal(rate.code, 429)
  assert.ok(Number(rate.headers['Retry-After']) > 0)
  assert.equal(scope.list('feedback').length, 0)
  assert.equal((await submit(c.token, {}, 'other')).code, 200)
})

test('Demo only attaches scores to untouched sample Survey rows and seeds once', async (t) => {
  const skip = new Set()
  let originals
  const { scope, store, auth, list } = await fixture(t, {
    samples: true,
    prepare: (s) => {
      const [a, b, c] = s.list('feedback').filter((f) => f.sample && f.source === 'Survey')
      s.put('feedback', { ...a, email: 'contact@example.test' })
      s.log(a.id, 'Editor', 'Updated contact')
      s.put('feedback', { ...b, rating: { kind: 'Stars', value: 4, max: 5 } })
      s.put('feedback', { ...c, sample: false })
      for (const row of [a, b, c]) skip.add(row.id)
      originals = new Map(s.list('feedback').map((f) => [f.id, f]))
    },
  })
  const campaigns = await list()
  assert.equal(campaigns.length, 1)
  const [c] = campaigns
  assert.equal(c.name, 'Product experience')
  const rows = scope.list('feedback')
  assert.equal(rows.length, originals.size)
  for (const f of rows) {
    const original = originals.get(f.id)
    if (skip.has(f.id) || f.source !== 'Survey' || !original.sample) {
      assert.deepEqual(f, original)
      assert.ok(!c.responses.includes(f.id))
    } else {
      assert.ok(c.responses.includes(f.id))
      assert.equal(f.rating.kind, 'NPS')
      assert.deepEqual(
        { ...f, version: original.version, rating: undefined },
        { ...original, rating: undefined },
      )
    }
  }
  for (const offset of [0, 30]) {
    const [from, to] = dateWindow(30, offset)
    const group = rows.filter(
      (f) => c.responses.includes(f.id) && Date.parse(f.createdAt) >= from && Date.parse(f.createdAt) < to,
    )
    assert.ok(group.length > 10)
    assert.ok(new Set(group.map((f) => f.rating.value)).size > 2)
  }
  const version = scope.version()
  surveyRoutes(Router(), store, auth, { demo: true })
  assert.equal(scope.version(), version)
  assert.deepEqual(await list(), campaigns)
})
