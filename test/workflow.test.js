import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { summarizeRatings } from '../shared/ratings.js'
import { createApp } from '../server/app.js'
import { filterItems, totalPeople, totalCompanies, linked, dateWindow } from '../shared/model.js'

async function fixture(t, options = {}) {
  const setupToken = randomBytes(20).toString('hex')
  const ctx = createApp({ setupToken, autoSync: false, ...options })
  const srv = ctx.app.listen(0, '127.0.0.1')
  await once(srv, 'listening')
  const url = 'http://127.0.0.1:' + srv.address().port
  t.after(() => {
    srv.close()
    ctx.close()
  })
  function client() {
    let cookie
    return async function request(
      path,
      body = undefined,
      expected = 200,
      method = body === undefined ? 'GET' : 'POST',
      headers = {},
    ) {
      const res = await fetch(url + '/api' + path, {
        method,
        headers: { ...(cookie ? { Cookie: cookie } : {}), 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body),
      })
      if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0]
      const json = await res.json()
      assert.equal(res.status, expected, method + ' ' + path + ': ' + (json.error || res.status))
      return json
    }
  }
  const admin = client(),
    anon = client()
  const password = 'branch-meadow-honey-123'
  const { user } = await admin('/auth/setup', {
    setupToken,
    name: 'Sam Nguyen',
    workspaceName: 'Demo',
    password,
    email: 'sam@example.com',
  })
  const scope = ctx.store.scope(user.workspaceId)
  async function member(role) {
    const member = client()
    const invite = await admin('/auth/invites', { email: role + '@example.com', role })
    const { user } = await member('/auth/accept', { token: invite.token, password, name: 'Team ' + role })
    return { member, user }
  }
  const push = (token, item, code = 201) =>
    anon('/v1/feedback', item, code, 'POST', { Authorization: 'Bearer ' + token })
  return { ctx, scope, admin, anon, user, member, push, url }
}
test('API and import preserve scores, skip replay, and never infer a theme for a score alone', async (t) => {
  const { admin, push, scope } = await fixture(t)
  const { token } = await admin('/sources', { provider: 'api', name: 'Web' }, 201)
  const rating = { kind: 'NPS', value: 0, max: 10 }
  const payload = { externalId: 'first', rating, person: 'Anne' }
  await push(token, payload)
  await push(token, { ...payload, externalId: 'second', person: 'Blake' })
  await push(token, { ...payload, externalId: 'other', rating: { ...rating, value: 12 } }, 400)
  const both = await admin('/import', {
    items: [{ rating }, { rating: { ...rating, value: 8 } }, { rating: { ...rating, value: 8 } }],
  })
  assert.deepEqual([both.created, both.duplicates], [2, 1])
  const { feedback, themes } = await admin('/workspace')
  assert.equal(feedback.length, 4)
  assert.equal(themes.length, 0)
  assert.equal(scope.unmatched().length, 0)
  assert.ok(feedback.every((f) => f.scoreOnly && f.text && !f.themeId))
  assert.deepEqual(feedback[0].rating, rating)
  assert.equal(filterItems(feedback, { ratingBand: ['Detractor'] }, {}, '').length, 3)
  assert.equal(filterItems(feedback, { ratingKind: ['NPS'], ratingScale: ['NPS / 10'] }, {}, '').length, 4)
  assert.equal((await admin('/discovery')).groups.length, 0)
  assert.deepEqual((await admin('/feedback/' + feedback[0].id + '/suggestions')).suggested, [])
  const a = await admin('/feedback', {
    rating: { kind: 'Stars', value: 5, max: 5 },
    text: 'The mobile app repeatedly crashes.',
  })
  assert.ok(!a.scoreOnly)
  assert.equal(a.rating.value, 5)
  await admin('/feedback', { rating: { kind: 'Stars', value: 0, max: 5 } }, 400)
})
test('rating summaries separate instruments and scales without losing zero responses', () => {
  const group = (kind, max, values) => values.map((value) => ({ kind, max, value }))
  const ratings = [
    ...group('NPS', 10, [0, 6, 7, 9, 10, 10]),
    ...group('CES', 7, [3, 4, 5, 6]),
    ...group('CSAT', 5, [1, 3, 4, 5]),
    ...group('CSAT', 2, [2]),
  ]
  assert.equal(summarizeRatings(ratings, 'NPS').score, 17)
  assert.equal(summarizeRatings(ratings, 'CSAT').score, 50)
  assert.equal(summarizeRatings(ratings, 'CSAT', 2).score, 100)
  assert.equal(summarizeRatings(ratings, 'CES').mean, 4.5)
  assert.equal(summarizeRatings(ratings, 'CES').positive, 1)
  assert.equal(summarizeRatings(ratings, 'Stars').score, null)
})
test('saved views track only newly ingested matches and preserve unread arrivals across users', async (t) => {
  const { admin, member } = await fixture(t)
  const { member: reader } = await member('viewer')
  const a = await admin('/feedback', { text: 'I need reports', source: 'Acme' })
  const v = await reader('/views', {
    name: 'Acme activity',
    alerts: true,
    filters: { source: ['Acme'], sort: 'Urgency' },
  })
  assert.equal(v.seenThrough, a.receivedVersion)
  assert.equal((await admin('/workspace')).views.length, 0)
  const path = '/views/' + v.id + '/alerts'
  await admin(path, { active: false }, 404)
  await reader(path, { active: true, through: v.seenThrough + 1000 }, 400)
  await reader('/views', { name: 'bad', filters: { sort: 'malformed' } }, 400)
  const b = await admin('/feedback', {
    source: 'Acme',
    text: 'Report export failed again',
    createdAt: '2026-05-01',
  })
  const c = await admin('/feedback', { source: 'Acme', text: 'Downloading reports broke today.' })
  await admin('/feedback', { source: 'Elsewhere', text: 'Unrelated report.' })
  await admin('/feedback/bulk', { items: [a], patch: { reviewed: true } })
  const matches = async () => {
    const {
      feedback,
      views: [view],
    } = await reader('/workspace')
    return filterItems(
      feedback.filter((f) => f.receivedVersion > view.seenThrough),
      view.filters,
      {},
      '',
    ).map((f) => f.id)
  }
  assert.deepEqual(await matches(), [b.id, c.id])
  await reader(path, { active: true, through: b.version })
  await reader(path, { active: true, through: a.version })
  assert.deepEqual(await matches(), [c.id])
  assert.equal((await reader(path, { active: false })).alerts, false)
  assert.equal((await reader(path, { active: true })).alerts, true)
  assert.deepEqual(await matches(), [])
})
test('team briefs compute frozen windows, filter cohorts, restrict access and mask attributed excerpts', async (t) => {
  const { admin, anon, member } = await fixture(t)
  const { member: view } = await member('viewer')
  const { member: editor } = await member('editor')
  const t1 = await admin('/themes', { title: 'Data export' })
  const t2 = await admin('/themes', { title: 'More formats' })
  const report = {
    themeId: t1.id,
    company: 'Drift',
    person: 'Ari',
    email: 'ari@example.org',
    source: 'Phone',
    text: 'Reports failed. My email is ari@example.org and phone +1 800 555 4567.',
  }
  await admin('/feedback', { ...report, createdAt: '2025-01-01T12:00:00Z' })
  const first = await admin('/feedback', { ...report, createdAt: '2025-01-07T18:30:00Z' })
  await admin('/feedback/bulk', { items: [first], patch: { otherThemes: [t2.id] } })
  await admin('/feedback', { ...report, createdAt: '2025-01-14T18:30:00Z' })
  await admin('/feedback', { ...report, source: 'Email', createdAt: '2025-01-08T00:00:00Z' })
  const version = (await admin('/workspace')).version
  const body = {
    title: 'Weekly brief',
    note: 'Follow up',
    version,
    scope: { source: 'Phone' },
    zone: 'Asia/Kolkata',
    days: 7,
    end: '2025-01-14',
    rank: 'Most reports',
    quotes: { [t1.id]: first.id },
  }
  await view('/briefs', body, 403)
  await anon('/briefs', undefined, 401)
  await admin('/briefs', { ...body, version: version - 1 }, 409)
  await admin('/briefs', { ...body, quotes: { other: first.id } }, 409)
  await admin('/briefs', { ...body, zone: 'nonsense' }, 400)
  await admin('/briefs', { ...body, end: '2048-01-01' }, 400)
  const { id } = await editor('/briefs', body, 201)
  const saved = await view('/briefs/' + id)
  assert.deepEqual(saved.ids, [first.id])
  assert.equal(saved.previous.reports, 1)
  assert.equal(saved.current.reports, 1)
  assert.equal(saved.top.length, 2)
  assert.equal(
    saved.top.find((t) => t.id === t1.id).quote.text,
    'Reports failed. My email is [email] and phone [number].',
  )
  assert.ok(!JSON.stringify(saved).includes('@example.org'))
  await admin('/feedback', { ...report, createdAt: '2025-01-09T10:00:00Z' })
  await admin('/themes/' + t1.id, { version: t1.version, title: 'Changed title' }, 200, 'PATCH')
  assert.deepEqual(await view('/briefs/' + id), saved)
  await view('/briefs/' + id + '/archive', { archived: true }, 403)
  await editor('/briefs/' + id + '/archive', { archived: true })
  assert.equal((await view('/briefs')).briefs[0].archived, 1)
})
test('custom webhook maps nested keys, optional fields and zero scores without storing the sample or trusting source labels', async (t) => {
  const { admin, member, push, scope } = await fixture(t)
  const { member: editor } = await member('editor')
  const mapping = {
    paths: {
      externalId: ['case.id'],
      score: ['results', '0', 'rating'],
      text: ['results', '0', 'comment'],
      company: ['customer', 'organization'],
    },
    rating: 'NPS',
  }
  const body = { provider: 'api', mapping, name: 'My webhook' }
  await admin('/sources', { ...body, mapping: { paths: { externalId: ['__proto__'], text: ['txt'] } } }, 400)
  await editor('/sources', body, 403)
  const { id, token } = await admin('/sources', body, 201)
  const url = '/sources/' + id + '/mapping'
  await editor(url, undefined, 403)
  assert.equal((await admin('/sources')).connections[0].mapped, true)
  const current = await admin(url)
  assert.deepEqual(current.mapping, mapping)
  const object = {
    'case.id': 0,
    results: [{ rating: '0', comment: 'It always hangs.' }],
    customer: { organization: 'Drift' },
    items: [{}],
    source: 'Fake',
    person: 'Unmapped',
    ownerId: 'abc',
    category: 'Praise',
  }
  await push(token, object)
  await push(token, object, 200)
  await push(
    token,
    [
      { ...object, 'case.id': 1 },
      { ...object, 'case.id': 2, results: [{ rating: 12 }] },
    ],
    400,
  )
  await push(token, { ...object, 'case.id': 3, results: [{ rating: '0' }] })
  await push(token, { ...object, 'case.id': 4, results: [{ comment: 'Only feedback comes through' }] })
  const rows = scope.list('feedback')
  assert.equal(rows.length, 3)
  const row = rows.find((f) => f.externalId === '0')
  assert.equal(row.rating.value, 0)
  assert.equal(row.source, 'My webhook')
  assert.equal(row.company, 'Drift')
  assert.equal(row.person, '')
  assert.equal(row.ownerId, null)
  assert.equal(rows.find((f) => f.externalId === '3').scoreOnly, true)
  const next = { version: current.version, mapping: { paths: { externalId: ['id'], text: ['content'] } } }
  await editor('/sources/' + id, next, 403, 'PATCH')
  await admin('/sources/' + id, next, 200, 'PATCH')
  await admin('/sources/' + id, next, 409, 'PATCH')
  await push(token, object, 400)
  await push(token, { id: 'post', content: 'Very quick loading.' })
  assert.equal(scope.list('feedback').length, 4)
  const history = await admin('/sources/' + id + '/history')
  assert.ok(history.some((h) => h.error))
  assert.ok(!JSON.stringify(history).includes('Drift'))
})
test('ticket handoff requires reviewed copy and per-target permission, attaches one ticket and suppresses intake loops', async (t) => {
  const calls = []
  let unblock
  const { admin, member, ctx } = await fixture(t, {
    fetch: async (url, opts) => {
      calls.push({ url, opts })
      if (opts.method === 'POST') {
        await new Promise((resolve) => {
          unblock = resolve
        })
        return Response.json({ number: 45 }, { status: 201 })
      }
      return Response.json([
        {
          id: '45',
          number: 45,
          title: 'Generated issue',
          body: 'Text',
          created_at: new Date().toISOString(),
        },
      ])
    },
  })
  const { member: editor } = await member('editor')
  const { member: viewer } = await member('viewer')
  const topic = await admin('/themes', { title: 'Exports fail' })
  const url = '/delivery/themes/' + topic.id
  const config = { repository: 'team/reports', token: 'fictional-private-write-key' }
  const settings = { provider: 'github', config, editors: false, confirmed: true }
  await editor('/delivery/targets', settings, 403)
  await admin('/delivery/targets', { ...settings, confirmed: false }, 400)
  const { id } = await admin('/delivery/targets', settings, 201)
  assert.equal((await editor(url)).targets.length, 0)
  assert.ok(!JSON.stringify(await admin('/delivery/targets')).includes(config.token))
  assert.ok(!ctx.store.db.prepare('SELECT secret FROM delivery_targets').get().secret.includes(config.token))
  const data = {
    title: 'Reviewed title',
    description: 'Reviewed summary',
    version: topic.version,
    target: id,
    targetVersion: 1,
    confirmed: true,
  }
  await editor(url, data, 403)
  await admin(url, { ...data, confirmed: false }, 400)
  await admin('/delivery/targets/' + id, { editors: true, enabled: true, version: 1 }, 200, 'PATCH')
  await admin(url, data, 409)
  data.targetVersion = 2
  assert.equal((await editor(url)).targets.length, 1)
  await viewer(url, data, 403)
  assert.equal(calls.length, 0)
  const sent = editor(url, data, 201)
  for (let i = 0; i < 50 && !unblock; i++) await new Promise((r) => setTimeout(r, 10))
  assert.ok(unblock)
  await admin(url, data, 409)
  const attempt = (await admin(url)).attempt
  assert.equal(attempt.state, 'sending')
  await admin(url + '/clear', { attempt: attempt.id, confirmed: true }, 409)
  await admin('/themes/' + topic.id, { priority: 'High', version: topic.version }, 200, 'PATCH')
  unblock()
  const result = await sent
  assert.equal(result.url, 'https://github.com/team/reports/issues/45')
  const updated = (await admin('/workspace')).themes[0]
  assert.equal(updated.priority, 'High')
  assert.equal(updated.issueUrl, result.url)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].opts.redirect, 'manual')
  assert.deepEqual(JSON.parse(calls[0].opts.body), { title: data.title, body: data.description })
  await admin(url, { ...data, version: updated.version }, 409)
  const source = await admin(
    '/sources',
    { provider: 'github', config: { repository: config.repository }, name: 'Development' },
    201,
  )
  const back = await admin('/sources/' + source.id + '/sync', {})
  assert.equal(back.created, 0)
})
test('lost tracker responses block duplicate delivery until an admin has checked the tracker', async (t) => {
  let n = 0
  const { admin } = await fixture(t, {
    fetch: async (url, opts) => {
      n++
      if (n === 1) throw Error('Uncertain')
      assert.equal(url, 'https://api.linear.app/graphql')
      assert.ok(JSON.parse(opts.body).query.includes('issueCreate'))
      return Response.json({
        data: { issueCreate: { success: true, issue: { url: 'https://linear.app/acme/issue/DEV-12' } } },
      })
    },
  })
  const topic = await admin('/themes', { title: 'Offline sync' })
  const url = '/delivery/themes/' + topic.id
  const config = { teamId: '9cfb482a-81e3-4154-b5b9-2c805e70a02d', token: 'team-key' }
  const { id } = await admin(
    '/delivery/targets',
    { provider: 'linear', config, editors: false, confirmed: true },
    201,
  )
  const data = {
    title: 'Improve sync',
    description: 'Draft',
    target: id,
    targetVersion: 1,
    version: topic.version,
    confirmed: true,
  }
  await admin(url, data, 502)
  await admin(url, data, 409)
  const { attempt } = await admin(url)
  assert.equal(n, 1)
  assert.equal(attempt.state, 'uncertain')
  await admin(url + '/clear', { attempt: attempt.id, confirmed: false }, 409)
  await admin(url + '/clear', { attempt: attempt.id, confirmed: true })
  assert.equal((await admin(url, data, 201)).url, 'https://linear.app/acme/issue/DEV-12')
  assert.equal(n, 2)
})
test('Jira issue uses its own authorized destination and structured description', async (t) => {
  const calls = []
  const { admin } = await fixture(t, {
    fetch: async (url, opts) => {
      calls.push({ url, opts })
      if (url.includes('tenant_info'))
        return Response.json({ cloudId: '9cfb482a-81e3-4154-b5b9-2c805e70a02d' })
      if (url.endsWith('/issue')) return Response.json({ key: 'VOC-125' }, { status: 201 })
      return Response.json({ access_token: 'test-only-token', token_type: 'Bearer', expires_in: 3600 })
    },
  })
  const topic = await admin('/themes', { title: 'Schedule reports' })
  const config = {
    project: 'VOC',
    type: '10005',
    subdomain: 'demo-site',
    clientId: 'service',
    token: 'fake-secret',
  }
  const { id } = await admin(
    '/delivery/targets',
    { provider: 'jira', config, editors: false, confirmed: true },
    201,
  )
  const data = {
    title: 'Schedule reports',
    description: 'First line\nSecond line',
    target: id,
    targetVersion: 1,
    version: topic.version,
    confirmed: true,
  }
  const sent = await admin('/delivery/themes/' + topic.id, data, 201)
  assert.equal(sent.url, 'https://demo-site.atlassian.net/browse/VOC-125')
  assert.equal(calls.length, 3)
  const fields = JSON.parse(calls[2].opts.body).fields
  assert.equal(fields.issuetype.id, '10005')
  assert.equal(fields.description.content[1].content[0].text, 'Second line')
})
test('similar report search uses reviewed translations across contacts, scopes and links without overwriting original work', async (t) => {
  const { admin, member } = await fixture(t)
  const { member: view } = await member('viewer')
  const first = await admin('/themes', { title: 'Billing issue' })
  const second = await admin('/themes', { title: 'Document downloads' })
  const text = 'Invoice PDF downloads always fail for our finance team.'
  const a = await admin('/feedback', {
    text: 'Erreur de téléchargement de facture',
    translation: text,
    email: 'a@example.com',
    themeId: first.id,
    source: 'Intercom',
  })
  const b = await admin('/feedback', { text, email: 'b@example.com', source: 'Zendesk', themeId: second.id })
  await admin('/feedback', { text, email: 'A@example.com', source: 'GitHub' })
  await admin('/feedback', { text, email: 'c@example.com', source: 'Intercom' })
  const related = await view('/feedback/' + a.id + '/related?cross=1')
  assert.equal(related.eligible, 1)
  assert.deepEqual(
    related.matches.map((hit) => hit.id),
    [b.id],
  )
  await view('/themes/' + first.id + '/attach', { version: first.version, items: [a, b] }, 403)
  await admin(
    '/themes/' + first.id + '/attach',
    { version: first.version, items: [a, { id: b.id, version: -1 }] },
    409,
  )
  const result = await admin('/themes/' + first.id + '/attach', { version: first.version, items: [a, b, b] })
  assert.equal(result.added, 1)
  const row = (await view('/workspace')).feedback.find((f) => f.id === b.id)
  assert.equal(row.themeId, second.id)
  assert.deepEqual(row.otherThemes, [first.id])
  const third = await admin('/themes', { title: 'Invoicing errors', items: [a, row], keepLinks: true })
  assert.deepEqual((await admin('/workspace')).feedback.find((f) => f.id === b.id).otherThemes, [
    first.id,
    third.id,
  ])
})
test('quarter estimates require versioned human input, overlap is counted once across shortlisted work', async (t) => {
  const { admin, member } = await fixture(t)
  const { member: viewer } = await member('viewer')
  const e = { reach: 800, impact: 0.5, confidence: 80, effort: 2, assumptions: 'Experiment' }
  const topic = await admin('/themes', { title: 'Export format' })
  const path = '/themes/' + topic.id + '/estimate'
  const body = { version: topic.version, estimate: e }
  await viewer(path, body, 403)
  for (const patch of [{ reach: 0 }, { impact: 0.7 }, { effort: 0 }, { effort: 1.235 }, { confidence: 101 }])
    await admin(path, { ...body, estimate: { ...e, ...patch } }, 400)
  const result = await admin(path, body)
  await admin(path, body, 409)
  assert.equal(result.priority, topic.priority)
  const { rice, planStats } = await import('../shared/planning.js')
  assert.equal(rice(result.estimate), 160)
  const f = { id: 'one', person: 'Ari', company: 'Acme' }
  const g = { id: 'two', person: 'Ari', company: 'Acme' }
  const counts = planStats(
    [result, { id: 'second' }],
    new Map([
      [topic.id, [f]],
      ['second', [f, g]],
    ]),
    [{ name: 'Acme', currency: 'USD', arr: 1234 }],
  )
  assert.deepEqual(
    [counts.people, counts.reports, counts.impact.totals.USD, counts.unknown, counts.effort],
    [1, 2, 1234, 1, 2],
  )
})
test('operator recovery expires other sessions and invitations, is single use and never signs the browser in', async (t) => {
  const { issueRecovery } = await import('../server/recovery.js')
  const { admin, anon, ctx, user, url: origin } = await fixture(t)
  const db = ctx.store.db
  const issue = () => issueRecovery(db, user.email).token
  const invite = await admin('/auth/invites', { email: 'case@example.com', role: 'viewer' })
  const old = issue()
  const token = issue()
  const password = 'private new login passphrase'
  await anon('/auth/reset', { token: old, password }, 410)
  const pair = await Promise.all(
    [0, 1].map(async () => {
      const r = await fetch(origin + '/api/auth/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      })
      return r.status
    }),
  )
  assert.deepEqual(pair.sort(), [200, 410])
  await admin('/workspace', undefined, 401)
  await anon('/workspace', undefined, 401)
  await anon('/auth/invite-info', { token: invite.token }, 410)
  await anon('/auth/reset', { token, password }, 410)
  await anon('/auth/login', { email: user.email, password })
  const fresh = issue()
  db.prepare('UPDATE auth_recovery SET expires_at=0').run()
  await admin('/auth/reset', { token: fresh, password }, 410)
  const next = issue()
  issueRecovery(db, user.email, true)
  await admin('/auth/reset', { token: next, password }, 410)
  const changed = issue()
  await anon('/auth/password', { currentPassword: password, newPassword: password + '2' })
  await admin('/auth/reset', { token: changed, password }, 410)
})
test('selected groups require independent people and exact quotes, then explicit versioned approval', async (t) => {
  let output
  const { admin, member } = await fixture(t, {
    analystEnv: { SONORA_ANALYST: 'mini-codex' },
    loadMini: async () => ({
      AgentRuntime: class {
        async run() {
          return { output }
        }
      },
    }),
  })
  const { member: view } = await member('viewer')
  const primary = await admin('/themes', { title: 'Original' })
  const quote = 'The filtered spreadsheet export is completely blank.'
  const rows = []
  for (const [person, source] of [
    ['Sam', 'Slack'],
    ['Bob', 'Email'],
    ['Mary', 'Helpdesk'],
    ['Sam', 'Chat'],
  ]) {
    rows.push(await admin('/feedback', { text: quote, person, source, themeId: primary.id }))
  }
  const propose = (selection, code) => admin('/analyst/preview', { purpose: 'group', selection }, code)
  const ask = async (selection, code) => {
    const { ticket } = await propose(selection)
    return admin('/analyst/synthesize', { ticket, purpose: 'group', confirmed: true }, code)
  }
  await propose(rows.slice(0, 1), 400)
  const items = rows.slice(0, 2)
  await view('/discovery/selection', { items }, 403)
  await admin('/discovery/selection', { items: [rows[0], rows[0]] }, 400)
  assert.equal((await admin('/discovery/selection', { items })).groups.length, 1)
  const group = {
    title: 'Broken spreadsheet exports',
    problem: 'Filtered downloads are blank.',
    evidence: ['E1', 'E2'].map((excerpt) => ({ excerpt, quote })),
  }
  output = { groups: [group] }
  const result = await ask(items)
  assert.equal(result.groups[0].evidence[1].quote, quote)
  assert.deepEqual((await ask([rows[0], rows[3]])).groups, [])
  output = { groups: [group, group] }
  await ask(rows, 502)
  output = {
    groups: [
      { ...group, evidence: [group.evidence[0], { excerpt: 'E2', quote: 'This is an invented quote.' }] },
    ],
  }
  await ask(items, 502)
  const data = { title: group.title, description: group.problem, items }
  await view('/themes/groups', { groups: [data] }, 403)
  await admin('/themes/groups', { groups: [{ ...data, items: [rows[0], rows[3]] }] }, 400)
  await admin(
    '/themes/groups',
    { groups: [data, { ...data, title: primary.title, items: rows.slice(2) }] },
    409,
  )
  assert.equal((await admin('/workspace')).themes.length, 1)
  const { ids } = await admin('/themes/groups', { groups: [data] })
  const workspace = await admin('/workspace')
  assert.equal(workspace.feedback.filter((r) => r.themeId === primary.id && linked(r, ids[0])).length, 2)
  await admin('/themes/groups', { groups: [data] }, 409)
  await admin('/discovery/selection', { items }, 409)
})
test('recording external contact is explicit, versioned, private and preserves the source', async (t) => {
  const { admin, member, scope } = await fixture(t)
  const { member: viewer } = await member('viewer')
  const { member: editor } = await member('editor')
  const item = await admin('/feedback', {
    text: 'Please let me know when the fix is ready.',
    followUp: 'Requested',
  })
  const path = '/feedback/' + item.id + '/contact'
  const body = {
    version: item.version,
    channel: 'Call',
    again: true,
    confirmed: true,
    date: '2027-01-12',
    draft: 'Private reply',
  }
  await viewer(path, body, 403)
  await editor(path, { ...body, confirmed: false }, 400)
  await editor(path, { ...body, date: '2027-02-29' }, 400)
  await editor(path, { ...body, version: undefined }, 409)
  const updated = await editor(path, body)
  assert.equal(updated.followUpDue, body.date)
  assert.equal(updated.followUp, 'Requested')
  assert.equal(updated.lastContactVia, 'Call')
  assert.ok(updated.lastContactAt)
  assert.ok(!JSON.stringify(updated).includes(body.draft))
  await editor(path, body, 409)
  const done = await editor(path, { ...body, again: false, version: updated.version })
  assert.equal(done.followUp, 'Done')
  assert.equal(done.followUpDue, '')
  assert.equal(done.text, item.text)
  await editor(path, { ...body, version: done.version }, 400)
  const portal = scope.put('feedback', { ...item, viaPortal: true })
  await editor(path, { ...body, version: portal.version }, 400)
  assert.ok(!JSON.stringify(await admin('/activity/' + item.id)).includes(body.draft))
})
test('advanced feedback queries support scopes, alternatives, exclusions, saved ranges and literal phrases', async (t) => {
  const { admin } = await fixture(t)
  const base = {
    text: 'An expensive\n morning coffee',
    source: 'Store review',
    person: 'Cliente',
    translation: 'Too expensive for latte',
    tags: ['Risk'],
  }
  const rows = [
    { ...base, id: 'coffee', createdAt: '2026-03-02T00:00:00' },
    {
      ...base,
      id: 'tea',
      text: 'Cheaper tea',
      translation: '',
      source: 'Cafe',
      createdAt: '2026-03-03T23:59:59',
    },
    { ...base, id: 'other', createdAt: '2026-03-04T00:00:00' },
  ]
  const results = (q, extra = {}) => filterItems(rows, { q, ...extra }, {}, '').map((r) => r.id)
  assert.deepEqual(results('source:"Store review" "expensive morning" -tea'), ['coffee', 'other'])
  assert.deepEqual(results('text:latte OR customer:cliente -tag:risk'), ['coffee', 'other'])
  assert.deepEqual(results('text:tea -source:store'), ['tea'])
  assert.deepEqual(results('id:coffee'), ['coffee'])
  assert.deepEqual(results('text:"morning coffee" -text:latte'), [])
  const filters = { q: 'coffee OR tea', period: ['2026-03-02', '2026-03-03'] }
  assert.deepEqual(results('', filters), ['coffee', 'tea'])
  assert.deepEqual(results('"coffee store"'), [])
  assert.deepEqual(results('.*'), [])
  const view = { filters, name: 'Menu', color: '#225588' }
  const saved = await admin('/views', view)
  assert.deepEqual(saved.filters, filters)
  await admin('/views', { ...view, filters: { period: ['2026-02-30', '2026-03-01'] } }, 400)
  await admin('/views', { ...view, filters: { period: ['2026-02-02', '2026-02-01'] } }, 400)
})
test('driver comparisons distinguish more mentions from higher share across complete local days', async () => {
  const { drivers } = await import('../shared/drivers.js')
  const now = new Date(2026, 11, 29, 12)
  const rows = []
  const add = (d, n, t, src = 'Support') => {
    for (let i = 0; i < n; i++)
      rows.push({
        createdAt: new Date(2026, 11, d, 12).toISOString(),
        person: 'Customer ' + i,
        source: src,
        themeId: i < t ? 't2' : 'other',
        otherThemes: i < t ? ['t1'] : [],
      })
  }
  add(15, 10, 3)
  add(22, 45, 4)
  add(28, 5, 1, 'App')
  add(29, 8, 8)
  add(14, 4, 4)
  rows.push({ ...rows[0], archived: true }, { ...rows[0], scoreOnly: true })
  const result = drivers(rows, 't1', 7, 'source', now)
  assert.equal(result.recent.count, 5)
  assert.equal(result.older.count, 3)
  assert.deepEqual(result.dates.recent, ['2026-12-22', '2026-12-28'])
  assert.equal(result.delta, 2)
  assert.ok(Math.abs(result.points + 20) < 1e-6)
  assert.equal(result.recent.people, 4)
  assert.equal(result.items.find((r) => r.name === 'App').points, null)
  for (const key of ['older', 'recent']) {
    const period = result.dates[key]
    const active = rows.filter((f) => !f.archived)
    for (const part of result.items)
      assert.equal(
        filterItems(
          active,
          { themeId: ['t1'], coverage: ['Written feedback'], period, source: [part.name] },
          {},
        ).length,
        part[key].count,
      )
  }
})
test('simultaneous review batches skip inherited assignments, stale versions and other reviewers', async (t) => {
  const { admin, member, user } = await fixture(t)
  const { member: editor, user: second } = await member('editor')
  const { member: viewer } = await member('viewer')
  const topic = await admin('/themes', { title: 'Team decisions', ownerId: user.id })
  const rows = []
  for (let i = 0; i < 13; i++)
    rows.push(
      await admin('/feedback', { text: 'Claim queue sample ' + i, themeId: i === 0 ? topic.id : null }),
    )
  await admin('/feedback/bulk', { items: [rows[1]], patch: { reviewed: true } })
  await admin('/feedback/bulk', { items: [rows[2]], patch: { area: 'Billing' } })
  const items = (await admin('/workspace')).feedback.sort((a, b) => a.version - b.version)
  const refs = [rows[0], rows[2], ...items.filter((f) => f.id !== rows[2].id)]
  const path = '/feedback/claim',
    body = { items: refs, limit: 5, ownerId: 'invalid' }
  await viewer(path, body, 403)
  await editor(path, { ...body, limit: 100 }, 400)
  const [a, b] = await Promise.all([admin(path, body), editor(path, body)])
  assert.equal(a.ids.length, 5)
  assert.equal(b.ids.length, 5)
  assert.equal(new Set([...a.ids, ...b.ids]).size, 10)
  await admin(path, body, 409)
  const results = (await admin('/workspace')).feedback
  for (const row of results) {
    if (a.ids.includes(row.id)) assert.equal(row.ownerId, user.id)
    else if (b.ids.includes(row.id)) assert.equal(row.ownerId, second.id)
    else assert.ok(rows.slice(0, 3).some((f) => f.id === row.id) && !row.ownerId)
  }
  assert.equal(filterItems(results, { batch: a.ids, ownerId: ['me'] }, {}, user.id).length, 5)
})
test('custom comparison ranges include local endpoints and compare the same number of preceding calendar days', async () => {
  const { comparisonRange } = await import('../shared/windows.js')
  const now = new Date(2026, 2, 12, 13)
  const days = (window) => window.map((d, i) => new Date(d - (i ? 1 : 0)).getDate())
  const a = comparisonRange({ period: ['2026-03-08', '2026-03-11'] }, now)
  assert.deepEqual(days(a.range), [8, 11])
  assert.deepEqual(days(a.lastRange), [4, 7])
  assert.equal(a.days, 4)
  assert.equal(a.partial, false)
  const single = comparisonRange({ period: ['2026-03-12', '2026-03-12'] }, now)
  assert.equal(single.days, 1)
  assert.equal(single.partial, true)
  assert.deepEqual(days(single.lastRange), [11, 11])
  assert.equal(comparisonRange({ period: ['1900-01-01', '2026-03-11'] }, now, 366).custom, false)
})
test('workspace changes require the reviewed version even if an old client omitted it', async (t) => {
  const { admin } = await fixture(t)
  const a = await admin('/themes', { title: 'Exports' })
  const b = await admin('/themes', { title: 'Settings' })
  const f = await admin('/feedback', { text: 'Please let me filter invoices', themeId: a.id })
  await admin('/feedback/bulk', { items: [{ id: f.id }], patch: { archived: true } }, 409)
  await admin('/themes/' + a.id, { title: 'Something else' }, 409, 'PATCH')
  await admin('/themes/' + a.id + '/merge', { to: b.id }, 409)
  const after = await admin('/workspace')
  assert.equal(after.feedback[0].version, f.version)
  assert.equal(after.themes.length, 2)
})
const example = {
  text: 'Everyone needs scheduled CSV exports for our finance team.',
  person: 'Sophie',
  company: 'Acme',
  externalId: 'same',
}
test('watch updates, mentions and follow-up dates are scoped, merge-safe and read-only for viewers', async (t) => {
  const { admin, member } = await fixture(t)
  const { member: watcher, user } = await member('viewer')
  const { member: editor } = await member('editor')
  const first = await admin('/themes', { title: 'Backup settings' })
  const second = await admin('/themes', { title: 'Configurable backups' })
  await watcher('/watches/' + first.id, { active: true })
  await editor('/activity/' + first.id, { text: 'Please check the example.', notify: user.id })
  await watcher('/activity/' + first.id, { text: 'Reply' }, 403)
  const work = (await watcher('/workspace')).work
  assert.equal(work.watches[0].notes, 1)
  assert.deepEqual(
    work.mentions.map((m) => m.subject),
    [first.id],
  )
  assert.deepEqual((await admin('/workspace')).work, { watches: [], mentions: [] })
  await admin('/mentions/' + work.mentions[0].n + '/read', {})
  assert.equal((await watcher('/workspace')).work.mentions.length, 1)
  await watcher('/mentions/' + work.mentions[0].n + '/read', {})
  assert.equal((await watcher('/workspace')).work.mentions.length, 0)
  await admin('/themes/' + first.id + '/merge', { to: second.id, version: first.version })
  assert.deepEqual(
    (await watcher('/workspace')).work.watches.map((w) => w.id),
    [second.id],
  )
  await watcher('/watches/' + second.id, { active: false })
  assert.deepEqual((await watcher('/workspace')).work.watches, [])
  const f = await admin('/feedback', {
    text: 'Can you call me about the backup issue?',
    followUp: 'Requested',
    followUpDue: '2026-12-20',
  })
  assert.equal(f.followUpDue, '2026-12-20')
  await admin('/feedback/bulk', { items: [f], patch: { followUpDue: '2027-02-29' } }, 400)
  await editor('/feedback/bulk', { items: [f], patch: { followUp: 'Done' } })
  assert.equal((await watcher('/workspace')).feedback[0].followUpDue, '')
})
test('reviewed copies are reversible and distinct customers, surveys and follow-ups stay active', async (t) => {
  const { admin, member } = await fixture(t)
  const { member: reader } = await member('viewer')
  const text = 'The mobile app freezes whenever I try to export my dashboard.'
  const a = await admin('/feedback', { text, email: 'user@example.org', source: 'Intercom' })
  const b = await admin('/feedback', { text, email: 'USER@example.org', source: 'Support' })
  const c = await admin('/feedback', { text, email: 'else@example.org', source: 'Email' })
  const d = await admin('/feedback', {
    text,
    email: a.email,
    source: 'Survey',
    rating: { kind: 'NPS', value: 7, max: 10 },
  })
  const e = await admin('/feedback', { text, email: a.email, source: 'Phone', followUp: 'Requested' })
  const decision = (repeat, choice = 'archive') => ({ original: a, repeat, decision: choice })
  await reader('/repeats', decision(b), 403)
  await admin('/repeats', decision(c), 409)
  await admin('/repeats', decision(d), 400)
  await admin('/repeats', decision(e), 400)
  await admin('/repeats', decision({ ...b, version: 0 }), 409)
  const archived = await admin('/repeats', decision(b))
  assert.ok(archived.archived)
  assert.equal(archived.duplicateOf, a.id)
  assert.equal(archived.text, text)
  await admin('/feedback/bulk', { items: [archived], patch: { archived: false } })
  const restored = (await admin('/workspace')).feedback.find((f) => f.id === b.id)
  assert.ok(!restored.duplicateOf)
  assert.ok(!restored.archived)
  const separated = await admin('/repeats', decision(restored, 'separate'))
  assert.deepEqual(separated.separateFrom, [a.id])
})
test('rating-based rules show an accurate backlog diff, protect edited labels and abort stale changes', async (t) => {
  const { admin, member, user } = await fixture(t)
  const { member: editor } = await member('editor')
  const create = (text, extra = {}) =>
    admin('/feedback', { text, rating: { kind: 'NPS', value: 4, max: 10 }, ...extra })
  const first = await create('The service stopped working for a short while.', { urgency: 'Low' })
  const second = await create('I got stuck on the payments page.')
  const reviewed = await create('I like the previous layout better.', { reviewed: true })
  await admin('/feedback/bulk', { items: [second], patch: { area: 'Billing' } })
  await admin(
    '/rules',
    { name: 'Mismatch', when: { ratingKind: 'NPS', ratingBand: 'Favorable' }, then: { tag: 'ok' } },
    400,
  )
  const rule = await admin('/rules', {
    name: 'Escalate low NPS',
    when: { ratingKind: 'NPS', ratingBand: 'Detractor' },
    then: { urgency: 'Critical', area: 'Workspace', tag: 'Escalated', ownerId: user.id },
  })
  const path = '/rules/' + rule.id
  await editor(path + '/preview', undefined, 403)
  const preview = await admin(path + '/preview')
  assert.equal(preview.total, 2)
  assert.equal(preview.proposals.find((p) => p.id === first.id).patch.urgency, undefined)
  assert.equal(preview.proposals.find((p) => p.id === second.id).patch.area, undefined)
  const apply = (p, status = 200) => admin(path + '/apply', { items: p, version: preview.version }, status)
  await apply([{ ...preview.proposals[0], patch: { area: 'Mobile' } }], 409)
  await admin('/feedback/bulk', {
    items: [preview.proposals[1]],
    patch: { translation: 'Testing the payment control' },
  })
  await apply(preview.proposals, 409)
  assert.ok((await admin('/workspace')).feedback.every((f) => !f.tags.includes('Escalated')))
  const next = await admin(path + '/preview')
  await apply(next.proposals)
  const all = await admin('/workspace')
  assert.equal(all.feedback.filter((f) => f.tags.includes('Escalated')).length, 2)
  assert.equal(all.feedback.find((f) => f.id === first.id).urgency, 'Low')
  assert.equal(all.feedback.find((f) => f.id === second.id).area, 'Billing')
  assert.equal(all.feedback.find((f) => f.id === reviewed.id).ownerId, null)
  assert.equal((await admin(path + '/preview')).total, 0)
  const incoming = await create('The headings overlap in my browser.')
  assert.equal(incoming.ownerId, user.id)
  assert.equal(incoming.urgency, 'Critical')
})
test('quote highlights only store valid source offsets, link work and follow theme merges', async (t) => {
  const { admin, member } = await fixture(t)
  const { member: reader } = await member('viewer')
  const one = await admin('/themes', { title: 'Scheduled CSV' })
  const two = await admin('/themes', { title: 'Custom format' })
  const item = await admin('/feedback', {
    text: 'Our export needs a schedule. We also need more PDF layouts.',
    themeId: one.id,
  })
  const path = '/feedback/' + item.id + '/highlights'
  const draft = { version: item.version, themeId: two.id, start: 29, end: item.text.length }
  await reader(path, draft, 403)
  await admin(path, { ...draft, end: 30000 }, 400)
  const added = await admin(path, draft)
  await admin(path, draft, 409)
  const get = async () => (await admin('/workspace')).feedback.find((f) => f.id === item.id)
  const result = await get()
  assert.deepEqual(result.otherThemes, [two.id])
  assert.equal(result.themeId, one.id)
  assert.equal(result.highlights.length, 1)
  const hit = result.highlights[0]
  assert.equal(result.text.slice(hit.start, hit.end), 'We also need more PDF layouts.')
  const inactive = await admin(path, { themeId: two.id, full: true, version: added.version })
  assert.ok((await get()).highlights[0].inactive)
  await admin(path, { themeId: two.id, full: false, version: inactive.version })
  await admin('/themes/' + two.id + '/merge', { version: two.version, to: one.id })
  const merged = await get()
  assert.equal(merged.highlights[0].themeId, one.id)
  assert.equal(merged.text, item.text)
  assert.equal(merged.otherThemes.length, 0)
  await admin(path, { newTheme: 'Invalid quote', version: merged.version, start: 0, end: 1 }, 400)
  assert.equal((await admin('/workspace')).themes.length, 2)
})
test('a server key is ingestion-only, scoped and revocable. Failed batches roll back', async (t) => {
  const { admin, anon, push, ctx } = await fixture(t)
  const { id, token } = await admin('/sources', { provider: 'api', name: 'Post-sale' }, 201)
  const b = await admin('/sources', { provider: 'api', name: 'Web' }, 201)
  await anon('/workspace', undefined, 401, 'GET', { Authorization: 'Bearer ' + token })
  await anon('/v1/feedback', example, 401)
  assert.ok(!JSON.stringify(await admin('/sources')).includes(token))
  assert.ok(!JSON.stringify(ctx.store.db.prepare('SELECT * FROM sources').all()).includes(token))
  const a = await push(token, example)
  assert.equal(a.created, 1)
  assert.equal((await push(token, example, 200)).duplicates, 1)
  const second = await push(b.token, {
    ...example,
    person: 'Ali',
    text: 'Please schedule weekly CSV exports.',
  })
  assert.ok(second.results[0].themeId)
  const after = await admin('/workspace')
  assert.equal(after.feedback.length, 2)
  assert.equal(totalPeople(after.feedback), 2)
  assert.equal(totalCompanies(after.feedback), 1)
  assert.equal(after.themes.length, 1)
  assert.ok(after.feedback.every((f) => f.themeId === after.themes[0].id))
  const invalid = await push(
    token,
    [
      { ...example, externalId: 'new' },
      { ...example, externalId: 'bad', category: 'Invalid' },
    ],
    400,
  )
  assert.match(invalid.error, /Row 2/)
  assert.equal((await admin('/workspace')).feedback.length, 2)
  assert.equal((await admin('/sources/' + id + '/history'))[0].created, 0)
  await admin('/sources/' + id, { enabled: false }, 200, 'PATCH')
  await push(token, example, 401)
  await admin('/sources/' + id, { enabled: true }, 200, 'PATCH')
  const rotated = await admin('/sources/' + id + '/rotate', {})
  await push(token, example, 401)
  await push(rotated.token, example, 200)
})
test('the whole team sees changes, views are personal and stale multi-edits are atomic', async (t) => {
  const { admin, member, anon } = await fixture(t)
  const { member: editor } = await member('editor')
  const { member: viewer } = await member('viewer')
  const a = await editor('/feedback', example)
  const b = await admin('/feedback', { text: 'I need an offline editor for rural work.' })
  const snap = await viewer('/workspace')
  assert.equal(snap.feedback.length, 2)
  await editor('/views', { name: 'Export leads', filters: { q: 'csv' } })
  assert.equal((await admin('/workspace')).views.length, 0)
  assert.equal((await editor('/workspace')).views.length, 1)
  await viewer('/feedback', { text: 'do not save' }, 403)
  await viewer('/feedback/bulk', { items: [a], patch: { archived: true } }, 403)
  await editor('/sources', { provider: 'api', name: 'Web' }, 403)
  await anon('/workspace', undefined, 401)
  await editor('/feedback/bulk', {
    items: [a],
    patch: { reviewed: true, category: 'Usability', followUp: 'Requested' },
  })
  await admin('/feedback/bulk', { items: [b, a], patch: { archived: true } }, 409)
  const changes = await admin('/workspace?since=' + snap.version)
  assert.equal(changes.feedback.length, 1)
  assert.equal(changes.feedback[0].reviewed, true)
  assert.equal(changes.feedback[0].followUp, 'Requested')
  assert.ok((await admin('/workspace')).feedback.every((f) => !f.archived))
  await editor('/activity/' + a.id, { text: 'Call customer for additional details.' })
  assert.equal((await viewer('/activity/' + a.id))[0].actor, 'Team editor')
  await viewer('/activity/' + a.id, { text: 'denied' }, 403)
  await editor('/feedback/bulk', { items: [b], patch: { url: 'javascript:void(0)' } }, 400)
  await editor('/feedback/bulk', { items: [b], patch: { ownerId: 'missing' } }, 400)
})
test('a theme merge preserves secondary links, assignments, evidence and audit history', async (t) => {
  const { admin, user } = await fixture(t)
  const a = await admin('/feedback', { text: 'Our consultants need a new way to book travel.' })
  const one = await admin('/themes', { title: 'Travel booking', items: [a], ownerId: user.id })
  const two = await admin('/themes', { title: 'Business trips' })
  const three = await admin('/themes', { title: 'Receipts' })
  const f = (await admin('/workspace')).feedback[0]
  await admin('/feedback/bulk', { items: [f], patch: { otherThemes: [two.id, three.id] } })
  const next = await admin(
    '/themes/' + two.id,
    { status: 'Planned', priority: 'High', version: two.version },
    200,
    'PATCH',
  )
  await admin('/themes/' + two.id, { status: 'Closed', version: two.version }, 409, 'PATCH')
  await admin('/themes/' + one.id + '/merge', { to: two.id, version: one.version })
  const result = await admin('/workspace')
  assert.equal(result.themes.find((t) => t.id === one.id).mergedInto, two.id)
  assert.equal(result.themes.find((t) => t.id === two.id).status, next.status)
  assert.equal(result.feedback[0].themeId, two.id)
  assert.deepEqual(result.feedback[0].otherThemes, [three.id])
  assert.ok(linked(result.feedback[0], three.id))
  assert.equal(result.feedback[0].text, a.text)
  assert.match((await admin('/activity/' + two.id))[0].action, /Merged/)
  await admin('/themes/' + two.id + '/merge', { to: one.id }, 400)
  await admin('/feedback/bulk', { items: result.feedback, patch: { themeId: one.id } }, 409)
})
test('routing rules extend vocabulary, preview terms, preserve sender input and respect disabled roles', async (t) => {
  const { admin, member, push } = await fixture(t)
  const { member: editor, user } = await member('editor')
  await editor('/taxonomy', { key: 'area', value: 'Payments' }, 403)
  await admin('/taxonomy', { key: 'area', value: 'Payments' })
  await admin('/taxonomy', { key: 'area', value: ' payments ' }, 400)
  await admin('/taxonomy', { key: 'category', value: 'Escalation' })
  const group = await admin('/themes', { title: 'Payment confirmation emails', area: 'Payments' })
  const { token } = await admin('/sources', { provider: 'api', name: 'Support' }, 201)
  await admin('/rules', { name: 'Unsafe', when: { phrases: [] }, then: { area: 'Payments' } }, 400)
  const rule = await admin('/rules', {
    name: 'Payment team',
    when: { source: 'Support', phrases: ['No receipt', 'missing receipt'] },
    then: { area: 'Payments', category: 'Escalation', themeId: group.id, ownerId: user.id, tag: 'review' },
  })
  await push(token, [
    { text: 'No receipt for the last purchase', externalId: '1', category: 'Bug' },
    { text: 'Missing receipt again', externalId: '2' },
  ])
  const { feedback } = await editor('/workspace')
  assert.deepEqual(
    feedback.map((f) => f.category),
    ['Bug', 'Escalation'],
  )
  assert.ok(
    feedback.every(
      (f) =>
        f.area === 'Payments' && f.themeId === group.id && f.ownerId === user.id && f.tags.includes('review'),
    ),
  )
  await admin('/auth/members/' + user.id, { active: false }, 200, 'PATCH')
  await push(token, { text: 'No receipt', externalId: '3' })
  assert.equal((await admin('/workspace')).feedback.at(-1).ownerId, null)
  await admin('/rules/' + rule.id, { version: rule.version, enabled: false }, 200, 'PATCH')
  await push(token, { text: 'No receipt', externalId: '4' })
  assert.equal((await admin('/workspace')).feedback.at(-1).routedBy, undefined)
  await editor('/workspace', undefined, 401)
})
test('sync schedules persist success, failures retain cursor and credential updates preserve source identity', async (t) => {
  let calls = 0
  const stub = async () => {
    calls++
    if (calls === 2)
      return new Response('untrusted upstream text', { status: 429, headers: { 'Retry-After': '1000' } })
    return Response.json({
      after_cursor: 'checkpoint-' + calls,
      end_of_stream: true,
      tickets: [{ id: 342, description: 'Invoice not working' }],
    })
  }
  const { ctx, admin } = await fixture(t, { fetch: stub })
  const config = { subdomain: 'team', token: 'sample_key_only' }
  const { id } = await admin('/sources', { provider: 'zendesk', config, name: 'Zendesk' }, 201)
  const db = ctx.store.db
  const stored = () => db.prepare('SELECT * FROM sources WHERE id=?').get(id)
  assert.equal(stored().secret.includes(config.token), false)
  db.prepare('UPDATE sources SET nextAt=0 WHERE id=?').run(id)
  await ctx.sync.tick()
  assert.equal(stored().total, 1)
  assert.match(stored().cursor, /checkpoint-1/)
  const status = await admin('/sources/' + id + '/sync', {}, 502)
  assert.doesNotMatch(status.error, /untrusted/)
  assert.ok(stored().nextAt > Date.now() + 990000)
  assert.match(stored().cursor, /checkpoint-1/)
  await ctx.sync.tick()
  assert.equal(calls, 2)
  await admin('/sources/' + id, { config: { ...config, subdomain: 'someone' } }, 400, 'PATCH')
  await admin('/sources/' + id, { config: { ...config, token: 'new-token' } }, 200, 'PATCH')
  await admin('/sources/' + id + '/sync', {})
  assert.equal(stored().total, 1)
  assert.match(stored().cursor, /checkpoint-3/)
  assert.equal((await admin('/sources/' + id + '/history'))[0].duplicates, 1)
})
test('a related theme can be suggested without changing feedback. Failure leaves manual review available', async (t) => {
  let fail = false
  const { admin } = await fixture(t, {
    semantic: {
      async rank(input, themes) {
        if (fail) throw Error('model unavailable')
        return [{ themeId: themes[0].id, score: 0.8, reasons: ['Meaning'] }]
      },
    },
  })
  await admin('/themes', { title: 'Plan subscriptions' })
  const item = await admin('/feedback', { text: 'A new mobile experience', themeId: null })
  const path = '/feedback/' + item.id + '/suggestions'
  assert.ok((await admin(path)).suggested.some((x) => x.semantic))
  fail = true
  assert.equal((await admin(path)).limited, true)
  assert.equal((await admin('/workspace')).feedback[0].themeId, null)
})
test('CSV retries ignore column order, and a repeated unknown voice cannot create a theme alone', async (t) => {
  const { admin } = await fixture(t)
  const input = { text: 'Please support scheduled PDF exports.', company: 'Example', source: 'Survey' }
  const first = await admin('/import', { items: [input] })
  const again = await admin('/import', {
    items: [{ source: input.source, company: input.company, text: input.text }],
  })
  assert.equal(first.created, 1)
  assert.equal(again.duplicates, 1)
  await admin('/import', { items: [{ ...input, text: 'Support scheduled PDF exports please.' }] })
  const data = await admin('/workspace')
  assert.equal(data.feedback.length, 2)
  assert.equal(data.themes.length, 0)
})

test('filters combine multi-field search, owner inheritance, date windows and multiple linked themes', () => {
  const when = new Date(2026, 11, 29)
  const items = [
    {
      themeId: 'a',
      otherThemes: ['b'],
      createdAt: when.toISOString(),
      person: 'Sam',
      tags: ['Accounts'],
      reviewed: false,
      company: 'Horizon',
      text: 'export today',
      sentiment: 'Negative',
    },
  ]
  const byId = { a: { title: 'PDF', ownerId: 'me1' }, b: { title: 'Report formats' } }
  const filters = {
    q: 'horizon REPORT',
    ownerId: ['me'],
    themeId: ['b'],
    tag: ['Accounts'],
    reviewed: ['Needs review'],
  }
  assert.equal(filterItems(items, filters, byId, 'me1', dateWindow(7, 0, when)).length, 1)
  assert.equal(filterItems(items, filters, byId, 'me1', dateWindow(7, 7, when)).length, 0)
  assert.equal(filterItems(items, filters, byId, 'me2').length, 0)
})
