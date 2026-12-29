import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { request } from 'node:http'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync, readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { feedback, paired, Outbox, post } from './feedback.js'
import { session } from './session.js'
import { listen } from './pairing.js'
import { settings } from './config.js'

const number = '12025550100'
const token = 'x'.repeat(43)
const user = { id: number + ':12@s.whatsapp.net', lid: '12345678901234:12@lid' }
const sender = '12025550101@s.whatsapp.net'
const key = { fromMe: false, remoteJid: sender, id: 'inbound-123' }
const item = {
  key,
  messageTimestamp: 1700000000,
  pushName: ' Jane ',
  message: { conversation: '  hEARd oftEN:  Better search please  ' },
}
const parse = (extra, fields) =>
  feedback({ ...item, ...extra, key: { ...key, ...fields } }, user, number, 1700000000, 1700000001)

test('pinned Baileys decodes actual protobuf objects, opens SQLite and starts idle without networking', async () => {
  const { default: socket, proto, useSqliteAuthState } = await import('baileys')
  const encoded = proto.WebMessageInfo.encode(item).finish()
  const decoded = proto.WebMessageInfo.decode(encoded)
  assert.deepEqual(feedback(decoded, user, number, 1700000000, 1700000001), parse())
  const auth = await useSqliteAuthState({ dbPath: ':memory:', driver: 'node:sqlite' })
  await auth.saveCreds()
  const queue = new Outbox(':memory:', number)
  let device
  const bridge = session({
    number,
    auth,
    queue,
    socket(options) {
      assert.equal(options.autoConnect, false)
      device = socket(options)
      device.connect = async () => {}
      return device
    },
    send: async () => {
      throw new Error('Unexpected delivery')
    },
  })
  bridge.start()
  assert.equal(device.status, 'idle')
  await bridge.stop()
})

test('only intended fields from new direct text, including LID and alternate PN', () => {
  const { id, ...visible } = parse()
  assert.match(id, /^[0-9a-f]{64}$/)
  assert.equal(parse().id, id)
  assert.deepEqual(visible, { author: 'Jane', contact: '+12025550101', message: 'Better search please' })
  const lid = { remoteJid: '99112233445566@lid' }
  assert.equal(parse({}, lid).contact, '')
  assert.equal(parse({}, { ...lid, remoteJidAlt: sender }).contact, '+12025550101')
  const extendedTextMessage = {
    text: 'Heard Often: More filters',
    contextInfo: { quotedMessage: { conversation: 'PRIVATE' } },
  }
  const result = parse({ message: { extendedTextMessage } })
  assert.equal(result.message, 'More filters')
  assert.ok(!JSON.stringify(result).includes('PRIVATE'))
})

test('exclude outgoing, own, group, broadcast, status, bot, stale, media, edited and unrelated messages', () => {
  for (const remoteJid of [
    'a@g.us',
    'status@broadcast',
    '12345@newsletter',
    '12345@bot',
    '12345@broadcast',
    'bad',
    user.id,
    user.lid,
  ]) {
    assert.equal(parse({}, { remoteJid }), undefined)
  }
  for (const change of [
    { fromMe: true },
    { fromMe: undefined },
    { participant: sender },
    { remoteJidAlt: user.id },
    { id: '' },
  ]) {
    assert.equal(parse({}, change), undefined)
  }
  for (const raw of [
    'private',
    'Re: Heard Often: message',
    'Heard Often:',
    ' Heard Often:    ',
    'Heard Often: yes',
    'Heard Often: ......',
    'Heard Often: ' + 'a'.repeat(4001),
  ]) {
    assert.equal(parse({ message: { conversation: raw } }), undefined)
  }
  const text = item.message.conversation
  for (const message of [
    { imageMessage: { caption: text } },
    { conversation: text, videoMessage: {} },
    { ephemeralMessage: { message: item.message } },
    { protocolMessage: { editedMessage: item.message } },
    { extendedTextMessage: { text, contextInfo: { isForwarded: true } } },
  ])
    assert.equal(parse({ message }), undefined)
  for (const extra of [
    { messageTimestamp: 1699999999 },
    { messageTimestamp: undefined },
    { broadcast: true },
    { messageStubType: 1 },
  ]) {
    assert.equal(parse(extra), undefined)
  }
  assert.equal(paired({ id: number + '@lid' }, number), false)
  assert.equal(feedback(item, user, undefined, 1, item.messageTimestamp), undefined)
})

test('fixed HTTPS destination, authorization, no redirects, bounded timeouts and no tokenless requests', async () => {
  let sent = 0
  const fake = async (url, options) => {
    sent++
    assert.equal(url, 'https://heardoften.com/api/hooks/whatsapp-linked/status')
    assert.equal(options.redirect, 'manual')
    assert.equal(options.method, 'POST')
    assert.equal(options.headers.Authorization, 'Bearer ' + token)
    assert.equal(options.body, '{"connected":true}')
    assert.ok(options.signal instanceof AbortSignal)
    return new Response(null, { status: 429, headers: { 'Retry-After': '20' } })
  }
  assert.equal((await post('', {}, false, fake)).code, 401)
  assert.deepEqual(await post(token, { connected: true }, true, fake), { code: 429, retryMs: 20000 })
  assert.equal(sent, 1)
  assert.equal(
    (
      await post(token, {}, false, async () => {
        throw Error('private content')
      })
    ).code,
    0,
  )
})

test('persistent outbox deduplicates, handles retry limits, clears delivered text and pauses on unauthorized', async () => {
  const database = join(mkdtempSync(join(tmpdir(), 'wa-test-')), 'queue.sqlite')
  const message = parse()
  let queue = new Outbox(database, number)
  queue.add(message)
  queue.add(message)
  assert.equal(queue.count, 1)
  let sent = 0
  const ok = async () => {
    sent++
    return { code: 200 }
  }
  await queue.flush(async () => ({ code: 429, retryMs: 60000 }), 1000)
  assert.equal(queue.delivery, 'limited')
  await queue.flush(ok, 50000)
  assert.equal(sent, 0)
  await queue.flush(async () => ({ code: 503 }), 61000)
  assert.equal(queue.delivery, 'retrying')
  queue.close()
  assert.throws(() => new Outbox(database, '12025550102'))
  queue = new Outbox(database, number)
  await queue.flush(ok)
  assert.equal(sent, 1)
  queue.add(message)
  assert.equal(queue.count, 0)
  assert.equal(queue.db.prepare('SELECT body FROM queue').get().body, null)
  queue.add(parse({}, { id: 'another' }))
  await queue.flush(async () => ({ code: 401 }))
  assert.equal(queue.delivery, 'paused')
  await queue.flush(ok)
  assert.equal(sent, 1)
  queue.close()
})

function simulate(me = user) {
  const ev = new EventEmitter()
  const queue = new Outbox(':memory:', number)
  const auth = { state: { creds: { me } }, saveCreds: async () => {}, close() {} }
  const sent = []
  const device = {
    user: me,
    ev,
    connect: async () => {},
    disconnect: async () => {},
    destroy: async () => {},
  }
  let now = item.messageTimestamp * 1000
  const instance = session({
    number,
    auth,
    queue,
    socket: (config) => {
      device.config = config
      return device
    },
    send: async (body, status) => {
      sent.push({ body, status })
      return { code: 200 }
    },
    clock: () => now,
  })
  instance.start()
  return {
    ...instance,
    ev,
    sent,
    device,
    advance(ms) {
      now += ms
    },
  }
}

test('only notify after verified open, no history, no replies, heartbeats every two minutes and disconnect', async () => {
  const { ev, device, tick, sent, advance, snapshot, stop } = simulate()
  assert.equal(device.config.autoConnect, false)
  assert.equal(device.config.shouldSyncHistoryMessage(), false)
  assert.equal(device.config.markOnlineOnConnect, false)
  assert.equal(device.config.shouldIgnoreJid('group@g.us'), true)
  assert.equal(device.config.logger.level, 'silent')
  const batch = (type, options) => ev.emit('messages.upsert', { type, messages: [item], ...options })
  batch('notify')
  ev.emit('connection.update', { connection: 'open' })
  batch('append')
  batch('notify', { requestId: 'history' })
  assert.equal(snapshot().queued, 0)
  batch('notify')
  batch('notify')
  assert.equal(snapshot().queued, 1)
  await tick()
  advance(119999)
  await tick()
  assert.equal(sent.length, 2)
  advance(1)
  await tick()
  ev.emit('connection.update', { connection: 'close' })
  batch('notify')
  assert.equal(snapshot().queued, 0)
  await stop()
  assert.deepEqual(
    sent.filter((s) => s.status).map((s) => s.body.connected),
    [true, true, false],
  )
  assert.deepEqual(
    sent.filter((s) => !s.status).map((s) => s.body),
    [parse()],
  )
})

test('a wrong account cannot start or collect even after a device change', async () => {
  const wrong = { id: sender }
  const stored = simulate(wrong)
  assert.equal(stored.snapshot().state, 'mismatch')
  assert.equal(stored.device.config, undefined)
  await stored.stop()
  const fresh = simulate(null)
  fresh.ev.emit('connection.update', { qr: 'SYNTHETIC-TEST-ONLY' })
  assert.equal(fresh.snapshot().state, 'pairing')
  assert.match(fresh.snapshot().qr, /^data:image\/gif;base64,/)
  fresh.advance(20001)
  assert.equal(fresh.snapshot().qr, null)
  fresh.ev.emit('creds.update', { me: wrong })
  fresh.ev.emit('connection.update', { connection: 'open' })
  assert.equal(fresh.snapshot().state, 'mismatch')
  await fresh.stop()
  assert.deepEqual(fresh.sent, [])
  const live = simulate()
  live.ev.emit('connection.update', { connection: 'open' })
  live.device.user = wrong
  live.ev.emit('messages.upsert', { type: 'notify', messages: [item] })
  assert.equal(live.snapshot().state, 'mismatch')
  assert.equal(live.snapshot().queued, 0)
  await live.stop()
})

test('exponential retry, rate limit, and terminal connection failures', async () => {
  const unpaired = simulate(null)
  assert.ok(unpaired.device.config.reconnect({ statusCode: 408, attempt: 1, initiatedBy: 'local' }) >= 2000)
  assert.equal(unpaired.device.config.reconnect({ statusCode: 408, attempt: 6, initiatedBy: 'local' }), false)
  assert.equal(unpaired.snapshot().state, 'paused')
  await unpaired.stop()
  const live = simulate()
  const policy = live.device.config.reconnect
  live.ev.emit('connection.update', { isNewLogin: true })
  assert.equal(policy({ statusCode: 515, attempt: 6, initiatedBy: 'server' }), 500)
  assert.ok(policy({ statusCode: 515, attempt: 7, initiatedBy: 'server' }) >= 60000)
  assert.ok(policy({ statusCode: 503, attempt: 1 }) < policy({ statusCode: 503, attempt: 2 }))
  assert.ok(policy({ statusCode: 429, attempt: 3 }) >= 300000)
  assert.equal(live.snapshot().state, 'limited')
  assert.equal(policy({ statusCode: 401, attempt: 4 }), false)
  assert.equal(live.snapshot().state, 'paused')
  await live.stop()
})

function secureDirectory() {
  const dir = mkdtempSync(join(tmpdir(), 'wa-bridge-test-'))
  if (process.platform === 'win32') {
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `
      $ErrorActionPreference='Stop'
      $acl=Get-Acl -LiteralPath $env:TEST_DIRECTORY
      $acl.SetAccessRuleProtection($true,$false)
      $rule=[Security.AccessControl.FileSystemAccessRule]::new([Security.Principal.WindowsIdentity]::GetCurrent().User,'FullControl','ContainerInherit,ObjectInherit','None','Allow')
      $acl.SetAccessRule($rule)
      Set-Acl -LiteralPath $env:TEST_DIRECTORY -AclObject $acl`,
      ],
      { windowsHide: true, env: { ...process.env, TEST_DIRECTORY: dir } },
    )
  }
  return dir
}

test('an unused batch of QR codes expires without reactivating other stopped sessions', async () => {
  const fresh = simulate(null)
  fresh.ev.emit('connection.update', { qr: 'SYNTHETIC-ONLY' })
  assert.equal(fresh.device.config.reconnect({ statusCode: 408, attempt: 6, initiatedBy: 'local' }), false)
  assert.equal(fresh.snapshot().state, 'expired')
  assert.equal(fresh.snapshot().qr, null)
  await fresh.stop()
})

test('require external private state, loopback host, local origin and unique QR capability', async (t) => {
  const dir = secureDirectory()
  const env = { WHATSAPP_NUMBER: number, HEARDOFTEN_WA_TOKEN: token, HEARDOFTEN_WA_DIR: dir }
  for (const variable of Object.keys(env)) assert.throws(() => settings({ ...env, [variable]: '' }))
  assert.throws(() => settings({ ...env, HEARDOFTEN_WA_DIR: import.meta.dirname }))
  assert.equal(settings(env).number, number)
  const data = { state: 'pairing', qr: 'FAKE_PRIVATE_QR' }
  const local = await listen(
    () => data,
    0,
    async () => {
      data.state = 'connecting'
      return true
    },
  )
  t.after(() => local.server.close())
  local.launch(dir)
  assert.equal(settings(env).token, token)
  const launch = readFileSync(join(dir, 'pair.html'), 'utf8')
  assert.ok(!launch.includes(token) && !launch.includes(data.qr))
  const authorization = 'Bearer ' + launch.match(/#([\w-]+)"/)[1]
  const { address, port } = local.server.address()
  assert.equal(address, '127.0.0.1')
  const origin = 'http://' + address + ':' + port
  const response = await fetch(origin)
  assert.ok(!(await response.text()).includes(data.qr))
  assert.equal(response.headers.get('Cache-Control'), 'no-store')
  assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/)
  assert.deepEqual(await (await fetch(origin + '/health')).json(), { state: 'pairing' })
  const call = (headers) => fetch(origin + '/state', { headers })
  assert.equal((await call({})).status, 403)
  assert.equal((await call({ authorization, origin: 'https://example.org' })).status, 403)
  assert.equal((await call({ authorization, 'sec-fetch-site': 'cross-site' })).status, 403)
  const req = request(origin + '/state', { headers: { host: 'evil.example', authorization } })
  req.end()
  const [res] = await once(req, 'response')
  assert.equal(res.statusCode, 403)
  res.resume()
  assert.deepEqual(await (await call({ authorization, origin })).json(), data)
  const retry = (headers) => fetch(origin + '/renew', { method: 'POST', headers })
  assert.equal((await retry({ authorization, origin })).status, 409)
  data.state = 'expired'
  assert.equal((await retry({ origin })).status, 403)
  assert.equal((await retry({ authorization })).status, 403)
  assert.equal((await retry({ authorization, origin: 'https://example.org' })).status, 403)
  assert.equal((await retry({ authorization, origin })).status, 204)
  assert.equal((await retry({ authorization, origin })).status, 409)
})
