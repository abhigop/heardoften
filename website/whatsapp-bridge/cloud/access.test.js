import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { serve } from './access.js'
import { adminPage } from './admin.js'

function setup() {
  const secret = () => randomBytes(32).toString('hex')
  const owner = secret()
  const calls = []
  const origin = 'https://wa.example.org'
  const env = {
    WHATSAPP_NUMBER: '12025550141',
    BRIDGE_TOKEN: secret(),
    ADMIN_HASH: createHash('sha256').update(owner).digest('hex'),
    INBOX: {},
    LISTENER: {
      getByName(id) {
        calls.push(id)
        return {
          state: () => ({ state: 'pairing', qr: 'private code' }),
          start: () => true,
          stop: () => true,
        }
      },
    },
  }
  const run = (path, { token = owner, method = 'GET', headers = {} } = {}) =>
    serve(
      new Request(origin + path, {
        method,
        headers: { Authorization: 'Bearer ' + token, ...headers },
      }),
      env,
      adminPage,
    )
  return { run, origin, env, calls, owner }
}

test('operator shell contains no credentials, can only call its origin and is never cached', async () => {
  const { run, env, calls, owner } = setup()
  const r = await run('/')
  const body = await r.text()
  for (const value of [env.BRIDGE_TOKEN, env.WHATSAPP_NUMBER, owner, 'private code'])
    assert.ok(!body.includes(value))
  assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/)
  assert.match(r.headers.get('cache-control'), /no-store/)
  assert.equal((await run('/?token=test')).status, 404)
  assert.equal(calls.length, 0)
})

test('bad credentials, query strings, wrong origins and state-changing GETs cannot wake the object', async () => {
  const { run, env, calls, origin } = setup()
  for (const token of ['', env.BRIDGE_TOKEN, env.ADMIN_HASH, 'x'.repeat(500)]) {
    assert.equal((await run('/state', { token })).status, 401)
  }
  assert.equal((await run('/start')).status, 404)
  assert.equal((await run('/state?phone=example')).status, 404)
  assert.equal((await run('/state', { headers: { Origin: 'https://attacker.example' } })).status, 403)
  for (const headers of [
    {},
    { Origin: 'https://attacker.example' },
    { Origin: origin, 'Sec-Fetch-Site': 'cross-site' },
  ])
    assert.equal((await run('/stop', { method: 'POST', headers })).status, 403)
  assert.equal(calls.length, 0)
})
test('one linked account per binding, protected controls and fail-closed unconfigured handler', async () => {
  const { run, origin, env, calls } = setup()
  const opts = { method: 'POST', headers: { Origin: origin } }
  assert.equal((await run('/start', opts)).status, 200)
  const state = await run('/state')
  assert.equal((await state.json()).qr, 'private code')
  assert.match(state.headers.get('cache-control'), /no-store/)
  assert.equal((await run('/stop', opts)).status, 200)
  assert.equal(calls.length, 3)
  assert.equal(new Set(calls).size, 1)
  assert.ok(!calls[0].includes(env.WHATSAPP_NUMBER))
  env.ADMIN_HASH = ''
  assert.equal((await run('/state')).status, 503)
  assert.equal(calls.length, 3)
})
