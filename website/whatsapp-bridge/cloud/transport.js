// A small ws-compatible transport over the standard Worker WebSocket upgrade.
// Only the stock WhatsApp endpoint is used. Never follow a redirect with headers.
import { EventEmitter } from 'node:events'
import { Buffer } from 'node:buffer'

export default class WorkerSocket extends EventEmitter {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSING = 2
  static CLOSED = 3
  readyState = WorkerSocket.CONNECTING

  constructor(input, options) {
    super()
    const url = new URL(input.href ?? input)
    if (
      url.origin !== 'wss://web.whatsapp.com' ||
      url.pathname !== '/ws/chat' ||
      url.username ||
      url.password
    )
      throw Error('Unexpected WhatsApp destination')
    url.protocol = 'https:'
    this.controller = new AbortController()
    this.open(url, options)
  }

  async open(url, options) {
    const timer = setTimeout(() => this.controller.abort(), options.handshakeTimeout || 20000)
    try {
      const res = await fetch(url, {
        headers: { Upgrade: 'websocket', Origin: 'https://web.whatsapp.com' },
        redirect: 'manual',
        signal: this.controller.signal,
      })
      const stream = res.webSocket
      if (!stream || res.status !== 101) {
        await res.body?.cancel()
        return this.finish(res.status)
      }
      this.socket = stream
      stream.binaryType = 'arraybuffer'
      stream.addEventListener('message', (event) => {
        if (this.readyState === WorkerSocket.OPEN) this.emit('message', Buffer.from(event.data), true)
      })
      stream.addEventListener('close', (event) => {
        // Older compatibility dates require the receiving side to acknowledge close.
        if (stream.readyState === WorkerSocket.CLOSING) {
          try {
            stream.close()
          } catch {}
        }
        this.finish(event.code)
      })
      stream.addEventListener('error', () => this.finish(1006))
      stream.accept()
      if (this.readyState !== WorkerSocket.CONNECTING) {
        stream.close()
        return
      }
      this.readyState = WorkerSocket.OPEN
      this.emit('open')
    } catch {
      this.finish(1006)
    } finally {
      clearTimeout(timer)
    }
  }

  send(bytes, done) {
    try {
      if (this.readyState !== WorkerSocket.OPEN) throw Error('Socket unavailable')
      this.socket.send(bytes)
    } catch (error) {
      done?.(error)
      return
    }
    done?.()
  }
  finish(code) {
    if (this.readyState === WorkerSocket.CLOSED) return
    this.readyState = WorkerSocket.CLOSED
    this.emit('close', code, Buffer.alloc(0))
  }
  close() {
    if (this.readyState >= WorkerSocket.CLOSING) return
    this.readyState = WorkerSocket.CLOSING
    if (!this.socket) this.controller.abort()
    try {
      this.socket?.close(1000)
    } catch {}
    this.finish(1000)
  }
}
