const encoder = new TextEncoder()
const utf8 = new TextDecoder('utf-8', { fatal: true })

export const limit = 1024 * 1024

// The display layer must still treat every string as untrusted plain text.
export function clean(value, max = 4000) {
  if (typeof value !== 'string') return ''
  const normalized = value
    .replace(/\r\n?/g, '\n')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
    .trim()
  return normalized.length <= max
    ? normalized
    : normalized
        .slice(0, max - 1)
        .replace(/[\ud800-\udbff]$/, '')
        .trimEnd() + '…'
}

export class SizeError extends Error {}

// Don't trust Content-Length or assume that an inbound stream fits in memory.
export async function readBytes(stream) {
  const reader = stream.getReader()
  const data = new Uint8Array(limit)
  let size = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return data.subarray(0, size)
      if (size + value.byteLength > limit) {
        await reader.cancel().catch(() => {})
        throw new SizeError()
      }
      data.set(value, size)
      size += value.byteLength
    }
  } finally {
    reader.releaseLock()
  }
}

export function reply(status, message) {
  return new Response(message, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

const key = (secret, ...usage) =>
  crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, usage)

// WebCrypto verifies the fixed-length MAC without a JS secret string comparison.
// A different domain of use from the webhooks, with its own configured token.
export async function validChallengeToken(expected, supplied) {
  if (!supplied || supplied.length > 1024) return false
  const verifier = await key(expected, 'sign', 'verify')
  const mac = await crypto.subtle.sign('HMAC', verifier, encoder.encode(expected))
  return crypto.subtle.verify('HMAC', verifier, mac, encoder.encode(supplied))
}

// Both providers sign the original bytes. No body parser runs before verification.
export async function signedJson(request, secret, receive) {
  if (request.method !== 'POST') return reply(405, 'POST required')
  if (typeof secret !== 'string' || !secret.trim()) return reply(503, 'Channel disabled')
  const hex = /^sha256=([0-9a-f]{64})$/i.exec(request.headers.get('x-hub-signature-256') || '')?.[1]
  if (!hex || !request.body) return reply(401, 'Invalid signature')
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || '')) {
    return reply(415, 'JSON required')
  }
  if (Number(request.headers.get('content-length')) > limit) return reply(413, 'Payload too large')

  let payload
  try {
    const bytes = await readBytes(request.body)
    const mac = Uint8Array.from(hex.match(/../g), (pair) => parseInt(pair, 16))
    if (!(await crypto.subtle.verify('HMAC', await key(secret, 'verify'), mac, bytes))) {
      return reply(401, 'Invalid signature')
    }
    payload = JSON.parse(utf8.decode(bytes))
    if (!payload || typeof payload !== 'object' || Array.isArray(payload))
      return reply(400, 'Invalid payload')
  } catch (error) {
    return error instanceof SizeError ? reply(413, 'Payload too large') : reply(400, 'Invalid payload')
  }

  try {
    return await receive(payload)
  } catch {
    // The caller provides idempotent writes so a batch may be delivered again.
    return reply(503, 'Unable to store feedback')
  }
}
