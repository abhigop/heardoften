import { github, whatsapp, email } from './inbound/index.js'
import { clean } from './inbound/common.js'

const types = new Set(['bug', 'idea', 'praise', 'other'])
const states = new Set(['new', 'reviewing', 'planned', 'closed', 'spam'])
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
const textEncoder = new TextEncoder()
class HttpError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}
function assert(ok, code = 400, message = 'Invalid request.') {
  if (!ok) throw new HttpError(code, message)
}
function json(data, status = 200, headers = {}) {
  return Response.json(data, {
    status,
    headers: {
      'Cache-Control': 'no-store, private',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
      'Referrer-Policy': 'no-referrer',
      ...headers,
    },
  })
}
async function digest(value) {
  const data = await crypto.subtle.digest('SHA-256', textEncoder.encode(value))
  return Array.from(new Uint8Array(data), (b) => b.toString(16).padStart(2, '0')).join('')
}
async function authenticate(request, expectedHash) {
  const auth = request.headers.get('Authorization') || ''
  assert(
    /^[a-f0-9]{64}$/.test(expectedHash || '') && /^Bearer [a-zA-Z0-9_-]{32,160}$/.test(auth),
    401,
    'Sign in to continue.',
  )
  const hash = await digest(auth.slice(7))
  let diff = 0
  for (let i = 0; i < hash.length; i++) diff |= hash.charCodeAt(i) ^ expectedHash.charCodeAt(i)
  assert(diff === 0, 401, 'Sign in to continue.')
}
async function readJson(request, max = 26000) {
  assert(
    /^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || ''),
    415,
    'Please send JSON.',
  )
  assert(Number(request.headers.get('content-length') || 0) <= max, 413, 'Message too large.')
  const reader = request.body?.getReader()
  assert(reader)
  try {
    const buffer = new Uint8Array(max)
    let size = 0
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      if (size + value.length > max) {
        await reader.cancel().catch(() => {})
        throw new HttpError(413, 'Message too large.')
      }
      buffer.set(value, size)
      size += value.length
    }
    const obj = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, size)))
    assert(obj && typeof obj === 'object' && !Array.isArray(obj))
    return obj
  } catch (error) {
    if (error instanceof HttpError) throw error
    throw new HttpError(400, 'Invalid request.')
  } finally {
    reader.releaseLock()
  }
}
const db = (env) => {
  assert(env.FEEDBACK_DB, 503, 'Feedback is temporarily unavailable. Please try again later.')
  return env.FEEDBACK_DB
}
const readColumns =
  'seq, id, reference, channel, type, message, contact, author, url, source, status, created_at AS createdAt, updated_at AS updatedAt'
async function store(env, item) {
  const { channel, type, externalId, source } = item
  const message = clean(item.message)
  assert(['website', 'github', 'email', 'whatsapp'].includes(channel) && types.has(type))
  assert(message && typeof externalId === 'string' && externalId.length > 0 && externalId.length <= 350)
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  const ref = 'HO-' + id.replaceAll('-', '').slice(0, 12).toUpperCase()
  const result = await db(env)
    .prepare(
      `INSERT INTO feedback
    (id, reference, channel, external_id, type, message, contact, author, url, source, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(channel,external_id) DO NOTHING RETURNING reference`,
    )
    .bind(
      id,
      ref,
      channel,
      externalId,
      type,
      message,
      clean(item.contact, 254),
      clean(item.author, 150),
      clean(item.url, 700),
      source || channel,
      now,
      now,
    )
    .first()
  if (result) return result.reference
  const prior = await db(env)
    .prepare('SELECT reference FROM feedback WHERE channel=? AND external_id=?')
    .bind(channel, externalId)
    .first()
  assert(prior, 503, 'Try again later.')
  return prior.reference
}
async function throttle(env, request) {
  assert(env.FORM_SALT?.length >= 32, 503, 'Feedback is temporarily unavailable.')
  const window = 600
  const slot = Math.floor(Date.now() / (window * 1000))
  const bucket = await digest(
    [env.FORM_SALT, slot, request.headers.get('CF-Connecting-IP') || 'local'].join('|'),
  )
  const results = await db(env).batch([
    db(env).prepare('DELETE FROM feedback_limits WHERE expires <= ?').bind(slot),
    db(env)
      .prepare(
        `INSERT INTO feedback_limits (bucket, expires, requests) VALUES (?, ?, 1)
      ON CONFLICT(bucket) DO UPDATE SET requests=requests+1 WHERE requests<=10 RETURNING requests`,
      )
      .bind(bucket, slot + 1),
  ])
  assert(
    (results[1].results[0]?.requests ?? 11) <= 10,
    429,
    'Too many attempts. Please try again in ten minutes.',
  )
}
async function website(request, env) {
  const obj = await readJson(request)
  assert(typeof obj.id === 'string' && uuid.test(obj.id) && typeof obj.message === 'string')
  assert(obj.website === undefined || obj.website === '', 400, 'Could not submit. Please check the form.')
  const email = obj.email ?? ''
  assert(
    typeof email === 'string' &&
      email.length <= 254 &&
      (!email.trim() || /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email.trim())),
    400,
    'Please check your email address.',
  )
  assert(
    obj.message.trim().length <= 4000 && clean(obj.message).length >= 5,
    400,
    'Use 5 to 4,000 characters.',
  )
  assert(
    types.has(obj.type) && ['demo', 'site'].includes(obj.source),
    400,
    'Please check the feedback category.',
  )
  await throttle(env, request)
  const externalId = await digest(
    JSON.stringify([obj.id, obj.message.trim(), email.trim(), obj.type, obj.source]),
  )
  const reference = await store(env, {
    channel: 'website',
    type: obj.type,
    source: obj.source,
    message: obj.message,
    contact: email.trim(),
    externalId,
  })
  return json({ ok: true, reference }, 201)
}
function publicChannels(env) {
  const phone = env.WHATSAPP_NUMBER || ''
  return {
    email: env.EMAIL_ACTIVE === '1' && env.FEEDBACK_EMAIL ? env.FEEDBACK_EMAIL : null,
    whatsapp: /^[1-9]\d{7,14}$/.test(phone)
      ? 'https://wa.me/' + phone + '?text=' + encodeURIComponent('Heard Often: ')
      : null,
  }
}
async function inbox(request, env, url) {
  await authenticate(request, env.OWNER_HASH)
  if (url.pathname === '/api/inbox/channels' && request.method === 'GET') {
    const row = await db(env)
      .prepare("SELECT last_seen, connected FROM bridge_health WHERE channel='whatsapp'")
      .first()
    const connected = !!row?.connected && Date.now() - row.last_seen < 330000
    const channels = publicChannels(env)
    return json({
      website: !!env.FORM_SALT,
      github: !!env.GITHUB_WEBHOOK_SECRET && env.GITHUB_ACTIVE === '1',
      email: !!channels.email,
      whatsapp:
        connected || !!(env.WHATSAPP_APP_SECRET && env.WHATSAPP_PHONE_NUMBER_ID && env.WHATSAPP_VERIFY_TOKEN),
      whatsappLinked: connected,
      whatsappChat: !!channels.whatsapp,
    })
  }
  if (url.pathname === '/api/inbox' && request.method === 'GET') {
    const cursor = url.searchParams.get('cursor') || ''
    const limit = Number(url.searchParams.get('limit') || 100)
    assert(Number.isInteger(limit) && limit > 0 && limit <= 100)
    assert(!cursor || (/^[1-9]\d{0,15}$/.test(cursor) && Number.isSafeInteger(Number(cursor))))
    const { results } = await db(env)
      .prepare(`SELECT ${readColumns} FROM feedback WHERE seq < ? ORDER BY seq DESC LIMIT ?`)
      .bind(cursor ? Number(cursor) : Number.MAX_SAFE_INTEGER, limit + 1)
      .all()
    const items = results.slice(0, limit).map(({ seq, ...item }) => item)
    return json({ items, nextCursor: results.length > limit ? String(results[limit - 1].seq) : null })
  }
  const id = url.pathname.split('/').at(-1)
  if (request.method === 'PATCH' && url.pathname === '/api/inbox/' + id && uuid.test(id)) {
    const { status } = await readJson(request, 512)
    assert(states.has(status))
    const changed = await db(env)
      .prepare('UPDATE feedback SET status=?, updated_at=? WHERE id=? RETURNING id')
      .bind(status, new Date().toISOString(), id)
      .first()
    assert(changed, 404, 'Feedback not found.')
    return json({ ok: true })
  }
  return json({ error: 'Not found.' }, 404)
}
async function linked(request, env, statusOnly) {
  await authenticate(request, env.WA_BRIDGE_HASH)
  const item = await readJson(request)
  if (statusOnly) {
    assert(typeof item.connected === 'boolean')
    await db(env)
      .prepare(
        `INSERT INTO bridge_health (channel,connected,last_seen) VALUES ('whatsapp',?,?)
      ON CONFLICT(channel) DO UPDATE SET connected=excluded.connected, last_seen=excluded.last_seen`,
      )
      .bind(item.connected ? 1 : 0, Date.now())
      .run()
  } else {
    assert(typeof item.id === 'string' && /^[a-f0-9]{64}$/.test(item.id))
    assert(typeof item.message === 'string' && clean(item.message).length >= 5 && item.message.length <= 4000)
    assert(!item.contact || /^\+[1-9]\d{6,14}$/.test(item.contact))
    await store(env, {
      channel: 'whatsapp',
      source: 'linked',
      type: 'other',
      message: item.message,
      contact: item.contact,
      author: item.author,
      externalId: 'linked:' + item.id,
    })
  }
  return json({ ok: true })
}
async function handle(request, env) {
  const url = new URL(request.url)
  const path = url.pathname
  const method = request.method
  if (!path.startsWith('/api/')) return env.ASSETS.fetch(request)
  const origin = request.headers.get('Origin')
  assert(!origin || origin === url.origin, 403, 'Please use this site to submit feedback.')
  if (path === '/api/channels' && method === 'GET') return json(publicChannels(env))
  if (path === '/api/feedback' && method === 'POST') {
    assert(
      origin === url.origin && ['same-origin', null].includes(request.headers.get('Sec-Fetch-Site')),
      403,
      'Use the feedback form on this website.',
    )
    return website(request, env)
  }
  if (path === '/api/inbox' || path.startsWith('/api/inbox/')) return inbox(request, env, url)
  const save = (item) => store(env, item)
  if (path === '/api/hooks/github' && method === 'POST') return github(request, env, save)
  if (path === '/api/hooks/whatsapp' && ['GET', 'POST'].includes(method)) return whatsapp(request, env, save)
  if (path === '/api/hooks/whatsapp-linked' && method === 'POST') return linked(request, env, false)
  if (path === '/api/hooks/whatsapp-linked/status' && method === 'POST') return linked(request, env, true)
  return json({ error: 'Not found.' }, 404)
}
export default {
  async fetch(request, env) {
    try {
      return await handle(request, env)
    } catch (e) {
      if (e instanceof HttpError)
        return json({ error: e.message }, e.code, e.code === 429 ? { 'Retry-After': '600' } : {})
      return json({ error: 'Could not save or retrieve your feedback. Please try again.' }, 503)
    }
  },
  async email(message, env) {
    await email(message, env, (item) => store(env, item))
  },
}
