import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { createHash, createHmac, randomBytes } from 'node:crypto'
import worker from './worker.js'

const origin = 'https://heardoften.com'
const secret = () => randomBytes(32).toString('hex')
const hash = (token) => createHash('sha256').update(token).digest('hex')
const sample = () => ({
  id: crypto.randomUUID(),
  message: 'The search results need a date filter.',
  type: 'idea',
  source: 'demo',
  email: 'reader@example.org',
  website: '',
})

function setup(t) {
  const sql = new DatabaseSync(':memory:')
  t.after(() => sql.close())
  sql.exec(readFileSync(new URL('migrations/0001_feedback.sql', import.meta.url), 'utf8'))
  const db = {
    prepare(query) {
      const s = sql.prepare(query)
      return {
        first: () => s.get(),
        bind(...values) {
          return {
            first: () => s.get(...values),
            all: () => ({ results: s.all(...values) }),
            run: () => s.run(...values),
          }
        },
      }
    },
    batch(statements) {
      return statements.map((s) => s.all())
    },
  }
  const owner = secret(),
    bridge = secret()
  const env = {
    FEEDBACK_DB: db,
    FORM_SALT: secret(),
    GITHUB_WEBHOOK_SECRET: secret(),
    OWNER_HASH: hash(owner),
    WA_BRIDGE_HASH: hash(bridge),
    FEEDBACK_EMAIL: 'feedback@example.org',
    WHATSAPP_NUMBER: '12025550144',
  }
  const req = async (path, { method = 'GET', body, auth, headers = {} } = {}) => {
    const r = await worker.fetch(
      new Request(origin + path, {
        method,
        body: typeof body === 'string' ? body : JSON.stringify(body),
        headers: {
          Origin: origin,
          'Content-Type': 'application/json',
          ...(auth ? { Authorization: 'Bearer ' + auth } : {}),
          ...headers,
        },
      }),
      env,
    )
    return {
      code: r.status,
      body: r.headers.get('Content-Type')?.includes('json') ? await r.json() : await r.text(),
      headers: r.headers,
    }
  }
  return {
    sql,
    env,
    owner,
    bridge,
    req,
    form: (body, headers) => req('/api/feedback', { body, method: 'POST', headers }),
    list: (q = '') => req('/api/inbox' + q, { auth: owner }),
  }
}
test('form is private and idempotent across retries, no public lookups', async (t) => {
  const { form, req, list, owner, bridge } = setup(t)
  const body = sample()
  const first = await form(body)
  assert.equal(first.code, 201)
  assert.match(first.body.reference, /^HO-[0-9A-F]{12}$/)
  assert.deepEqual(Object.keys(first.body).sort(), ['ok', 'reference'])
  assert.deepEqual((await form(body)).body, first.body)
  assert.equal((await req('/api/inbox')).code, 401)
  assert.equal((await req('/api/inbox/channels', { auth: bridge })).code, 401)
  assert.equal((await req('/api/feedback')).code, 404)
  const inbox = await list()
  assert.match(inbox.headers.get('cache-control'), /no-store/)
  const [row] = inbox.body.items
  assert.equal(inbox.body.items.length, 1)
  assert.equal(row.channel, 'website')
  assert.equal(row.source, 'demo')
  assert.equal(row.contact, body.email)
  assert.equal(row.message, body.message)
  assert.equal(row.reference, first.body.reference)
  assert.equal(row.external_id, undefined)
  const path = '/api/inbox/' + row.id
  const patch = { method: 'PATCH', body: { status: 'planned' } }
  assert.equal((await req(path, patch)).code, 401)
  assert.equal((await req(path, { ...patch, auth: owner })).code, 200)
  assert.equal((await req(path, { ...patch, auth: owner, body: { status: 'anything' } })).code, 400)
  assert.equal((await list()).body.items[0].status, 'planned')
})
test('rejects cross-site, malformed, too large, bot and bad contact submissions', async (t) => {
  const { form, req, list, env } = setup(t)
  assert.equal((await form(sample(), { Origin: 'https://other.invalid' })).code, 403)
  assert.equal((await form(sample(), { 'Sec-Fetch-Site': 'cross-site' })).code, 403)
  assert.equal((await form(sample(), { 'Content-Type': 'text/plain' })).code, 415)
  for (const body of [
    { message: '1234' },
    { message: '   ' },
    { message: 'x'.repeat(4001) },
    { source: 'github' },
    { id: 42 },
    { website: 'spam' },
    { email: 'bad' },
    { type: 'unknown' },
    { email: 'a@example.org\r\nb@example.org' },
  ])
    assert.equal((await form({ ...sample(), ...body })).code, 400)
  assert.equal((await form('{')).code, 400)
  assert.equal((await form(' '.repeat(26001))).code, 413)
  assert.equal((await list()).body.items.length, 0)
  env.OWNER_HASH = ''
  assert.equal((await req('/api/inbox', { auth: secret() })).code, 401)
  env.FEEDBACK_DB = null
  const failed = await form(sample())
  assert.equal(failed.code, 503)
  assert.doesNotMatch(JSON.stringify(failed.body), /reader|example.org|SQL|filter/)
})
test('pagination stable when new items arrive, rate limit protects form only and never retains raw IP', async (t) => {
  const { form, list, sql } = setup(t)
  const ip = '198.51.100.15'
  for (let n = 0; n < 10; n++) assert.equal((await form(sample(), { 'CF-Connecting-IP': ip })).code, 201)
  assert.equal((await form(sample(), { 'CF-Connecting-IP': ip })).code, 429)
  const page = await list('?limit=4')
  const ids = page.body.items.map((x) => x.id)
  assert.equal(ids.length, 4)
  assert.equal((await form(sample())).code, 201)
  const rest = await list('?cursor=' + page.body.nextCursor)
  assert.equal(rest.body.items.length, 6)
  assert.equal(rest.body.nextCursor, null)
  assert.equal(new Set([...ids, ...rest.body.items.map((x) => x.id)]).size, 10)
  assert.equal((await list('?limit=0')).code, 400)
  assert.equal((await list('?cursor=no')).code, 400)
  assert.ok(!JSON.stringify(sql.prepare('SELECT * FROM feedback_limits').all()).includes(ip))
})
test('bridge only writes WhatsApp, owner-only heartbeat expires, no identity exposed publicly', async (t) => {
  const { req, owner, bridge, env, sql, list } = setup(t)
  const path = '/api/hooks/whatsapp-linked',
    body = { id: secret(), message: 'Please add an export option', contact: '+12025550141', author: 'R' }
  const args = { method: 'POST', body }
  assert.equal((await req(path, { ...args, auth: owner })).code, 401)
  for (let n = 0; n < 2; n++) assert.equal((await req(path, { ...args, auth: bridge })).code, 200)
  assert.equal((await list()).body.items.length, 1)
  assert.equal((await list()).body.items[0].channel, 'whatsapp')
  const status = async () => (await req('/api/inbox/channels', { auth: owner })).body
  assert.equal((await status()).whatsapp, false)
  await req(path + '/status', { method: 'POST', auth: bridge, body: { connected: true } })
  assert.equal((await status()).whatsappLinked, true)
  sql.exec('UPDATE bridge_health SET last_seen=0')
  assert.equal((await status()).whatsappLinked, false)
  const publicData = await req('/api/channels')
  assert.deepEqual(publicData.body, {
    email: null,
    whatsapp: 'https://wa.me/12025550144?text=Heard%20Often%3A%20',
  })
  env.EMAIL_ACTIVE = '1'
  assert.equal((await req('/api/channels')).body.email, env.FEEDBACK_EMAIL)
})
test('signed GitHub events, email and website reports all arrive in one private inbox', async (t) => {
  const { req, form, list, env } = setup(t)
  const body = {
    repository: { full_name: 'abhigop/heardoften' },
    issue: { number: 5, user: { login: 'test-user' }, title: '[Bug] Bad scroll' },
    action: 'opened',
  }
  const sig =
    'sha256=' + createHmac('sha256', env.GITHUB_WEBHOOK_SECRET).update(JSON.stringify(body)).digest('hex')
  const args = { method: 'POST', body, headers: { 'x-github-event': 'issues', 'x-hub-signature-256': sig } }
  for (let n = 0; n < 2; n++) assert.equal((await req('/api/hooks/github', args)).code, 200)
  const mail = {
    from: 'reader@example.net',
    to: env.FEEDBACK_EMAIL,
    headers: new Headers({ 'message-id': '<demo@example.net>' }),
    raw: new Response(
      'From: Reader <reader@example.net>\r\nTo: feedback@example.org\r\nMessage-ID: <demo@example.net>\r\nSubject: Search\r\n\r\nCan I filter by date?',
    ).body,
    setReject: () => assert.fail('Should accept this mail'),
  }
  await worker.email(mail, env)
  await form(sample())
  assert.deepEqual(
    (await list()).body.items.map((x) => x.channel),
    ['website', 'email', 'github'],
  )
})
