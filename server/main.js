import { randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join, resolve } from 'node:path'
import { createApp } from './app.js'
import { setting, teamKey } from './env.js'

const env = process.env
const demo = process.argv.includes('--demo')
const port = Number(env.PORT || (demo ? 47838 : 47839))
const host = demo ? '127.0.0.1' : env.HOST || '127.0.0.1'
const local = host === '127.0.0.1' || host === 'localhost'
const publicOrigin = demo ? undefined : env.PUBLIC_ORIGIN
if (!local && !publicOrigin)
  throw Error('Set PUBLIC_ORIGIN to the external HTTPS origin when binding beyond loopback.')
if (publicOrigin && (new URL(publicOrigin).origin !== publicOrigin || !publicOrigin.startsWith('https://')))
  throw Error('PUBLIC_ORIGIN must be an HTTPS origin without a trailing slash.')
const root = fileURLToPath(new URL('../', import.meta.url))
const dir = resolve(env.DATA_DIR || join(root, 'data'), demo ? 'demo' : 'team')
if (!existsSync(join(root, 'dist/index.html'))) throw Error('Build the interface with npm run build first.')
mkdirSync(dir, { recursive: true, mode: 0o700 })
function secret(name) {
  const path = join(dir, name)
  if (!existsSync(path)) writeFileSync(path, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 })
  return readFileSync(path, 'utf8').trim()
}
const keyHex = (!demo && teamKey()) || secret('encryption.key')
if (!/^[a-f0-9]{64}$/i.test(keyHex)) throw Error('HEARDOFTEN_KEY must contain exactly 64 hexadecimal characters.')
const setupToken = demo ? undefined : env.SETUP_TOKEN || secret('setup-token.txt')
if (!demo && setupToken.length < 16) throw Error('Use at least 16 characters for SETUP_TOKEN.')
let semantic = null
if (setting('SEMANTIC') === '1') {
  try {
    semantic = await (await import('./semantic.js')).createSemantic()
    console.log('Local semantic suggestions enabled.')
  } catch {
    console.warn(
      'Local semantic suggestions unavailable. Check model provisioning. Rule-based classification is active.',
    )
  }
}
const { app, close, store } = createApp({
  semantic,
  database: join(dir, 'sonora.sqlite'),
  demo,
  publicOrigin,
  secureCookies: !!publicOrigin,
  key: Buffer.from(keyHex, 'hex'),
  setupToken,
})
if (!demo && !env.SETUP_TOKEN && !store.db.prepare('SELECT id FROM auth_workspace').get())
  console.log('First admin setup token is in ' + join(dir, 'setup-token.txt'))
const shutdownToken = randomBytes(32)
if (local && !publicOrigin)
  app.post('/_stop', (req, res) => {
    const supplied = Buffer.from(String(req.body?.token || ''), 'hex')
    if (supplied.length !== 32 || !timingSafeEqual(shutdownToken, supplied)) return res.sendStatus(403)
    res.json({ ok: true })
    setImmediate(shutdown)
  })
const server = app.listen(port, host, () => {
  console.log(
    'Heard Often ' + (demo ? 'demo' : 'team') + ' running at ' + (publicOrigin || 'http://' + host + ':' + port),
  )
  if (local && !publicOrigin)
    writeFileSync(join(dir, 'running.json'), JSON.stringify({ port, token: shutdownToken.toString('hex') }), {
      mode: 0o600,
    })
})
function shutdown() {
  server.close(async () => {
    close()
    await semantic?.close()
    process.exit(0)
  })
  server.closeIdleConnections()
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
