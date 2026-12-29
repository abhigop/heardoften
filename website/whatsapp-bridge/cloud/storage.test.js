import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { BufferJSON, initAuthCreds, proto } from 'baileys'
import { CloudOutbox, createAuth } from './storage.js'

const baileys = { BufferJSON, initAuthCreds, proto }
const number = '12025550145'
const item = { id: 'a'.repeat(64), message: 'Add a team filter', contact: '+12025550146', author: 'Example' }

// A fresh object handles each test. Replacing the adapter keeps the same database
// but discards all in-memory state, as on Durable Object eviction.
function database(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  return {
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
