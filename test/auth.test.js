import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { DatabaseSync } from 'node:sqlite'
import express from 'express'
import { createAuth } from '../server/auth.js'

const setupToken = 'test-only-setup-token-789'
const password = 'a long test password'
const admin = { setupToken, workspaceName: 'Northwind', email: 'Admin@Example.org', name: 'Kim', password }
const url = '/api/auth/'

// All requests use a fresh in-memory database and an ephemeral loopback listener.
async function fixture(t, options = {}, sharedDatabase) {
  const db = sharedDatabase || new DatabaseSync(':memory:')
  const app = express()
  app.use(express.json())
  const auth = createAuth(app, db, { secureCookies: false, setupToken, ...options })
  app.get('/read', auth.requireUser, (req, res) => res.json(req.user))
  app.get('/write', auth.requireEditor, (req, res) => res.json(req.user))
  app.get('/manage', auth.requireAdmin, (req, res) => res.json(req.user))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve))
    if (!sharedDatabase) db.close()
  })
  async function request(path, status, body, cookie, method, headers = {}) {
    const response = await fetch(
      'http://127.0.0.1:' + server.address().port + (path.startsWith('/') ? path : url + path),
      {
        method: method || (body === undefined ? 'GET' : 'POST'),
        headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...headers },
        body: JSON.stringify(body),
      },
    )
    const data = await response.json()
    if (status) assert.equal(response.status, status, `${path} -> ${response.status}: ${data.error || ''}`)
    if (response.status >= 400) assert.deepEqual(Object.keys(data), ['error'])
    const value = response.headers.get('set-cookie')
    return { status: response.status, data, cookie: value?.split(';')[0], headers: response.headers }
  }
  return { request, auth, db }
}

test('team first run requires a private setup token, rejects demo and issues a secure session', async (t) => {
  const { request, auth, db } = await fixture(t, { secureCookies: true })
  const initial = await request('me', 200)
  assert.deepEqual(initial.data, {
    user: null,
    workspace: null,
    demo: false,
    demoUsers: [],
    needsSetup: true,
  })
  assert.equal(initial.headers.get('cache-control'), 'no-store')
  await request('/read', 401)
  await request('demo', 404, { id: 'u1' })
  await request('setup', 403, { ...admin, setupToken: 'incorrect' })
  await request('setup', 400, { ...admin, password: 'short' })
  await request('setup', 400, { ...admin, email: 'bad' })
  const results = await Promise.all([
    request('setup', null, admin),
    request('setup', null, { ...admin, email: 'other@example.org' }),
  ])
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409])
  const { cookie, data, headers } = results.find((r) => r.status === 200)
  assert.equal(data.workspace.name, 'Northwind')
  assert.equal(data.user.role, 'admin')
  assert.equal(data.user.workspaceId, data.workspace.id)
  assert.equal(auth.listMembers(data.workspace.id).length, 1)
  assert.deepEqual(auth.listMembers('different'), [])
  assert.equal(JSON.stringify(data).includes(password), false)
  assert.equal(JSON.stringify(data).includes(setupToken), false)
  const flags = headers.get('set-cookie')
  assert.match(flags, /^__Host-/)
  for (const flag of ['Path=/', 'HttpOnly', 'SameSite=Strict', 'Secure']) assert.ok(flags.includes(flag))
  assert.doesNotMatch(flags, /Domain=/)
  assert.notEqual(db.prepare('SELECT password_hash FROM auth_users').get().password_hash, password)
  assert.equal(db.prepare('SELECT length(hash) n FROM auth_sessions').get().n, 32)
  assert.deepEqual((await request('/manage', 200, undefined, cookie)).data, data.user)
  await request('setup', 409, admin)
  await request('me', 403, undefined, cookie, 'GET', { 'Sec-Fetch-Site': 'cross-site' })
  assert.throws(() => createAuth(express(), db, { demo: true }), /different databases/)
})

test('unconfigured and rate-limited setup both fail closed', async (t) => {
  const unconfigured = await fixture(t, { setupToken: '' })
  await unconfigured.request('setup', 503, { ...admin, setupToken: '' })
  const { request } = await fixture(t)
  for (let i = 0; i < 8; i++) await request('setup', 403, { ...admin, setupToken: 'wrong' })
  const response = await request('setup', 429, admin)
  assert.ok(Number(response.headers.get('retry-after')) > 0)
  assert.equal((await request('me', 200)).data.needsSetup, true)
})

test('reopening an initialized database keeps accounts, invites and session identity', async (t) => {
  const original = await fixture(t)
  const { cookie, data } = await original.request('setup', 200, admin)
  const invite = await original.request('invites', 200, { email: 'new@example.org', role: 'viewer' }, cookie)
  const reopened = await fixture(t, { setupToken: undefined }, original.db)
  const me = await reopened.request('me', 200, undefined, cookie)
  assert.deepEqual(me.data, data)
  await reopened.request('setup', 409, admin)
  await reopened.request('invite-info', 200, { token: invite.data.token })
  await reopened.request('logout', 200, {}, cookie)
  await original.request('/read', 401, undefined, cookie)
})

test('login attempts share one account limit across email capitalization', async (t) => {
  const { request } = await fixture(t)
  for (let i = 0; i < 8; i += 4) {
    await Promise.all(
      Array.from({ length: 4 }, () => request('login', 401, { email: admin.email, password })),
    )
  }
  const throttled = await request('login', 429, { email: admin.email.toLowerCase(), password })
  assert.ok(Number(throttled.headers.get('retry-after')) > 0)
  await request('login', 401, { email: 'someone-else@example.org', password })
})

test('demo uses sample accounts only, respects signed-out state and prevents role escalation', async (t) => {
  const { request, auth, db } = await fixture(t, { demo: true })
  const { data, cookie } = await request('me', 200)
  assert.equal(data.user.id, 'u1')
  assert.equal(data.workspace.id, auth.demoWorkspaceId)
  assert.deepEqual(
    data.demoUsers.map((u) => u.id),
    ['u1', 'u2', 'u3', 'u4'],
  )
  await request('password', 400, { currentPassword: '', newPassword: password }, cookie)
  await request('demo', 403, { id: 'arbitrary' })
  const editor = await request('demo', 200, { id: 'u2' }, cookie)
  await request('/manage', 401, undefined, cookie)
  await request('/manage', 403, undefined, editor.cookie)
  await request('/write', 200, undefined, editor.cookie)
  const viewer = await request('demo', 200, { id: 'u4' }, editor.cookie)
  await request('/read', 200, undefined, viewer.cookie)
  await request('/write', 403, undefined, viewer.cookie)
  await request('invites', 403, { email: 'n@example.org', role: 'admin' }, viewer.cookie)
  await request('members/u4', 403, { role: 'admin' }, viewer.cookie, 'PATCH')
  const out = await request('logout', 200, {}, viewer.cookie)
  assert.equal(out.data.user, null)
  assert.equal((await request('me', 200, undefined, out.cookie)).data.user, null)
  assert.equal((await request('me', 200, undefined, viewer.cookie)).data.user, null)
  await request('/read', 401, undefined, viewer.cookie)
  assert.throws(() => createAuth(express(), db, { demo: false }), /different databases/)
})

test('invites expire, revoke, reissue and redeem exactly once even under concurrent requests', async (t) => {
  const { request, db } = await fixture(t)
  const { cookie } = await request('setup', 200, admin)
  const invite = { email: 'Jo@Example.org ', role: 'editor' }
  await request('invites', 409, { ...invite, email: admin.email }, cookie)
  await request('invites', 400, { ...invite, role: 'owner' }, cookie)
  const issue = async () => (await request('invites', 200, invite, cookie)).data
  const first = await issue()
  assert.equal(first.path, '#/invite/' + first.token)
  assert.equal(first.invite.email, 'jo@example.org')
  const preview = await request('invite-info', 200, { token: first.token })
  assert.equal(preview.data.workspaceName, 'Northwind')
  const members = (await request('members', 200, undefined, cookie)).data
  assert.deepEqual(members.invites, [first.invite])
  assert.equal(JSON.stringify(members).includes(first.token), false)
  assert.equal(JSON.stringify(members).includes('password'), false)
  const second = await issue()
  await request('invite-info', 410, { token: first.token })
  await request('invites/' + second.invite.id + '/revoke', 200, {}, cookie)
  await request('accept', 410, { token: second.token, name: 'Jo', password })
  const third = await issue()
  db.prepare('UPDATE auth_invites SET expires_at=0 WHERE id=?').run(third.invite.id)
  await request('accept', 410, { token: third.token, name: 'Jo', password })
  const { token } = await issue()
  const body = { token, name: 'Jo', password, email: 'substitute@example.org', role: 'admin' }
  await request('accept', 400, { ...body, password: 'short' })
  const results = await Promise.all([request('accept', null, body), request('accept', null, body)])
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 410])
  const editor = results.find((r) => r.status === 200)
  assert.equal(editor.data.user.email, 'jo@example.org')
  assert.equal(editor.data.user.role, 'editor')
  await request('/write', 200, undefined, editor.cookie)
  await request('/manage', 403, undefined, editor.cookie)
  await request('accept', 410, body)
  assert.equal((await request('members', 200, undefined, cookie)).data.members.length, 2)
  await request('invites', 409, invite, cookie)
  await request('invites', 200, { ...invite, email: 'another@example.org' }, cookie)
  assert.deepEqual((await request('members', 200, undefined, editor.cookie)).data.invites, [])
  const path = 'members/' + editor.data.user.id
  await request(path, 200, { active: false }, cookie, 'PATCH')
  await request('/read', 401, undefined, editor.cookie)
  const login = { email: 'jo@example.org', password }
  await request('login', 401, login)
  await request(path, 200, { active: true }, cookie, 'PATCH')
  await request('login', 200, login)
})

test('admin role changes and suspension invalidate sessions and outstanding grants', async (t) => {
  const { request } = await fixture(t, { demo: true })
  const { cookie } = await request('me', 200)
  const update = (id, data, status = 200) => request('members/' + id, status, data, cookie, 'PATCH')
  await update('u1', { active: false }, 400)
  await update('u1', { role: 'editor' }, 400)
  await update('u2', { role: 'owner' }, 400)
  await update('u2', { active: 'true' }, 400)
  await update('unknown', { role: 'admin' }, 404)
  assert.equal((await update('u2', { role: 'admin' })).data.member.role, 'admin')
  const other = await request('demo', 200, { id: 'u2' })
  const link = await request('invites', 200, { email: 'q@example.org', role: 'admin' }, other.cookie)
  await update('u2', { role: 'viewer' })
  await request('invite-info', 410, { token: link.data.token })
  await request('/read', 401, undefined, other.cookie)
  const viewer = await request('demo', 200, { id: 'u2' })
  await request('/write', 403, undefined, viewer.cookie)
  await update('u2', { active: false })
  await request('/read', 401, undefined, viewer.cookie)
  await request('demo', 403, { id: 'u2' })
  await update('u2', { active: true })
  await request('/read', 401, undefined, viewer.cookie)
  await request('demo', 200, { id: 'u2' })
})

test('password rotation terminates other sessions and expired or signed-out cookies stay invalid', async (t) => {
  const { request, db } = await fixture(t)
  const { cookie } = await request('setup', 200, admin)
  const login = { email: 'ADMIN@example.org', password }
  const missing = await request('login', 401, { ...login, email: 'other@example.org' })
  const incorrect = await request('login', 401, { ...login, password: 'incorrect' })
  assert.equal(missing.data.error, incorrect.data.error)
  const second = await request('login', 200, login)
  const body = { currentPassword: password, newPassword: 'Replacement pass with €' }
  await request('password', 400, { ...body, currentPassword: 'wrong' }, cookie)
  const changed = await request('password', 200, body, cookie)
  await request('/read', 401, undefined, cookie)
  await request('/read', 401, undefined, second.cookie)
  await request('/read', 200, undefined, changed.cookie)
  await request('login', 401, login)
  await request('logout', 200, {}, changed.cookie)
  await request('/read', 401, undefined, changed.cookie)
  const fresh = { ...login, password: body.newPassword }
  const idle = await request('login', 200, fresh)
  db.exec('UPDATE auth_sessions SET touched_at=0')
  await request('/read', 401, undefined, idle.cookie)
  const expired = await request('login', 200, fresh)
  db.exec('UPDATE auth_sessions SET expires_at=0')
  await request('/read', 401, undefined, expired.cookie)
})
