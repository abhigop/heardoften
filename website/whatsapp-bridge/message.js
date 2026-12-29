import { createHash } from 'node:crypto'

const userJid = /^([1-9]\d{4,19})(?::\d{1,5})?@(s\.whatsapp\.net|lid|hosted|hosted\.lid)$/
const phone = /^([1-9]\d{6,14})(?::\d{1,5})?@(?:s\.whatsapp\.net|hosted)$/

export function paired(user, expected) {
  return Boolean(expected && user?.id && phone.exec(user.id)?.[1] === expected)
}

// Never derive a reply destination from feedback text, a user-supplied contact
// field or a quoted message. Only the authenticated direct chat is eligible.
export function directChat(jid, user, expected) {
  if (!paired(user, expected) || typeof jid !== 'string') return
  const match = userJid.exec(jid)
  if (!match || match[1] === expected || match[1] === userJid.exec(user.lid)?.[1]) return
  if (!match[2].endsWith('lid') && !phone.test(jid)) return
  return match[1] + '@' + match[2]
}

export function feedback(item, user, expected, openedSec, nowSec) {
  if (
    !paired(user, expected) ||
    !openedSec ||
    !item?.message ||
    item.messageStubType != null ||
    item.broadcast ||
    item.participant ||
    item.statusAlreadyViewedOnce
  )
    return
  const { id, fromMe, remoteJid, remoteJidAlt, participant, participantAlt } = item.key || {}
  const sent = Number(item.messageTimestamp)
  if (
    !Number.isSafeInteger(sent) ||
    sent < openedSec ||
    sent > nowSec + 60 ||
    typeof id !== 'string' ||
    !/^[A-Za-z0-9._-]{1,160}$/.test(id) ||
    fromMe !== false ||
    participant ||
    participantAlt ||
    !userJid.test(remoteJid)
  )
    return

  const addresses = [remoteJid]
  if (remoteJidAlt != null) addresses.push(remoteJidAlt)
  const ownLid = userJid.exec(user.lid)?.[1]
  let number
  for (const address of addresses) {
    const match = userJid.exec(address)
    if (!match || match[1] === expected || match[1] === ownLid) return
    if (!match[2].endsWith('lid')) {
      const digits = phone.exec(address)?.[1]
      if (!digits || (number && number !== digits)) return
      number = digits
    }
  }

  // Deliberately do not unwrap media, ephemeral/view-once content or protocol edits.
  const body = item.message
  const fields = Object.keys(body).filter((k) => body[k] != null && k !== 'messageContextInfo')
  if (fields.length !== 1 || !['conversation', 'extendedTextMessage'].includes(fields[0])) return
  const context = body.extendedTextMessage?.contextInfo
  if (context?.isForwarded || context?.forwardingScore > 0 || context?.expiration > 0) return
  const raw = body.conversation ?? body.extendedTextMessage?.text
  if (typeof raw !== 'string' || !/^Heard Often:/i.test(raw.trimStart())) return
  const message = raw.trimStart().slice('Heard Often:'.length).trim()
  if (
    message.length < 5 ||
    message.length > 4000 ||
    message.replace(/[\p{C}\p{Z}]/gu, '').length < 5 ||
    !/[\p{L}\p{N}]/u.test(message)
  )
    return
  const author =
    typeof item.pushName === 'string'
      ? item.pushName
          .replace(/[\p{Cc}\p{Cf}]/gu, '')
          .trim()
          .slice(0, 120)
      : ''
  return {
    id: createHash('sha256')
      .update(JSON.stringify(['wa-v1', expected, remoteJid, id]))
      .digest('hex'),
    message,
    contact: number ? '+' + number : '',
    author,
  }
}

const endpoint = 'https://heardoften.com/api/hooks/whatsapp-linked'

export async function post(token, body, status = false, request = fetch) {
  if (!/^[A-Za-z0-9_-]{32,160}$/.test(token || '')) return { code: 401 }
  try {
    const response = await request(endpoint + (status ? '/status' : ''), {
      method: 'POST',
      // Workers supports manual redirect handling. Never forward the token or
      // treat a redirect as a receipt, on either the Worker or the desktop.
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
    })
    if (response.redirected || (response.status >= 300 && response.status < 400)) {
      await response.body?.cancel()
      return { code: 0 }
    }
    if (response.ok) {
      // The inbox responds only after committing the report. A 200 HTML page
      // (e.g. a parked domain) is not a receipt and cannot trigger a reply.
      if (
        response.status !== 200 ||
        !/^application\/json\b/i.test(response.headers.get('content-type') || '')
      ) {
        await response.body?.cancel()
        return { code: 0 }
      }
      return { code: (await response.json())?.ok === true ? 200 : 0 }
    }
    const retry = response.headers.get('retry-after')
    await response.body?.cancel()
    const seconds = retry && /^\d+$/.test(retry) ? Number(retry) : (Date.parse(retry) - Date.now()) / 1000
    return { code: response.status, retryMs: Math.max(0, Math.ceil(seconds * 1000) || 0) }
  } catch {
    return { code: 0 }
  }
}
