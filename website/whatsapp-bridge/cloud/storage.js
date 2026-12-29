import { createHash } from 'node:crypto'

// The Durable Object owns the connection and its transaction boundaries. Do not
// run SQLite's file-oriented PRAGMAs or close the database from either adapter.
export function createAuth(storage, { initAuthCreds, BufferJSON, proto }, generation = 0) {
  // A signed-out device must start fresh without touching the pending reports.
  if (!Number.isSafeInteger(generation) || generation < 0) throw Error('Invalid device generation')
  const sql =
    generation === 0
      ? storage.sql
      : {
          exec: (query, ...bind) =>
            storage.sql.exec(query.replace(/wa_(creds|keys)\b/g, 'wa_$1_' + generation), ...bind),
        }
  sql.exec('CREATE TABLE IF NOT EXISTS wa_creds (slot INTEGER PRIMARY KEY, value TEXT NOT NULL)')
  sql.exec(`CREATE TABLE IF NOT EXISTS wa_keys (
    type TEXT NOT NULL, id TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(type,id)
  )`)

  const encode = (value) => JSON.stringify(value, BufferJSON.replacer)
  const decode = (value) => JSON.parse(value, BufferJSON.reviver)
  const key = (type, row) => {
    const value = decode(row.value)
    return type === 'app-state-sync-key' && value
      ? proto.Message.AppStateSyncKeyData.fromObject(value)
      : value
  }
  const stored = sql.exec('SELECT value FROM wa_creds WHERE slot=1').toArray()[0]
  const creds = stored ? decode(stored.value) : initAuthCreds()
  const keys = {
    async get(type, ids) {
      const entries = []
      for (const id of ids) {
        const row = sql.exec('SELECT value FROM wa_keys WHERE type=? AND id=?', type, id).toArray()[0]
        if (row) entries.push([id, key(type, row)])
      }
      return Object.fromEntries(entries)
    },
    async set(changes) {
      // A Signal update can touch several types. Commit the entire batch together.
      storage.transactionSync(() => {
        for (const [type, values] of Object.entries(changes)) {
          for (const [id, value] of Object.entries(values ?? {})) {
            if (value === null) {
              sql.exec('DELETE FROM wa_keys WHERE type=? AND id=?', type, id)
            } else {
              sql.exec(
                `INSERT INTO wa_keys(type,id,value) VALUES(?,?,?)
                  ON CONFLICT(type,id) DO UPDATE SET value=excluded.value`,
                type,
                id,
                encode(value),
              )
            }
          }
        }
      })
    },
    async clear() {
      sql.exec('DELETE FROM wa_keys')
    },
    async *list(type) {
      for (const row of sql.exec('SELECT id,value FROM wa_keys WHERE type=?', type)) {
        yield [row.id, key(type, row)]
      }
    },
    async *listIds(type) {
      for (const row of sql.exec('SELECT id FROM wa_keys WHERE type=?', type)) yield row.id
    },
  }
  return {
    state: { creds, keys },
    async saveCreds() {
      sql.exec(
        `INSERT INTO wa_creds(slot,value) VALUES(1,?)
          ON CONFLICT(slot) DO UPDATE SET value=excluded.value`,
        encode(creds),
      )
    },
    close() {},
  }
}

const retention = 30 * 86400000

export class CloudOutbox {
  constructor(storage, number) {
    const { sql } = storage
    this.storage = storage
    this.sql = sql
    const hash = createHash('sha256').update(number).digest('hex')
    sql.exec('CREATE TABLE IF NOT EXISTS wa_account (slot INTEGER PRIMARY KEY, hash TEXT NOT NULL)')
    const current = sql.exec('SELECT hash FROM wa_account WHERE slot=1').toArray()[0]
    if (current && current.hash !== hash) throw new Error('Account changed. Use a separate Durable Object.')
    if (!current) sql.exec('INSERT INTO wa_account(slot,hash) VALUES(1,?)', hash)

    sql.exec(`CREATE TABLE IF NOT EXISTS wa_outbox (
      seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, body TEXT, stamp INTEGER NOT NULL,
      failures INTEGER NOT NULL DEFAULT 0, retry_at INTEGER NOT NULL DEFAULT 0, limited INTEGER NOT NULL DEFAULT 0
    )`)
    sql.exec(`CREATE TABLE IF NOT EXISTS wa_last_thanks (
      slot INTEGER PRIMARY KEY, status TEXT NOT NULL, stamp INTEGER NOT NULL
    )`)
    // Even while idle the listener polls for work. Never scan delivered IDs on each tick.
    sql.exec('CREATE INDEX IF NOT EXISTS wa_pending ON wa_outbox(seq) WHERE body IS NOT NULL')
    sql.exec('CREATE INDEX IF NOT EXISTS wa_expiry ON wa_outbox(stamp) WHERE body IS NULL')
    this.expire(Date.now())
    const first = this.next()
    this.busy = false
    this.resume = first?.retry_at ?? 0
    this.failures = first?.failures ?? 0
    this.delivery = first?.limited ? 'limited' : this.failures ? 'retrying' : 'ready'
  }

  expire(now) {
    this.sql.exec('DELETE FROM wa_outbox WHERE body IS NULL AND stamp<?', now - retention)
  }

  next() {
    return this.sql.exec('SELECT * FROM wa_outbox WHERE body IS NOT NULL ORDER BY seq LIMIT 1').toArray()[0]
  }

  get count() {
    return this.sql.exec('SELECT COUNT(*) AS n FROM wa_outbox WHERE body IS NOT NULL').one().n
  }

  add({ id, message, contact, author }, chat) {
    if (this.count >= 1000) return !!this.sql.exec('SELECT 1 FROM wa_outbox WHERE id=?', id).toArray().length
    this.sql.exec(
      'INSERT OR IGNORE INTO wa_outbox(id,body,stamp) VALUES(?,?,?)',
      id,
      JSON.stringify({ id, message, contact, author, chat }),
      Date.now(),
    )
    return true
  }

  get lastThanks() {
    return this.sql.exec('SELECT status,stamp FROM wa_last_thanks WHERE slot=1').toArray()[0] ?? null
  }

  recordThanks(status, stamp) {
    this.sql.exec('INSERT OR REPLACE INTO wa_last_thanks(slot,status,stamp) VALUES(1,?,?)', status, stamp)
  }

  async flush(send, now = Date.now(), thank) {
    if (this.busy || now < this.resume) return
    const entry = this.next()
    if (!entry) return
    this.busy = true
    try {
      const { chat, ...report } = JSON.parse(entry.body)
      const { code, retryMs } = await send(report)
      if ((code >= 200 && code < 300) || [400, 413, 422].includes(code)) {
        const claimed = this.sql
          .exec(
            'UPDATE wa_outbox SET body=NULL,stamp=?,failures=0,retry_at=0,limited=0 WHERE id=? AND body IS NOT NULL RETURNING id',
            now,
            entry.id,
          )
          .toArray().length
        this.expire(now)
        this.delivery = code >= 400 ? 'rejected' : 'ready'
        this.failures = this.resume = 0
        // Claim first. If the connection drops after sending, replaying a
        // thank-you could double-message the person. Keep the report saved.
        if (claimed && code === 200 && chat && thank) {
          this.recordThanks('unconfirmed', now)
          try {
            await this.storage.sync()
            const result = await thank(chat)
            this.recordThanks(
              ['accepted', 'failed', 'skipped'].includes(result) ? result : 'unconfirmed',
              now,
            )
          } catch {
            this.recordThanks('failed', now)
          }
        }
      } else if (code >= 400 && code < 500 && ![408, 429].includes(code)) {
        this.delivery = 'paused'
        this.resume = Infinity
      } else {
        const delay = Math.max(retryMs || 0, Math.min(300000, 2000 * 2 ** entry.failures))
        this.sql.exec(
          'UPDATE wa_outbox SET failures=failures+1,retry_at=?,limited=? WHERE id=?',
          now + delay,
          code === 429 ? 1 : 0,
          entry.id,
        )
        this.resume = now + delay
        this.failures = entry.failures + 1
        this.delivery = code === 429 ? 'limited' : 'retrying'
      }
    } finally {
      this.busy = false
    }
  }
  close() {}
}
