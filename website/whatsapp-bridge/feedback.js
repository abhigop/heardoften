import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'

const userJid = /^([1-9]\d{4,19})(?::\d{1,5})?@(s\.whatsapp\.net|lid|hosted|hosted\.lid)$/
const phone = /^([1-9]\d{6,14})(?::\d{1,5})?@(?:s\.whatsapp\.net|hosted)$/

export function paired(user, expected) {
  return Boolean(expected && user?.id && phone.exec(user.id)?.[1] === expected)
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
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
    })
    const retry = response.headers.get('retry-after')
    await response.body?.cancel()
    const seconds = retry && /^\d+$/.test(retry) ? Number(retry) : (Date.parse(retry) - Date.now()) / 1000
    return { code: response.status, retryMs: Math.max(0, Math.ceil(seconds * 1000) || 0) }
  } catch {
    return { code: 0 }
  }
}

// A successful request leaves only a digest and timestamp for replay protection.
export class Outbox {
  constructor(path, expected) {
    this.db = new DatabaseSync(path)
    this.db.exec(
      'PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS queue (id TEXT PRIMARY KEY, body TEXT, stamp INTEGER); CREATE TABLE IF NOT EXISTS account (hash TEXT PRIMARY KEY)',
    )
    const hash = createHash('sha256').update(expected).digest('hex')
    const current = this.db.prepare('SELECT hash FROM account').get()
    if (current && current.hash !== hash) {
      this.db.close()
      throw new Error('Account changed. Use a separate private directory.')
    }
    this.db.prepare('INSERT OR IGNORE INTO account VALUES (?)').run(hash)
    this.pending = this.db.prepare('SELECT count(*) n FROM queue WHERE body IS NOT NULL')
    this.next = this.db.prepare('SELECT id, body FROM queue WHERE body IS NOT NULL ORDER BY rowid LIMIT 1')
    this.store = this.db.prepare('INSERT OR IGNORE INTO queue VALUES (?, ?, ?)')
    this.clear = this.db.prepare('UPDATE queue SET body=NULL,stamp=? WHERE id=?')
    this.expire = this.db.prepare('DELETE FROM queue WHERE body IS NULL AND stamp<?')
    this.delivery = 'ready'
    this.busy = false
    this.resume = 0
    this.failures = 0
    this.expire.run(Date.now() - 30 * 86400000)
  }
  get count() {
    return this.pending.get().n
  }
  add(payload) {
    if (this.count >= 1000) return false
    this.store.run(payload.id, JSON.stringify(payload), Date.now())
    return true
  }
  async flush(send, now = Date.now()) {
    if (this.busy || now < this.resume) return
    const entry = this.next.get()
    if (!entry) return
    this.busy = true
    try {
      const { code, retryMs } = await send(JSON.parse(entry.body))
      if ((code >= 200 && code < 300) || code === 400 || code === 413 || code === 422) {
        this.clear.run(now, entry.id)
        this.expire.run(now - 30 * 86400000)
        this.delivery = code >= 400 ? 'rejected' : 'ready'
        this.failures = 0
        this.resume = 0
      } else if (code >= 400 && code < 500 && ![408, 429].includes(code)) {
        this.delivery = 'paused'
        this.resume = Infinity
      } else {
        this.delivery = code === 429 ? 'limited' : 'retrying'
        this.resume = now + Math.max(retryMs || 0, Math.min(300000, 2000 * 2 ** this.failures++))
      }
    } finally {
      this.busy = false
    }
  }
  close() {
    this.db.close()
  }
}
