import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'

export { paired, feedback, post } from './message.js'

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
