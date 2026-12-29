import { createServer } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { once } from 'node:events'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import qrCode from 'qrcode-generator'

export const port = 47842

export function renderCode(text) {
  const qr = qrCode(0, 'M')
  qr.addData(text)
  qr.make()
  return qr.createDataURL(6)
}

const page = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Heard Often · Link WhatsApp</title>
<style nonce="NONCE">
* {box-sizing:border-box}
body {background:#f5f4ed;margin:0;color:#162f2a;font:17px/1.5 system-ui,sans-serif}
main {width:min(94%,560px);margin:5vh auto;padding:clamp(18px,5vw,38px);border:1px solid #d3d8cd;border-radius:16px;background:white}
b {color:#137357} h1 {font-size:28px;line-height:1.2;letter-spacing:-.03em}
img {display:block;margin:auto;width:min(100%,380px);image-rendering:pixelated}
button {border:0;border-radius:9px;background:#126346;color:white;font:inherit;font-weight:600;padding:.65em 1em;cursor:pointer}
button:disabled {opacity:.6}
[hidden] {display:none} small {display:block;color:#50665e;margin-top:18px} footer {margin-top:20px;border-top:1px solid #d3d8cd;padding-top:16px}
</style></head>
<body><main><b>Heard Often · WhatsApp</b>
<h1 id="title">Checking the bridge…</h1>
<p id="guide" aria-live="polite">Open pair.html from the private session directory.</p>
<img id="qr" hidden alt="WhatsApp device pairing code">
<button id="renew" hidden type="button">Get a new code</button>
<p id="delivery" aria-live="polite"></p>
<footer>Only new direct text messages starting with <b>Heard Often:</b> can enter the inbox.</footer>
<small>This unofficial linked device can receive other chats locally. Use a dedicated number. Keep this screen private. Close this tab after linking and leave the bridge running.</small>
</main><script nonce="NONCE">
const key = location.hash.slice(1)
history.replaceState(null,'','/')
const title = document.getElementById('title')
const guide = document.getElementById('guide')
const image = document.getElementById('qr')
const delivery = document.getElementById('delivery')
const renew = document.getElementById('renew')
renew.onclick = async () => {
  if (!key || renew.disabled) return
  renew.disabled = true
  try {
    const response = await fetch('/renew', {method:'POST',headers:{Authorization:'Bearer '+key},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)})
    if(!response.ok) throw Error()
    renew.hidden = true
    guide.textContent = 'Requesting a fresh code from WhatsApp…'
  } catch {
    guide.textContent = 'Could not start pairing. Check the bridge and try again.'
  } finally { renew.disabled = false }
}
const states = {
  expired: ['Your code expired','When your phone is ready, get a fresh QR code to link WhatsApp.'],
  connecting: ['Connecting…','Waiting for WhatsApp.'],
  pairing: ['Link your phone','In WhatsApp on the configured phone, open Linked devices and choose Link a device. Scan this code. It refreshes automatically.'],
  linked: ['WhatsApp is linked','The configured account matches. You can close this tab.'],
  reconnecting: ['Reconnecting…','WhatsApp is offline. The bridge will try again automatically.'],
  limited: ['WhatsApp rate limit','The connection is paused. The bridge will retry after a cooldown.'],
  mismatch: ['Wrong WhatsApp account','Feedback collection is paused. Unlink this device on the phone and restart using the correct account and a fresh private folder.'],
  paused: ['Connection paused','Check Linked devices and any conflicting sessions. Restart with a fresh private folder if WhatsApp signed out.'],
  full: ['Local queue is full','Collection has stopped. Restore delivery to Heard Often and restart the bridge.'],
  failed: ['Connection stopped','Check access to the private directory and restart the bridge.']
}
const labels = {ready:'',retrying:'Delivery will retry automatically.',limited:'Inbox rate limit. Delivery will retry automatically.',paused:'Delivery paused. Check the token and endpoint, then restart.',rejected:'The inbox rejected a submission.',offline:'The inbox status check failed.'}
function hideCode() {
  image.hidden = true
  image.removeAttribute('src')
}
async function refresh() {
  if(!key) { title.textContent = 'Open your private link'; return }
  try {
    const response = await fetch('/state', {headers:{Authorization:'Bearer '+key}, cache:'no-store',redirect:'error',signal:AbortSignal.timeout(4000)})
    if(response.status === 403) {
      hideCode()
      title.textContent = 'Open your private link'
      guide.textContent = 'Reopen pair.html from the current session directory.'
      delivery.textContent = ''
      return
    }
    if (!response.ok) throw Error()
    const data = await response.json()
    renew.hidden = data.state !== 'expired'
    const [heading,hint] = states[data.state] || states.failed
    title.textContent = heading
    guide.textContent = hint
    if (data.state === 'pairing' && data.qr) {
      if(image.getAttribute('src') !== data.qr) image.src = data.qr
      image.hidden = false
    } else hideCode()
    delivery.textContent = (labels[data.delivery] || '') + (data.queued ? ' Pending delivery · '+data.queued : '')
  } catch {
    hideCode()
    title.textContent = 'Bridge unavailable'
    guide.textContent = 'Check that the local bridge is running.'
    delivery.textContent = ''
  }
  setTimeout(refresh,2000)
}
refresh()
</script></body></html>`

export async function listen(snapshot, listenPort = port, renew = async () => false) {
  const key = randomBytes(32).toString('base64url')
  const auth = Buffer.from('Bearer ' + key)
  const server = createServer((req, res) => {
    const host = '127.0.0.1:' + server.address().port
    const nonce = randomBytes(18).toString('base64')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; connect-src 'self'; img-src data:; script-src 'nonce-" +
        nonce +
        "'; style-src 'nonce-" +
        nonce +
        "'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    )
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    const deny = () => res.writeHead(403).end()
    const origin = req.headers.origin
    const site = req.headers['sec-fetch-site']
    const renewRequest = req.method === 'POST' && req.url === '/renew' && origin === 'http://' + host
    if (
      (!renewRequest && req.method !== 'GET') ||
      req.headers.host !== host ||
      (origin && origin !== 'http://' + host)
    )
      return deny()
    if (req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      return res.end(page.replaceAll('NONCE', nonce))
    }
    if (site && site !== 'same-origin' && site !== 'none') return deny()
    res.setHeader('Content-Type', 'application/json')
    if (req.url === '/health') return res.end(JSON.stringify({ state: snapshot().state }))
    const received = Buffer.from(req.headers.authorization || '')
    if (
      (!renewRequest && req.url !== '/state') ||
      received.length !== auth.length ||
      !timingSafeEqual(received, auth)
    )
      return deny()
    if (renewRequest) {
      if (snapshot().state !== 'expired') return res.writeHead(409).end()
      return renew()
        .then((ok) => res.writeHead(ok ? 204 : 409).end())
        .catch(() => res.writeHead(503).end())
    }
    return res.end(JSON.stringify(snapshot()))
  })
  server.listen(listenPort, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port + '/'
  return {
    server,
    launch(dir) {
      // A fragment stays off the wire. The receiving page clears it immediately.
      writeFileSync(
        join(dir, 'pair.html'),
        '<!doctype html><meta name="referrer" content="no-referrer">' +
          '<title>Link WhatsApp</title><script>location.replace("' +
          url +
          '#' +
          key +
          '")</script>',
        { mode: 0o600 },
      )
    },
  }
}
