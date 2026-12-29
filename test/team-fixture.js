import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { createApp } from '../server/app.js'
export async function fixture(t, options = {}) {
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
