import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import express from 'express'
import { createAuth } from '../server/auth.js'
import { createMatcher } from '../server/engine.js'
import { openStore } from '../server/store.js'
import { routes, seedWorkspace } from '../server/workflow.js'
import { portalRoutes } from '../server/portal.js'

const secret = () => randomBytes(32).toString('base64url')
async function fixture(t, demo = true) {
  const app = express()
  const store = openStore(':memory:')
  app.use(express.json())
  const setupToken = secret()
  const auth = createAuth(app, store.db, { demo, setupToken, secureCookies: false })
  if (demo) seedWorkspace(store, auth.demoWorkspaceId)
  routes(app, store, auth)
  portalRoutes(app, store, auth, { demo })
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: err.message }))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    store.db.close()
  })
  const url = 'http://127.0.0.1:' + server.address().port + '/api'
  function client() {
    let cookie
    return async (path, body, expected = 200, method = body === undefined ? 'GET' : 'POST') => {
      const res = await fetch(url + path, {
        method,
        headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
        body: JSON.stringify(body),
      })
      if (res.headers.has('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0]
      const json = await res.json()
      assert.equal(res.status, expected, method + ' ' + path + ' ' + (json.error || res.status))
      if (path.startsWith('/portal/public/')) assert.equal(res.headers.get('set-cookie'), null)
      if (expected === 429) assert.ok(Number(res.headers.get('retry-after')) > 0)
      return json
    }
  }
  const admin = client(),
    editor = client(),
    viewer = client(),
    anon = client()
  const { user } = demo
    ? await admin('/auth/me')
    : await admin('/auth/setup', {
        setupToken,
        email: 'pm@example.test',
        password: secret(),
        name: 'Private employee',
        workspaceName: 'Confidential team',
      })
  if (demo) {
    await editor('/auth/demo', { id: 'u2' })
    await viewer('/auth/demo', { id: 'u4' })
  }
  const { portal } = await admin('/portal')
  const visitor = secret()
  const go = (name, input = {}, status) =>
    anon('/portal/public/' + name, { token: portal.token, visitor, ...input }, status)
  const s = store.scope(user.workspaceId)
  return { admin, editor, viewer, anon, s, store, portal, visitor, go }
}

const draft = {
  themeId: 't4',
  title: 'Keep uploads safe',
  description: 'Pick up where you left off after switching apps.',
  stage: 'Planned',
  update: 'We’re testing photos.',
  visible: true,
  reviewed: true,
}
test('team mode starts paused with independent branding and zero public or sample data', async (t) => {
  const { portal, admin, go, anon } = await fixture(t, false)
  assert.equal(portal.enabled, false)
  assert.match(portal.token, /^[\w-]{43}$/)
  assert.equal(portal.token, (await admin('/portal')).portal.token)
  await anon('/portal', undefined, 401)
  await anon('/portal/ideas', draft, 401)
  await go('board', {}, 404)
  await go('submit', { receipt: secret(), text: 'No' }, 404)
  await admin('/portal', { ...portal, enabled: true }, 400, 'PATCH')
  const enabled = { ...portal, brand: 'Aster', enabled: true, reviewed: true }
  const next = await admin('/portal', enabled, 200, 'PATCH')
  await admin('/portal', enabled, 409, 'PATCH')
  const board = await go('board')
  assert.equal(board.portal.brand, 'Aster')
  assert.equal(board.portal.demo, false)
  assert.deepEqual(board.ideas, [])
  assert.doesNotMatch(JSON.stringify(board), /Confidential|employee|example.test/)
  await go('board', { token: secret() }, 404)
  const receipt = secret()
  await go('submit', { receipt, text: 'A private question' })
  await admin('/portal', { ...next.portal, enabled: false }, 200, 'PATCH')
  await go('receipt', { receipt }, 404)
  await go('board', {}, 404)
})
test('review gates and optimistic edits keep originals, internal status and hidden updates private', async (t) => {
  const { portal, admin, editor, viewer, go, s } = await fixture(t)
  const initial = await go('board')
  assert.equal(initial.ideas.length, 5)
  assert.equal(initial.portal.demo, true)
  assert.ok(initial.ideas.every((i) => i.votes > 0))
  const privateTheme = s.get('theme', 't4')
  await viewer('/portal/ideas', draft, 403)
  await editor('/portal', { ...portal, enabled: false }, 403, 'PATCH')
  await editor('/portal/ideas', { ...draft, reviewed: false }, 400)
  await editor('/portal/ideas', { ...draft, themeId: 'missing' }, 404)
  await editor('/portal/ideas', { ...draft, stage: 'Internal only' }, 400)
  const { ideas } = await editor('/portal/ideas', draft)
  const idea = ideas.find((i) => i.themeId === draft.themeId)
  assert.notEqual(idea.id, privateTheme.id)
  await editor('/portal/ideas', draft, 409)
  await admin(
    '/themes/t4',
    {
      version: privateTheme.version,
      title: 'Confidential title',
      description: 'Private notes',
      issueUrl: 'https://private.test/ticket',
      status: 'Shipped',
    },
    200,
    'PATCH',
  )
  await admin('/activity/t4', { text: 'Only employees can see this' })
  const board = await go('board')
  const visible = board.ideas.find((i) => i.id === idea.id)
  assert.deepEqual(
    Object.keys(visible).sort(),
    ['id', 'title', 'description', 'stage', 'votes', 'voted', 'updatedAt', 'createdAt', 'updates'].sort(),
  )
  assert.equal(visible.stage, 'Planned')
  assert.equal(visible.updates[0].body, draft.update)
  assert.doesNotMatch(
    JSON.stringify(board),
    /Confidential|Shipped|employees|Mobile app crashes|Ava Patel|themeId|private\.test|"email":/i,
  )
  const path = '/portal/ideas/' + idea.id
  const change = { ...idea, stage: 'In progress', reviewed: true, update: 'Try our beta.' }
  await viewer(path, change, 403, 'PATCH')
  const updated = await editor(path, change, 200, 'PATCH')
  await editor(path, change, 409, 'PATCH')
  const after = updated.ideas.find((i) => i.id === idea.id)
  assert.equal(after.updates.length, 2)
  await editor(path, { ...after, visible: false }, 200, 'PATCH')
  assert.ok(!(await go('board')).ideas.some((i) => i.id === idea.id))
  await go('vote', { ideaId: idea.id, voted: true }, 404)
  await go('submit', { ideaId: idea.id, text: 'private', receipt: secret() }, 404)
  assert.deepEqual((await admin('/portal')).submissions, [])
})
test('votes may be undone, are unique per visitor and idea and have per-IP limits', async (t) => {
  const { go, visitor, store } = await fixture(t)
  const first = (await go('board')).ideas[0]
  const vote = { ideaId: first.id, voted: true }
  const results = await Promise.all(Array.from({ length: 3 }, () => go('vote', vote)))
  assert.ok(results.every((r) => r.voted && r.votes === first.votes + 1))
  const other = secret()
  assert.equal((await go('board', { visitor: other })).ideas[0].voted, false)
  assert.equal((await go('vote', { ...vote, visitor: other })).votes, first.votes + 2)
  assert.equal((await go('vote', { ...vote, voted: false })).votes, first.votes + 1)
  assert.equal((await go('board')).ideas[0].voted, false)
  await go('vote', { ...vote, visitor: 'invalid' }, 400)
  await go('vote', { ...vote, voted: 'yes' }, 400)
  const rows = store.db.prepare('SELECT * FROM voice_votes').all()
  assert.equal(rows.length, 2)
  assert.ok(!JSON.stringify(rows).includes(visitor))
  for (let i = 7; i < 60; i++) await go('vote', vote)
  await go('vote', vote, 429)
})
test('a private submission reaches normal routing once, rejects injected fields, follows theme merges and protects its receipt', async (t) => {
  const { s, go, admin, portal, store } = await fixture(t)
  const example = (await admin('/portal')).ideas.find((i) => i.themeId === 't6')
  await admin('/themes/t6/merge', { to: 't8', version: s.get('theme', 't6').version })
  const receipt = secret()
  const input = {
    receipt,
    ideaId: example.id,
    text: 'Please fix my private checklist for Friday',
    company: 'Private company',
    person: 'Sensitive',
    email: 'name@example.test',
    contact: true,
    archived: true,
    reviewed: true,
    ownerId: 'u4',
    source: 'Injected',
    themeId: 't2',
    tags: ['fake'],
    createdAt: '2001-01-01',
  }
  await go('submit', { ...input, email: 'invalid' }, 400)
  await go('submit', { ...input, email: '' }, 400)
  await go('submit', { ...input, text: 'x'.repeat(6001) }, 400)
  await go('submit', { ...input, receipt: 'short' }, 404)
  assert.deepEqual(await go('submit', input), { received: true })
  await go('submit', input)
  await go('submit', { ...input, text: 'replay changed' }, 409)
  const state = await admin('/portal')
  assert.equal(state.submissions.length, 1)
  const submission = state.submissions[0]
  const f = s.get('feedback', submission.feedbackId)
  assert.equal(f.source, 'Customer portal')
  assert.equal(f.themeId, 't8')
  assert.equal(f.followUp, 'Requested')
  assert.equal(f.email, input.email)
  assert.equal(f.archived, false)
  assert.equal(f.reviewed, false)
  assert.notEqual(f.ownerId, 'u4')
  assert.ok(!f.tags.includes('fake'))
  assert.ok(!JSON.stringify(state).includes(receipt))
  assert.ok(!JSON.stringify(store.db.prepare('SELECT * FROM voice_receipts').all()).includes(receipt))
  await go('receipt', { receipt: secret() }, 404)
  await go('receipt', { receipt, token: secret() }, 404)
  const result = await go('receipt', { receipt })
  assert.equal(result.status, 'Received')
  assert.deepEqual(result.messages, [])
  for (const secretValue of [
    input.email,
    input.text,
    input.company,
    input.person,
    f.id,
    receipt,
    portal.token,
  ]) {
    assert.ok(!JSON.stringify([result, await go('board')]).includes(secretValue))
  }
})
test('a customer can reopen or confirm a fix once per resolved team reply without revealing private data', async (t) => {
  const { go, editor, s } = await fixture(t)
  const receipt = secret()
  await go('submit', { text: 'A private upload failed', receipt })
  const first = (await editor('/portal')).submissions[0]
  const path = '/portal/submissions/' + first.feedbackId
  const reply = async (body) =>
    editor(path + '/reply', {
      version: (await editor(path)).version,
      status: 'Resolved',
      body,
      reviewed: true,
    })
  await go('confirmation', { receipt, answer: 'Confirmed fixed', version: 1 }, 409)
  await reply('We have applied a fix.')
  const initial = await go('receipt', { receipt })
  assert.equal(initial.confirmation.state, 'Awaiting confirmation')
  const no = { receipt, answer: 'Still affected', version: initial.confirmation.version }
  const get = () => s.get('feedback', first.feedbackId)
  s.put('feedback', { ...get(), reviewed: true })
  await go('confirmation', { ...no, receipt: secret() }, 404)
  const after = await go('confirmation', no)
  assert.equal(after.status, 'Under review')
  assert.equal(get().reviewed, false)
  assert.equal(get().portalCheck, 'Still affected')
  assert.equal((await editor('/portal')).submissions[0].awaiting, true)
  assert.deepEqual(await go('confirmation', no), after)
  await go('confirmation', { ...no, answer: 'Confirmed fixed' }, 409)
  await reply('We fixed the other error too.')
  const latest = await go('receipt', { receipt })
  await go('confirmation', no, 409)
  const yes = await go('confirmation', {
    receipt,
    answer: 'Confirmed fixed',
    version: latest.confirmation.version,
  })
  assert.equal(yes.confirmation.state, 'Confirmed fixed')
  assert.equal(get().portalCheck, 'Confirmed fixed')
  assert.equal((await editor('/portal')).submissions[0].awaiting, false)
  assert.equal(yes.messages.length, 4)
  assert.ok(!JSON.stringify(yes).includes('private upload'))
  assert.ok(!JSON.stringify(await go('board')).includes('Confirmed fixed'))
  await go('reply', { receipt, body: 'Another issue happened.', nonce: secret() })
  assert.equal(get().portalCheck, null)
  assert.equal((await go('receipt', { receipt })).status, 'Under review')
})
test('private messages require a receipt or editor, preserve history, and handle stale replies and retries', async (t) => {
  const { go, viewer, editor, anon, admin, s } = await fixture(t)
  const receipt = secret()
  await go('submit', { text: 'An account question', receipt, contact: true, email: 'someone@example.test' })
  const initial = (await editor('/portal')).submissions[0]
  const path = '/portal/submissions/' + initial.feedbackId
  const customer = { nonce: secret(), receipt, body: 'More details from me' }
  await go('reply', { ...customer, receipt: secret() }, 404)
  await go('reply', customer)
  await go('reply', customer)
  await go('reply', { ...customer, body: 'Edited' }, 409)
  const thread = await editor(path)
  assert.equal(thread.messages.length, 1)
  assert.equal(s.get('feedback', initial.feedbackId).followUp, 'Requested')
  const reply = {
    version: thread.version,
    status: 'Under review',
    body: 'Thanks. We’ve reproduced this.',
    reviewed: true,
  }
  await viewer(path + '/reply', reply, 403)
  await anon(path, undefined, 401)
  await anon(path + '/reply', reply, 401)
  await editor(path + '/reply', { ...reply, version: initial.version }, 409)
  await editor(path + '/reply', { ...reply, reviewed: false }, 400)
  await editor(path + '/reply', { ...reply, status: 'Private triage' }, 400)
  const state = await editor(path + '/reply', reply)
  assert.equal(state.submissions[0].awaiting, false)
  await admin('/activity/' + initial.feedbackId, { text: 'Private investigation' })
  const current = await go('receipt', { receipt })
  assert.equal(current.status, reply.status)
  assert.deepEqual(
    current.messages.map((m) => m.body),
    [customer.body, reply.body],
  )
  assert.doesNotMatch(
    JSON.stringify(current),
    /James Wilson|Ava Patel|Private investigation|someone|feedbackId|nonce|email/,
  )
  assert.ok(!JSON.stringify(await go('board')).includes(reply.body))
  const original = s.get('feedback', initial.feedbackId)
  s.put('feedback', { ...original, reviewed: true, followUp: 'Done' })
  const more = { ...customer, nonce: secret(), body: 'One more thing' }
  await go('reply', more)
  const unreviewed = s.get('feedback', initial.feedbackId)
  assert.equal(unreviewed.reviewed, false)
  assert.equal(unreviewed.followUp, 'Done')
  assert.equal(unreviewed.text, original.text)
  s.put('feedback', { ...unreviewed, reviewed: true })
  await go('reply', more)
  assert.equal(s.get('feedback', initial.feedbackId).reviewed, true)
  s.put('feedback', { ...unreviewed, reviewed: true, archived: true })
  await go('reply', { ...more, nonce: secret(), body: 'Another message' })
  const archived = s.get('feedback', initial.feedbackId)
  assert.equal(archived.reviewed, true)
  assert.equal(archived.archived, true)
  assert.equal((await admin('/portal')).submissions[0].awaiting, true)
})

test('optional public rating obeys the configured survey and the ingest score-only convention', async (t) => {
  const { admin, portal, s, go } = await fixture(t)
  assert.equal((await go('board')).portal.survey, 'CSAT')
  for (const value of [0, 6, null, 4.5]) {
    await go('submit', { receipt: secret(), rating: { kind: 'CSAT', value } }, 400)
  }
  await go('submit', { receipt: secret(), rating: { kind: 'CES', value: 4 } }, 409)
  await go('submit', { receipt: secret(), rating: { kind: 'CSAT', value: 5, max: 500 } })
  const next = await admin('/portal', { ...portal, survey: 'NPS', reviewed: true }, 200, 'PATCH')
  await go('submit', { receipt: secret(), rating: { kind: 'NPS', value: 0 } })
  const after = await admin('/portal', { ...next.portal, survey: 'Off', reviewed: true }, 200, 'PATCH')
  assert.equal((await go('board')).portal.survey, 'Off')
  await go('submit', { receipt: secret(), rating: { kind: 'NPS', value: 8 } }, 409)
  const scores = after.submissions.map((r) => s.get('feedback', r.feedbackId))
  assert.equal(scores.length, 2)
  assert.ok(scores.every((f) => f.scoreOnly && f.themeId === null))
  assert.deepEqual(scores.find((f) => f.rating.kind === 'NPS').rating, { kind: 'NPS', value: 0, max: 10 })
  assert.deepEqual(scores.find((f) => f.rating.kind === 'CSAT').rating, { kind: 'CSAT', value: 5, max: 5 })
  assert.doesNotMatch(JSON.stringify(await go('board')), /rating|positive|negative|CSAT|NPS/i)
})
test('only a visitor-selected public idea follows a private receipt and unpublishing it takes effect immediately', async (t) => {
  const { admin, go, s } = await fixture(t)
  const { ideas } = await admin('/portal')
  const idea = ideas.find((i) => i.themeId === 't2')
  const receipt = secret()
  const other = secret()
  await go('submit', { text: 'Please keep my report private', receipt, ideaId: idea.id })
  await go('submit', { text: 'Please include totals on this report', receipt: other })
  const submissions = (await admin('/portal')).submissions
  const inferred = submissions.find((r) => !r.ideaId)
  const record = s.get('feedback', inferred.feedbackId)
  s.put('feedback', { ...record, themeId: idea.themeId })
  assert.equal((await go('receipt', { receipt: other })).idea, undefined)
  const path = '/portal/ideas/' + idea.id
  const publicUpdate = { ...idea, stage: 'Planned', update: 'The export is coming soon.', reviewed: true }
  const published = await admin(path, publicUpdate, 200, 'PATCH')
  const detail = await go('receipt', { receipt })
  assert.equal(detail.status, 'Received')
  assert.equal(detail.idea.title, idea.title)
  assert.equal(detail.idea.stage, 'Planned')
  assert.equal(detail.idea.latest, publicUpdate.update)
  assert.equal(detail.idea.themeId, undefined)
  await admin(path, { ...published.ideas.find((i) => i.id === idea.id), visible: false }, 200, 'PATCH')
  assert.equal((await go('receipt', { receipt })).idea, undefined)
  assert.equal((await go('receipt', { receipt })).status, 'Received')
})
test('public write limits apply independently of visitor tokens, leaving existing receipts readable', async (t) => {
  const { go, admin } = await fixture(t)
  const receipt = secret()
  for (let i = 0; i < 10; i++)
    await go('submit', { text: 'Request ' + i, receipt: i ? secret() : receipt, visitor: secret() })
  await go('submit', { text: 'Too many', receipt: secret(), visitor: secret() }, 429)
  assert.equal((await go('receipt', { receipt })).status, 'Received')
  assert.equal((await admin('/portal')).submissions.length, 10)
})

test('an editor can hide and restore a past update without leaking its text or hiding the idea', async (t) => {
  const { admin, editor, viewer, go } = await fixture(t)
  const { ideas } = await admin('/portal')
  const [idea, other] = ideas.filter((i) => i.updates.length)
  const patch = '/portal/ideas/' + idea.id
  const receipt = secret()
  const update = idea.updates[0]
  await go('submit', { text: 'Linked report', ideaId: idea.id, receipt })
  assert.equal((await go('receipt', { receipt })).idea.latest, update.body)
  const input = { ...idea, reviewed: true, hiddenUpdates: [update.id] }
  await viewer(patch, input, 403, 'PATCH')
  await editor(patch, { ...input, hiddenUpdates: [other.updates[0].id] }, 400, 'PATCH')
  await editor(patch, { ...input, reviewed: false }, 400, 'PATCH')
  const result = await editor(patch, input, 200, 'PATCH')
  const hidden = result.ideas.find((i) => i.id === idea.id)
  assert.equal(hidden.updates[0].hidden, 1)
  assert.equal(hidden.updates[0].body, update.body)
  assert.equal((await go('receipt', { receipt })).idea.latest, null)
  const board = await go('board')
  assert.ok(board.ideas.find((i) => i.id === idea.id))
  assert.ok(!JSON.stringify(board).includes(update.body))
  assert.deepEqual(Object.keys(board.ideas.find((i) => i.id === other.id).updates[0]).sort(), [
    'at',
    'body',
    'stage',
  ])
  await editor(patch, { ...hidden, reviewed: true, hiddenUpdates: [] }, 200, 'PATCH')
  assert.equal((await go('receipt', { receipt })).idea.latest, update.body)
})

test('the embed creates one plain launch link on the script origin with no host data or login token', () => {
  const source = readFileSync(new URL('../public/heardoften-widget.js', import.meta.url), 'utf8')
  function element(tag) {
    return {
      tag,
      dataset: {},
      style: {},
      children: [],
      append(node) {
        this.children.push(node)
      },
      prepend(node) {
        this.children.unshift(node)
      },
      setAttribute(name, value) {
        this[name] = value
      },
    }
  }
  const token = secret()
  const document = {
    body: element('body'),
    currentScript: {
      src: 'https://portal.example.test/sonora-widget.js?version=1',
      dataset: { portal: 'invalid' },
    },
    querySelector() {
      return this.body.children[0]
    },
    createElement: element,
    createElementNS: (ns, tag) => element(tag),
  }
  const install = () => runInNewContext(source, { document, URL })
  install()
  assert.equal(document.body.children.length, 0)
  document.currentScript.dataset = { portal: token, mode: 'form', side: 'left', label: '<b>Send ideas</b>' }
  install()
  install()
  assert.equal(document.body.children.length, 1)
  const link = document.body.children[0].children[0]
  assert.equal(link.tag, 'a')
  assert.equal(link.href, 'https://portal.example.test/#/portal/' + token + '?share=1')
  assert.equal(link.target, '_blank')
  assert.equal(link.rel, 'noopener noreferrer')
  assert.equal(link.referrerPolicy, 'no-referrer')
  assert.equal(link.style.left, '18px')
  assert.equal(link.textContent, '<b>Send ideas</b>')
  assert.equal(link.innerHTML, undefined)
  assert.equal(link.style.background, '#5434b8')
  for (const mode of ['board', 'roadmap', 'updates', 'survey']) {
    document.body = element('body')
    document.currentScript.dataset = { portal: token, mode, tone: 'Lagoon' }
    install()
    const target = document.body.children[0].children[0]
    const suffix = mode === 'board' ? '' : '?' + mode + '=1'
    assert.equal(target.href, 'https://portal.example.test/#/portal/' + token + suffix)
    assert.equal(target.style.right, '18px')
    assert.equal(target.style.background, '#006c63')
  }
})

test('offline idea suggestions ignore generic words while matching specific published requests', async (t) => {
  const { go } = await fixture(t)
  const { ideas } = await go('board')
  const match = createMatcher()
  const suggest = (text) => ideas.find((i) => i.id === match({ text }, ideas).themeId)?.title
  assert.equal(suggest('Please keep the accessibility panel open when switching accounts.'), undefined)
  assert.equal(suggest('Please keep working on this'), undefined)
  assert.equal(suggest('Please sync my calendar events'), 'Keep calendar events in sync')
  assert.equal(suggest('Can I turn off Slack notifications?'), 'Quiet hours for Slack')
  assert.equal(suggest('Excel export please'), 'Export a filtered report to Excel')
})
