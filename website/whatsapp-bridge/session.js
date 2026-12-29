import { directChat, feedback, paired } from './message.js'
import { renderCode } from './qr.js'

// Baileys logs can include participant identifiers and protocol state.
const silent = {
  level: 'silent',
  child() {
    return this
  },
  trace() {},
  debug() {},
  info() {},
  warn() {},
  error() {},
  fatal() {},
}
const terminal = new Set([401, 403, 405, 411, 440, 500])

export function session({
  number,
  auth,
  queue,
  socket,
  send,
  clock = Date.now,
  onDisconnect = () => {},
  thank,
}) {
  let state = 'connecting'
  let qr,
    expiry,
    openedSec,
    conn,
    stopped = false,
    active = false
  let offeredCode = false
  let freshLogin = false
  let lastHeartbeat = 0,
    unhealthy = false
  let reports = Promise.resolve(),
    pending = Promise.resolve(),
    saving = Promise.resolve()

  function heartbeat(connected) {
    lastHeartbeat = clock()
    reports = reports
      .then(async () => {
        const { code } = await send({ connected }, true)
        unhealthy = !(code >= 200 && code < 300)
        if (code === 401 || code === 403) {
          queue.delivery = 'paused'
          pause('paused')
        }
      })
      .catch(() => {
        unhealthy = true
      })
  }
  function offline() {
    qr = undefined
    openedSec = undefined
    if (active) heartbeat(false)
    active = false
  }
  function pause(reason) {
    if (stopped) return
    stopped = true
    state = reason
    offline()
    conn?.disconnect().catch(() => {})
  }
  function reconnect({ statusCode, attempt, initiatedBy }) {
    if (stopped) return false
    // Expose only the numeric disconnect code, never an error object or stanza.
    onDisconnect(Number.isInteger(statusCode) && statusCode >= 100 && statusCode <= 599 ? statusCode : 0)
    // Baileys reports exhaustion of its QR batch as a local timeout.
    if (initiatedBy === 'local' && statusCode !== 408) {
      pause('paused')
      return false
    }
    if (offeredCode && !auth.state.creds.me && statusCode === 408 && attempt > 5) {
      pause('expired')
      return false
    }
    if (terminal.has(statusCode) || (!auth.state.creds.me && attempt > 5)) {
      pause('paused')
      return false
    }
    if (statusCode === 429) {
      state = 'limited'
      return Math.min(1800000, 300000 * attempt)
    }
    state = 'reconnecting'
    // A successful scan requires an immediate new connection. Unused QR batches
    // can already have consumed several attempts before the first login.
    if (statusCode === 515 && (freshLogin || attempt === 1)) {
      freshLogin = false
      return 500
    }
    return Math.min(120000, 2000 * 2 ** (attempt - 1)) + Math.floor(Math.random() * 1000)
  }
  function valid() {
    return paired(conn?.user, number) && paired(auth.state.creds.me, number)
  }
  function start() {
    if (auth.state.creds.me && !paired(auth.state.creds.me, number)) return pause('mismatch')
    conn = socket({
      auth: auth.state,
      autoConnect: false,
      reconnect,
      logger: silent,
      qrTimeout: 20000,
      markOnlineOnConnect: false,
      emitOwnEvents: false,
      syncFullHistory: false,
      shouldSyncHistoryMessage: () => false,
      enableRecentMessageCache: false,
      autoImportGroupHistory: false,
      getMessage: async () => undefined,
      shouldIgnoreJid: (jid) => /@(g\.us|broadcast|newsletter|bot|call)$/.test(jid),
    })
    conn.ev.on('creds.update', (change) => {
      if (stopped) return
      const who = change.me ?? auth.state.creds.me
      if (who && !paired(who, number)) return pause('mismatch')
      saving = saving
        .then(() => {
          if (!stopped) return auth.saveCreds()
        })
        .catch(() => pause('failed'))
    })
    conn.ev.on('connection.update', (update) => {
      if (stopped) return
      if (update.connection === 'close') {
        offline()
        state = 'reconnecting'
      } else if (update.connection === 'open') {
        if (!valid()) return pause('mismatch')
        freshLogin = false
        qr = undefined
        state = 'linked'
        openedSec = Math.floor(clock() / 1000)
        active = true
        heartbeat(true)
      } else if (update.qr) {
        offline()
        state = 'pairing'
        try {
          qr = renderCode(update.qr)
          offeredCode = true
          expiry = clock() + 20000
        } catch {
          pause('failed')
        }
      } else if (update.connection === 'connecting' || update.isNewLogin) {
        if (update.isNewLogin) freshLogin = true
        offline()
        state = 'connecting'
      }
    })
    conn.ev.on('messages.upsert', ({ type, messages, requestId }) => {
      if (!active || type !== 'notify' || requestId || !Array.isArray(messages)) return
      if (!valid()) return pause('mismatch')
      try {
        for (const item of messages) {
          const payload = feedback(item, conn.user, number, openedSec, Math.floor(clock() / 1000))
          if (!payload) continue
          const chat = thank && directChat(item.key.remoteJid, conn.user, number)
          if (!queue.add(payload, chat)) return pause('full')
        }
      } catch {
        pause('failed')
      }
    })
    conn.connect().catch(() => pause('paused'))
  }
  function tick() {
    if (!active) return
    if (!valid()) return pause('mismatch')
    if (clock() - lastHeartbeat >= 120000) heartbeat(true)
    if (!queue.busy) {
      pending = queue
        .flush(
          send,
          clock(),
          thank &&
            (async (chat) => {
              if (stopped || !active || !valid() || directChat(chat, conn.user, number) !== chat)
                return 'skipped'
              return thank(conn, chat)
            }),
        )
        .then(() => {
          if (queue.delivery === 'paused') pause('paused')
        })
        .catch(() => pause('failed'))
    }
    return pending
  }
  function snapshot() {
    const fresh = state === 'pairing' && clock() < expiry
    return {
      state: state === 'pairing' && !fresh ? 'connecting' : state,
      qr: fresh ? qr : null,
      queued: queue.count,
      delivery: unhealthy && queue.delivery === 'ready' ? 'offline' : queue.delivery,
    }
  }
  async function stop({ keepStorage = false } = {}) {
    stopped = true
    offline()
    await conn?.destroy().catch(() => {})
    await Promise.all([reports, pending, saving])
    if (!keepStorage) {
      auth.close()
      queue.close()
    }
  }
  return { start, tick, snapshot, stop }
}
