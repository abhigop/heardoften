import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { BufferJSON, initAuthCreds, proto } from 'baileys'
import { CloudOutbox, createAuth } from './storage.js'
import { EventEmitter } from 'node:events'
import { session } from '../session.js'
import { post } from '../message.js'
import { sendThanks, thankYou } from './thanks.js'

const baileys = { BufferJSON, initAuthCreds, proto }
const number = '12025550145'
const item = { id: 'a'.repeat(64), message: 'Add a team filter', contact: '+12025550146', author: 'Example' }

// A fresh object handles each test. Replacing the adapter keeps the same database
// but discards all in-memory state, as on Durable Object eviction.
function database(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  return {
    async sync() {},
    sql: {
      exec(query, ...args) {
        const rows = db.prepare(query).all(...args)
        return {
          toArray: () => rows,
          one: () => {
            assert.equal(rows.length, 1)
            return rows[0]
          },
          [Symbol.iterator]: () => rows[Symbol.iterator](),
        }
      },
    },
    transactionSync(fn) {
      db.exec('BEGIN')
      try {
        const result = fn()
        db.exec('COMMIT')
        return result
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
  }
}

test('Baileys credentials, binary keys and typed app-state data survive a new adapter', async (t) => {
  const storage = database(t)
  const auth = createAuth(storage, baileys)
  auth.state.creds.me = { id: number + ':1@s.whatsapp.net', name: 'Test' }
  await auth.saveCreds()
  auth.state.creds.nextPreKeyId = 42
  await auth.saveCreds()
  const bytes = Buffer.from([0, 1, 127, 255])
  const app = proto.Message.AppStateSyncKeyData.fromObject({ keyData: bytes })
  await auth.state.keys.set({
    session: { a: bytes, b: new Uint8Array(bytes) },
    'app-state-sync-key': { a: app },
    'identity-key': { a: bytes },
  })
  auth.close()

  const { creds, keys } = createAuth(storage, baileys).state
  assert.deepEqual(creds.me, auth.state.creds.me)
  assert.equal(creds.nextPreKeyId, 42)
  assert.ok(Buffer.from(creds.noiseKey.private).equals(auth.state.creds.noiseKey.private))
  assert.deepEqual(await keys.get('session', ['a', 'b', 'missing']), { a: bytes, b: bytes })
  const restored = (await keys.get('app-state-sync-key', ['a'])).a
  assert.ok(restored instanceof proto.Message.AppStateSyncKeyData)
  assert.deepEqual(Buffer.from(restored.keyData), bytes)
  const [[id, typed]] = await Array.fromAsync(keys.list('app-state-sync-key'))
  assert.equal(id, 'a')
  assert.deepEqual(typed, restored)
  assert.deepEqual((await Array.fromAsync(keys.listIds('session'))).sort(), ['a', 'b'])
  await keys.set({ session: { a: null, b: Buffer.from([5]) } })
  assert.deepEqual(await keys.get('session', ['a', 'b']), { b: Buffer.from([5]) })
  assert.deepEqual(await keys.get('identity-key', ['a']), { a: bytes })
  await keys.clear()
  assert.deepEqual(await Array.fromAsync(keys.listIds('identity-key')), [])
  assert.equal(createAuth(storage, baileys).state.creds.nextPreKeyId, 42)
})

test('an explicit re-pair after a logout uses an independent credential set', async (t) => {
  const store = database(t)
  const original = createAuth(store, baileys)
  original.state.creds.me = { id: number + ':1@s.whatsapp.net' }
  await original.saveCreds()
  await original.state.keys.set({ session: { sample: Buffer.from('first') } })
  const fresh = createAuth(store, baileys, 1)
  assert.equal(fresh.state.creds.me, undefined)
  assert.deepEqual(await fresh.state.keys.get('session', ['sample']), {})
  await fresh.state.keys.set({ session: { sample: Buffer.from('second') } })
  const restored = createAuth(store, baileys, 1)
  assert.equal((await restored.state.keys.get('session', ['sample'])).sample.toString(), 'second')
  assert.equal((await original.state.keys.get('session', ['sample'])).sample.toString(), 'first')
  assert.throws(() => createAuth(store, baileys, 'untrusted'))
})

test('failed batches roll back all key types, IDs remain data and objects are isolated', async (t) => {
  const storage = database(t)
  const { keys } = createAuth(storage, baileys).state
  const id = "a' OR 1=1 --"
  const entry = { [id]: Buffer.from([1]), ['__proto__']: Buffer.from([2]) }
  await keys.set({ session: entry })
  const circular = {}
  circular.self = circular
  await assert.rejects(keys.set({ session: { [id]: null }, 'pre-key': { a: circular } }))
  assert.deepEqual(await keys.get('session', [id, '__proto__']), entry)
  assert.deepEqual(await createAuth(database(t), baileys).state.keys.get('session', [id]), {})
})

test('queue and account binding survive restart, acknowledged text and extra fields are excluded', async (t) => {
  const storage = database(t)
  const now = Date.now()
  const queue = new CloudOutbox(storage, number)
  queue.add({ ...item, quotedMessage: 'ignored' })
  queue.add(item)
  assert.equal(queue.count, 1)
  assert.equal(storage.sql.exec('SELECT body FROM wa_outbox').one().body.includes('ignored'), false)
  await queue.flush(async () => ({ code: 429, retryMs: 60000 }), now)
  queue.close()
  assert.throws(() => new CloudOutbox(storage, '12025550147'), /Account changed/)
  const resumed = new CloudOutbox(storage, number)
  assert.equal(resumed.delivery, 'limited')
  await resumed.flush(() => assert.fail('Must honor Retry-After across evictions'), now + 59000)
  await resumed.flush(async () => ({ code: 503 }), now + 60000)
  assert.equal(resumed.resume, now + 64000)
  const fresh = new CloudOutbox(storage, number)
  assert.equal(fresh.delivery, 'retrying')
  await fresh.flush(async (payload) => {
    assert.deepEqual(payload, item)
    return { code: 201 }
  }, now + 64000)
  const copy = new CloudOutbox(storage, number)
  copy.add(item)
  assert.equal(copy.count, 0)
  assert.equal(storage.sql.exec('SELECT body FROM wa_outbox').one().body, null)
  copy.expire(now + 31 * 86400000)
  assert.equal(storage.sql.exec('SELECT count(*) AS n FROM wa_outbox').one().n, 0)
})

test('one outstanding send at a time, replay-safe after failure, rejection and credential pause', async (t) => {
  const queue = new CloudOutbox(database(t), number)
  const second = { ...item, id: 'b'.repeat(64) }
  queue.add(item)
  const pending = Promise.withResolvers()
  const send = queue.flush(() => pending.promise)
  queue.add(second)
  await queue.flush(() => assert.fail('Duplicate delivery'))
  pending.resolve({ code: 400 })
  await send
  assert.equal(queue.delivery, 'rejected')
  assert.equal(queue.count, 1)
  await assert.rejects(
    queue.flush(async () => {
      throw Error('Connection dropped')
    }),
  )
  assert.equal(queue.busy, false)
  await queue.flush(async (payload) => {
    assert.deepEqual(payload, second)
    return { code: 401 }
  })
  assert.equal(queue.delivery, 'paused')
  await queue.flush(() => assert.fail('Unauthorized attempts must stop'))
  assert.equal(queue.count, 1)
})

test('queue stays bounded even on duplicate deliveries and retains pending work', (t) => {
  const queue = new CloudOutbox(database(t), number)
  for (let i = 0; i < 1000; i++) assert.equal(queue.add({ ...item, id: String(i) }), true)
  assert.equal(queue.add({ ...item, id: '0' }), true)
  assert.equal(queue.add(item), false)
  queue.expire(Date.now() + 31 * 86400000)
  assert.equal(queue.count, 1000)
})

test('new eligible messages get one fixed thank-you only after a durable inbox receipt', async (t) => {
  let now = Math.floor(Date.now() / 1000) * 1000
  const clock = () => now
  const db = database(t)
  const queue = new CloudOutbox(db, number)
  const user = { id: number + ':1@s.whatsapp.net', lid: '888888:1@lid' }
  const ev = new EventEmitter(),
    ws = new EventEmitter()
  const calls = [],
    posts = []
  let saved = false,
    synced = false
  db.sync = async () => {
    synced = true
  }
  const auth = { state: { creds: { me: user } }, close() {} }
  const conn = {
    ev,
    ws,
    user,
    connect: async () => {},
    destroy: async () => {},
    sendMessage: async (jid, body, { messageId }) => {
      calls.push({ jid, body, saved, synced, pending: queue.count })
      ws.emit('CB:ack,class:message', { attrs: { id: 'unrelated', error: 'other' } })
      ws.emit('CB:ack,class:message', { attrs: { id: messageId } })
    },
  }
  let attempts = 0
  const app = session({
    number,
    queue,
    auth,
    socket: () => conn,
    thank: sendThanks,
    clock,
    send: async (body, status) => {
      if (status) return { code: 200 }
      posts.push(body)
      if (!attempts++) return { code: 503 }
      saved = true
      return post('g'.repeat(44), body, false, async () => Response.json({ ok: true }))
    },
  })
  app.start()
  t.after(() => app.stop())
  const emit = (
    id,
    remoteJid = '123456789@lid',
    text = 'Heard Often: The import failed',
    fromMe = false,
    type = 'notify',
  ) =>
    ev.emit('messages.upsert', {
      type,
      messages: [
        { key: { remoteJid, fromMe, id }, messageTimestamp: clock() / 1000, message: { conversation: text } },
      ],
    })
  ev.emit('connection.update', { connection: 'open' })
  emit('old', '123456789@lid', undefined, false, 'append')
  emit('group', '123456789@g.us')
  emit('self', user.id)
  emit('sent', undefined, undefined, true)
  emit('private', undefined, 'This is a different conversation')
  emit('reply', undefined, thankYou)
  assert.equal(queue.count, 0)
  emit('eligible')
  emit('eligible')
  await app.tick()
  assert.equal(queue.count, 1)
  assert.equal(calls.length, 0)
  now += 2000
  await app.tick()
  assert.ok(posts.every((body) => !('chat' in body) && !JSON.stringify(body).includes('@lid')))
  assert.deepEqual(calls, [
    { jid: '123456789@lid', body: { text: thankYou }, saved: true, synced: true, pending: 0 },
  ])
  assert.equal(queue.lastThanks.status, 'accepted')
  assert.equal(ws.listenerCount('CB:ack,class:message'), 0)
  emit('eligible')
  await app.tick()
  assert.equal(calls.length, 1)
  const again = new CloudOutbox(db, number)
  again.add(posts[0], '123456789@lid')
  assert.equal(again.count, 0)
  assert.equal(again.lastThanks.status, 'accepted')
  emit('second', '12025550146:3@s.whatsapp.net')
  await app.tick()
  assert.equal(calls[1].jid, '12025550146@s.whatsapp.net')
})

test('the receipt gate rejects a 200 parked page and invalid success responses', async () => {
  for (const r of [
    new Response('<html>parked</html>'),
    Response.redirect('https://example.org/untrusted', 307),
    Response.json({ ok: false }),
    Response.json({}),
    new Response('malformed', { headers: { 'Content-Type': 'application/json' } }),
  ]) {
    const { code } = await post('g'.repeat(44), item, false, async () => r)
    assert.equal(code, 0)
  }
})

test('old and rejected reports never trigger messages. An ambiguous send is never retried', async (t) => {
  const db = database(t),
    queue = new CloudOutbox(db, number)
  const chat = '12025550146@s.whatsapp.net'
  let sends = 0
  const thank = async () => {
    sends++
    throw Error('ambiguous')
  }
  const added = async (id, code, recipient) => {
    queue.add({ ...item, id }, recipient)
    await queue.flush(async () => ({ code }), Date.now(), thank)
  }
  await added('before-rollout', 200)
  await added('invalid', 400, chat)
  assert.equal(sends, 0)
  await added('new', 200, chat)
  assert.equal(queue.lastThanks.status, 'failed')
  assert.equal(queue.count, 0)
  await added('new', 200, chat)
  assert.equal(sends, 1)
  assert.equal(queue.delivery, 'ready')
})

test('no duplicate send after server rejection or missing acknowledgement', async () => {
  const conn = { ev: new EventEmitter(), ws: new EventEmitter(), user: { id: number + '@s.whatsapp.net' } }
  let sends = 0
  conn.sendMessage = async (jid, body, { messageId }) => {
    if (++sends === 1) conn.ws.emit('CB:ack,class:message', { attrs: { id: messageId, error: 'rejected' } })
  }
  assert.equal(await sendThanks(conn, '12025550146@s.whatsapp.net', 20), 'failed')
  assert.equal(await sendThanks(conn, '12025550146@s.whatsapp.net', 20), 'unconfirmed')
  assert.equal(sends, 2)
  assert.equal(conn.ev.listenerCount('connection.update'), 0)
  assert.equal(conn.ws.listenerCount('CB:ack,class:message'), 0)
})
