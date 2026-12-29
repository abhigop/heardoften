import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import WorkerSocket from './transport.js'

test('only opens the configured WhatsApp endpoint, never follows redirects or supplies unrelated credentials', async (t) => {
  let calls = 0
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls++
    assert.equal(url.href, 'https://web.whatsapp.com/ws/chat?ED=test')
    assert.equal(init.redirect, 'manual')
    assert.deepEqual(init.headers, { Upgrade: 'websocket', Origin: 'https://web.whatsapp.com' })
    return new Response(null, { status: 302, headers: { Location: 'https://elsewhere.example' } })
  })
  for (const url of [
    'wss://other.example/ws/chat',
    'wss://user@web.whatsapp.com/ws/chat',
    'ws://web.whatsapp.com/ws/chat',
    'wss://web.whatsapp.com/other',
  ])
    assert.throws(() => new WorkerSocket(url, {}))
  const socket = new WorkerSocket('wss://web.whatsapp.com/ws/chat?ED=test', {
    headers: { Authorization: 'not forwarded' },
  })
  assert.equal((await once(socket, 'close'))[0], 302)
  assert.equal(calls, 1)
})

test('binary messages round trip, close is emitted once and late events are ignored', async (t) => {
  const target = new EventTarget()
  let closed = 0,
    messages = 0,
    sent
  target.accept = () => {
    target.readyState = 1
  }
  target.send = (data) => {
    sent = data
  }
  target.close = () => {
    target.readyState = 3
  }
  t.mock.method(globalThis, 'fetch', async () => ({ status: 101, webSocket: target }))
  const socket = new WorkerSocket('wss://web.whatsapp.com/ws/chat', {})
  await once(socket, 'open')
  assert.equal(target.binaryType, 'arraybuffer')
  const data = Buffer.from([0, 2, 250])
  socket.on('message', (b) => {
    assert.deepEqual(b, data)
    messages++
  })
  socket.on('close', () => {
    closed++
  })
  target.dispatchEvent(new MessageEvent('message', { data: Uint8Array.from(data).buffer }))
  await new Promise((resolve, reject) => socket.send(data, (e) => (e ? reject(e) : resolve())))
  assert.deepEqual(sent, data)
  socket.close()
  target.dispatchEvent(new Event('close'))
  target.dispatchEvent(new MessageEvent('message', { data: new ArrayBuffer(0) }))
  assert.equal(messages, 1)
  assert.equal(closed, 1)
  assert.equal(socket.readyState, 3)
})
