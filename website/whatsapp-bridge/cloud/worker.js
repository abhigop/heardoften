import { DurableObject } from 'cloudflare:workers'
import socket, { initAuthCreds, BufferJSON, proto } from 'baileys'
import { adminPage } from './admin.js'
import { createAuth, CloudOutbox } from './storage.js'
import { session } from '../session.js'
import { post } from '../message.js'
import { serve } from './access.js'
import { sendThanks } from './thanks.js'

const inactive = new Set(['stopped', 'signed-out', 'expired', 'failed', 'full', 'paused', 'mismatch'])
const retryPeriod = 60000

// The singleton is scoped to the configured account, never a caller-provided ID.
// Its outbound socket cannot hibernate. The alarm recovers it after restarts.
export class WhatsAppListener extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.db = ctx.storage
    this.envConfig = env
    this.autoThanks = env.AUTO_THANKS === '1'
    this.db.sql.exec(`CREATE TABLE IF NOT EXISTS listener (
      id INTEGER PRIMARY KEY, mode TEXT NOT NULL, generation INTEGER NOT NULL, code INTEGER)`)
    const row = this.db.sql.exec('SELECT mode,generation,code FROM listener WHERE id=1').toArray()[0]
    this.mode = row?.mode || 'idle'
    this.generation = row?.generation ?? 0
    this.code = row?.code ?? null
    this.connectedAt = this.heartbeatAt = null
    this.closing = null
    this.bridge = null
    this.timer = null
    this.queue = new CloudOutbox(this.db, env.WHATSAPP_NUMBER)
  }
  persist(mode) {
    this.db.sql.exec(
      `INSERT INTO listener VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET
      mode=excluded.mode,generation=excluded.generation,code=excluded.code`,
      mode,
      this.generation,
      this.code,
    )
    this.mode = mode
  }
  async deliver(body, status) {
    const { INBOX, BRIDGE_TOKEN } = this.envConfig
    if (status && body.connected) {
      this.connectedAt ??= Date.now()
      this.code = null
    } else if (status) {
      this.connectedAt = null
    }
    const result = await post(BRIDGE_TOKEN, body, status, (url, opts) => INBOX.fetch(url, opts))
    if (status && body.connected && result.code >= 200 && result.code < 300) this.heartbeatAt = Date.now()
    return result
  }
  connect() {
    if (this.bridge || this.closing || this.mode !== 'running') return
    try {
      const auth = createAuth(this.db, { initAuthCreds, BufferJSON, proto }, this.generation)
      this.bridge = session({
        auth,
        number: this.envConfig.WHATSAPP_NUMBER,
        queue: this.queue,
        socket,
        thank: this.autoThanks ? sendThanks : undefined,
        onDisconnect: (code) => {
          this.code = code
        },
        send: (body, status) => this.deliver(body, status),
      })
      this.bridge.start()
      this.timer = setInterval(() => this.tick(), 3000)
    } catch {
      this.halt('failed')
    }
  }
  tick() {
    if (!this.bridge || this.closing) return
    const { state } = this.bridge.snapshot()
    if (inactive.has(state)) {
      this.halt(state === 'paused' && this.code === 401 ? 'signed-out' : state)
      return
    }
    this.bridge.tick()
  }
  halt(mode) {
    if (this.closing) return this.closing
    clearInterval(this.timer)
    this.persist(mode)
    this.connectedAt = null
    const old = this.bridge
    this.bridge = null
    this.closing = Promise.resolve(old?.stop())
      .catch(() => {})
      .finally(() => {
        this.closing = null
      })
    this.ctx.waitUntil(this.closing)
    return this.closing
  }
  state() {
    // Reads must not start a connection. After eviction the persistent alarm
    // restores it even if the operator never visits the dashboard.
    const status = this.bridge?.snapshot() ?? {
      state: this.mode === 'running' ? 'connecting' : this.mode,
      qr: null,
      queued: this.queue.count,
      delivery: this.queue.delivery,
    }
    return {
      ...status,
      connectedAt: this.connectedAt,
      heartbeatAt: this.heartbeatAt,
      code: this.code,
      autoThanks: this.autoThanks,
      lastThanks: this.queue.lastThanks,
    }
  }
  async start() {
    if (this.closing) return false
    if (this.mode === 'running') {
      this.connect()
      return true
    }
    if (!['stopped', 'idle', 'expired', 'signed-out'].includes(this.mode)) return false
    if (this.mode === 'signed-out') this.generation++
    this.code = null
    this.queue = new CloudOutbox(this.db, this.envConfig.WHATSAPP_NUMBER)
    this.persist('running')
    await this.db.setAlarm(Date.now() + retryPeriod)
    this.connect()
    return true
  }
  async stop() {
    if (this.mode !== 'signed-out') await this.halt('stopped')
    return true
  }
  async alarm() {
    if (this.mode !== 'running') return
    await this.db.setAlarm(Date.now() + retryPeriod)
    this.connect()
    this.tick()
  }
}

export default {
  async fetch(request, env) {
    return serve(request, env, adminPage)
  },
}
