import { generateMessageIDV2 } from 'baileys'

export const thankYou =
  'Thanks for taking the time to share your feedback about Heard Often! We’ve received your message. 😊'

// Only the internal, post-save callback can invoke this. No public send endpoint.
// A WhatsApp server acknowledgement is not proof that the recipient read it.
export async function sendThanks(conn, chat, timeout = 20000) {
  const messageId = generateMessageIDV2(conn.user.id)
  const event = 'CB:ack,class:message'
  return new Promise((resolve) => {
    let settled = false
    function finish(status) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      conn.ws.off(event, onAck)
      conn.ev.off('connection.update', onConnection)
      resolve(status)
    }
    function onAck(node) {
      if (node?.attrs?.id !== messageId) return
      finish(node.attrs.error ? 'failed' : 'accepted')
    }
    function onConnection(update) {
      if (update.connection === 'close') finish('unconfirmed')
    }
    const timer = setTimeout(() => finish('unconfirmed'), timeout)
    conn.ws.on(event, onAck)
    conn.ev.on('connection.update', onConnection)
    try {
      conn.sendMessage(chat, { text: thankYou }, { messageId }).catch(() => finish('failed'))
    } catch {
      finish('failed')
    }
  })
}
