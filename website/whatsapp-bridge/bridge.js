import { join } from 'node:path'
import { settings } from './config.js'
import { Outbox, post } from './feedback.js'
import { listen } from './pairing.js'
import { session } from './session.js'

process.umask(0o077)

// The CLI emits only fixed operational messages. Library diagnostics may contain
// device identity, message bodies or session material.
const report = (message) => process.stderr.write(message + '\n')
for (const name of ['debug', 'log', 'info', 'warn', 'error', 'trace']) console[name] = () => {}
function crash() {
  report('WhatsApp bridge stopped. Check configuration, private storage and port 47842.')
  process.exit(1)
}
process.on('uncaughtException', crash)
process.on('unhandledRejection', crash)

async function run() {
  let config
  try {
    config = settings()
  } catch {
    report(
      'Use WHATSAPP_NUMBER digits, a 32+ character URL-safe HEARDOFTEN_WA_TOKEN and a private HEARDOFTEN_WA_DIR outside the checkout.',
    )
    process.exitCode = 1
    return
  }
  const { dir, number, token } = config
  let bridge
  let stopping = false
  let renewing = false
  const local = await listen(() => bridge?.snapshot() || { state: 'connecting' }, undefined, renew)
  const { default: socket, useSqliteAuthState } = await import('baileys')
  const queue = new Outbox(join(dir, 'queue.sqlite'), number)
  const auth = await useSqliteAuthState({ dbPath: join(dir, 'session.sqlite'), driver: 'node:sqlite' })
  const makeSession = () =>
    session({
      number,
      auth,
      queue,
      socket,
      send: (body, status) => post(token, body, status),
      onDisconnect: (code) => report('WhatsApp connection closed. Status ' + code),
    })
  bridge = makeSession()
  async function renew() {
    if (stopping || renewing || bridge?.snapshot().state !== 'expired' || auth.state.creds.me) return false
    renewing = true
    try {
      await bridge.stop({ keepStorage: true })
      if (stopping || auth.state.creds.me) return false
      bridge = makeSession()
      bridge.start()
      return true
    } finally {
      renewing = false
    }
  }
  local.launch(dir)
  const timer = setInterval(() => bridge.tick(), 1000)
  async function stop() {
    if (stopping) return
    stopping = true
    clearInterval(timer)
    local.server.close()
    await bridge.stop()
    process.exit(0)
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  report('WhatsApp bridge started on 127.0.0.1:47842. Open pair.html in the private directory.')
  bridge.start()
}

run().catch(crash)
