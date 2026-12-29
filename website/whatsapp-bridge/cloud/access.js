import { createHash, timingSafeEqual } from 'node:crypto'

function reply(data, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    },
  })
}

export async function serve(request, env, page) {
  const url = new URL(request.url)
  const unavailable = () => reply({ error: 'The listener is unavailable.' }, 503)
  if (url.pathname === '/' && request.method === 'GET' && !url.search) return page()
  const action = url.pathname.slice(1)
  const get = action === 'state'
  if (
    url.search ||
    !(get || action === 'start' || action === 'stop') ||
    request.method !== (get ? 'GET' : 'POST')
  )
    return reply({ error: 'Not found.' }, 404)
  const origin = request.headers.get('Origin')
  if (
    (origin && origin !== url.origin) ||
    (!get && origin !== url.origin) ||
    ![null, 'same-origin', 'none'].includes(request.headers.get('Sec-Fetch-Site'))
  )
    return reply({ error: 'Open the operator page directly.' }, 403)

  if (!/^[a-f0-9]{64}$/.test(env.ADMIN_HASH || '')) return unavailable()
  const token = request.headers.get('Authorization')?.match(/^Bearer ([a-zA-Z0-9_-]{32,160})$/)?.[1]
  if (
    !token ||
    !timingSafeEqual(createHash('sha256').update(token).digest(), Buffer.from(env.ADMIN_HASH, 'hex'))
  )
    return reply({ error: 'Check the operator key.' }, 401)
  if (
    !/^[1-9]\d{6,14}$/.test(env.WHATSAPP_NUMBER || '') ||
    !/^[a-zA-Z0-9_-]{32,160}$/.test(env.BRIDGE_TOKEN || '') ||
    !env.INBOX ||
    !env.LISTENER
  )
    return unavailable()
  try {
    const obj = env.LISTENER.getByName('wa-' + createHash('sha256').update(env.WHATSAPP_NUMBER).digest('hex'))
    if (get) return reply(await obj.state())
    const ok = await (action === 'start' ? obj.start() : obj.stop())
    return ok ? reply({ ok: true }) : reply({ error: 'Check the listener status before retrying.' }, 409)
  } catch {
    return unavailable()
  }
}
