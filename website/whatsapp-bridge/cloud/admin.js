// The admin origin is independent of the website and its inbox credentials.
// The token lives only in the closure of this tab and never enters a request URL.
export function adminPage() {
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18))))
  return new Response(page.replaceAll('NONCE', nonce), {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'private, no-store, no-transform',
      'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
    },
  })
}

const page = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>WhatsApp listener · Heard Often</title>
<link rel="icon" href="data:,">
<style nonce="NONCE">
:root {font:16px/1.5 system-ui,sans-serif;color:#191834;background:#f8f9fd;--line:#dcdfea;--muted:#52586f;--accent:#5634c1}
* {box-sizing:border-box}
[hidden] {display:none!important}
body,h1,h2,p,dd,dl {margin:0}
header, .brand, .actions, .row {display:flex;align-items:center;gap:12px;flex-wrap:wrap}
header {justify-content:space-between;background:white;border-bottom:1px solid var(--line);padding:12px 5vw;min-height:68px}
.brand {font-size:21px;font-weight:700;letter-spacing:-.055em;gap:8px}
main {margin:clamp(24px,6vh,72px) auto;padding:0 16px 40px;max-width:730px}
article {border:1px solid var(--line);padding:clamp(20px,4vw,36px);border-radius:18px;box-shadow:0 8px 30px #23213f08;background:white}
#gate {max-width:470px;margin:auto}
h1,h2 {line-height:1.15;letter-spacing:-.045em;font-weight:680}
h1 {font-size:clamp(27px,5vw,34px);margin:14px 0 10px}
h2 {font-size:19px}
h1:focus {outline:none}
p,small,dt,aside {color:var(--muted)}
.badge {display:inline-block;font-size:13px;font-weight:650;border-radius:7px;padding:5px 10px;color:var(--accent);background:#f2efff}
.badge[data-state=linked] {background:#dff8ed;color:#14563f}
form, .actions, dl, #pair {margin-top:24px}
button, input {font:inherit;border:1px solid #b6bbcf;min-height:44px;padding:9px 16px;border-radius:8px;background:white;color:inherit}
button {font-weight:600;cursor:pointer;font-size:15px}
button:hover {background:#f5f4fc}
button:disabled {opacity:.62;cursor:wait}
.primary {background:var(--accent);color:white;border-color:var(--accent)}
.primary:hover {background:#4321a5}
:focus-visible {outline:3px solid #8565ec;outline-offset:3px}
label {display:block;font-weight:600;font-size:15px}
input, #unlock {display:block;width:100%;margin-top:8px}
small {display:block;margin-top:8px;font-size:14px}
#unlock {margin-top:20px}
[role=alert]:not(:empty) {margin-top:14px;color:#9c2315}
#pair {display:grid;grid-template-columns:minmax(0,1fr) minmax(0,.9fr);gap:20px;align-items:center;border-top:1px solid var(--line);padding-top:16px}
#qr {width:100%;max-width:320px;display:block;image-rendering:pixelated;justify-self:center}
ol {padding-left:20px;margin:12px 0 0}
li + li {margin-top:7px}
dl {display:grid;grid-template-columns:1fr 1fr;gap:16px 20px;border-top:1px solid var(--line);padding-top:20px}
dd {font-weight:600;overflow-wrap:anywhere}
dt {font-size:14px}
#notice {margin-top:12px}
aside {font-size:14px;padding:20px 4px}
aside p + p {margin-top:10px}
strong {color:#191834}
@media(max-width:600px){#pair,dl {grid-template-columns:1fr} #pair {gap:8px} header {padding:12px 16px} .brand {font-size:19px} .actions button {width:100%}}
</style>
</head>
<body>
<header>
  <div class="brand"><svg width="30" height="30" viewBox="0 0 40 40" fill="none" stroke-width="5.6" stroke-linecap="round" aria-hidden="true"><path d="M4 21v5M12 12v19M20 5v30M28 9v19M36 14v5" stroke="#7351e7"/></svg>Heard Often</div>
  <button id="lock" hidden>Sign out</button>
</header>
<main>
  <article id="gate">
    <span class="badge">Operator access</span>
    <h1>WhatsApp listener</h1>
    <p>Sign in to link a phone or check the connection to your Heard Often inbox.</p>
    <form id="login" autocomplete="off" method="post">
      <label for="key">Listener admin key</label>
      <input type="password" id="key" autocomplete="off" required maxlength="160" spellcheck="false" autocapitalize="off" aria-describedby="hint">
      <small id="hint">Use the dedicated listener key. Your feedback inbox has a separate key.</small>
      <button id="unlock" class="primary" disabled>Sign in</button>
      <p role="alert" id="error"></p>
    </form>
    <noscript>Enable JavaScript to sign in.</noscript>
  </article>
  <article hidden id="panel">
    <div class="row"><span class="badge" id="status"></span><small>WhatsApp · Cloudflare</small></div>
    <h1 id="title" tabindex="-1" aria-live="polite"></h1>
    <p id="guide"></p>
    <div id="pair" hidden>
      <img id="qr" alt="Private WhatsApp device pairing code">
      <div>
        <h2>On your phone</h2>
        <ol>
          <li>Open WhatsApp on the feedback number.</li>
          <li>Go to <strong>Linked devices</strong> and choose <strong>Link a device</strong>.</li>
          <li>Scan this code and wait for confirmation.</li>
        </ol>
      </div>
    </div>
    <dl id="stats">
      <div><dt>Inbox delivery</dt><dd id="delivery"></dd></div>
      <div><dt>Waiting to send</dt><dd id="queued"></dd></div>
      <div><dt>Connected since</dt><dd id="since"></dd></div>
      <div><dt>Last inbox check</dt><dd id="heartbeat"></dd></div>
      <div><dt>Automatic thank-you</dt><dd id="autoThanks"></dd></div>
      <div><dt>Last thank-you</dt><dd id="lastThanks"></dd></div>
    </dl>
    <small id="notice" role="status"></small>
    <div class="actions">
      <button id="start" class="primary" hidden>Start listener</button>
      <button id="stop" hidden>Stop listener</button>
      <button id="refresh">Refresh status</button>
    </div>
    <small id="detail"></small>
    <p id="problem" role="alert"></p>
  </article>
  <aside id="privacy" hidden>
    <p><strong>Give feedback from a different number.</strong> Send a new direct text beginning with <strong>Heard Often:</strong> and at least five characters of feedback. Groups, media, outgoing messages and history are excluded.</p>
    <p><strong>Keep the code private.</strong> This unofficial linked device has account access and may receive other chats on Cloudflare. Use a dedicated number. WhatsApp may restrict the account. To revoke access, remove the device in WhatsApp under Linked devices.</p>
  </aside>
</main>
<script nonce="NONCE">
(() => {
  function readLink() {
    const token = location.hash.slice(1).replace(/^(token|key)=/, '')
    if (location.hash || location.search) history.replaceState(null, '', '/')
    if (token && !session) unlock(token)
  }
  const el = id => document.getElementById(id)
  const gate = el('gate'), panel = el('panel'), key = el('key'), image = el('qr')
  const states = {
    idle: ['Ready', 'Link your WhatsApp account', 'Review the access this device needs, then start the listener to get a private QR code.'],
    connecting: ['Connecting', 'Connecting to WhatsApp…', 'Keep this page open while the listener connects.'],
    pairing: ['Pairing', 'Link your phone', 'The QR code refreshes automatically. Never share a screenshot of this page.'],
    linked: ['Connected', 'WhatsApp is linked', 'The listener runs on Cloudflare. You can close this page and turn off your laptop.'],
    expired: ['Expired', 'Your code expired', 'Get a fresh QR code when your phone is ready.'],
    paused: ['Paused', 'Connection paused', 'Check Linked devices on your phone for conflicting sessions. Stop the listener before restarting it.'],
    reconnecting: ['Reconnecting', 'Reconnecting to WhatsApp…', 'The listener will try again. It may miss texts while disconnected.'],
    mismatch: ['Paused', 'Wrong phone number', 'Remove this device in WhatsApp and check the configured number before restarting.'],
    failed: ['Unavailable', 'Listener needs attention', 'Check the listener configuration on Cloudflare before restarting.'],
    full: ['Paused', 'Delivery queue is full', 'Restore access to your Heard Often inbox before restarting the listener.'],
    limited: ['Rate limited', 'Waiting for WhatsApp', 'The listener will try again after a cooldown.'],
    stopped: ['Stopped', 'Listener stopped', 'Start again to resume collecting new messages. You may need to scan a fresh code.'],
    'signed-out': ['Signed out', 'WhatsApp signed out', 'Start the listener to link the configured phone again.'],
  }
  const deliveries = {ready:'Ready',retrying:'Retrying',offline:'Inbox unavailable',paused:'Delivery paused',limited:'Rate limited',rejected:'Submission rejected'}
  const notice = {paused:'Check the inbox endpoint and delivery token before restarting.',offline:'Check the feedback inbox connection.',limited:'Inbox delivery will retry automatically.',retrying:'Pending feedback will retry automatically.',rejected:'Check your feedback form and inbox configuration.'}
  const startable = new Set(['idle','expired','stopped','signed-out'])
  let session, timer, busy = false, current = ''
  function clearCode() {
    el('pair').hidden = true
    image.removeAttribute('src')
  }
  function discard(message = '') {
    clearTimeout(timer)
    session?.controller.abort()
    session = null
    busy = false
    current = ''
    clearCode()
    for (const id of ['title','guide','delivery','notice','queued','since','heartbeat','status','problem','detail','autoThanks','lastThanks']) el(id).textContent = ''
    el('status').removeAttribute('data-state')
    panel.hidden = el('privacy').hidden = el('lock').hidden = true
    gate.hidden = false
    el('unlock').disabled = key.disabled = false
    key.value = ''
    el('error').textContent = message
  }
  function time(value) {
    const date = new Date(value)
    return Number.isFinite(value) && value > 0 && Number.isFinite(date.getTime()) ? date.toLocaleString() : '—'
  }
  function render(data) {
    if (!data || !Object.hasOwn(states, data.state)) throw Error()
    const [label, heading, help] = states[data.state]
    const fresh = panel.hidden
    const valid = typeof data.qr === 'string' && data.qr.length <= 1000000 && /^data:image\/gif;base64,[A-Za-z0-9+/]+=*$/.test(data.qr)
    if (data.state === 'pairing' && valid && !document.hidden) {
      if (image.getAttribute('src') !== data.qr) image.src = data.qr
      el('pair').hidden = false
    } else clearCode()
    el('status').textContent = label
    el('status').dataset.state = data.state
    if (current !== data.state) el('title').textContent = heading
    current = data.state
    el('guide').textContent = current === 'pairing' && !valid ? 'Waiting for a fresh QR code…' : help
    el('stats').hidden = current === 'pairing'
    el('delivery').textContent = Object.hasOwn(deliveries, data.delivery) ? deliveries[data.delivery] : '—'
    el('queued').textContent = Number.isInteger(data.queued) && data.queued >= 0 ? String(data.queued) : '—'
    el('since').textContent = time(data.connectedAt)
    el('heartbeat').textContent = time(data.heartbeatAt)
    el('autoThanks').textContent = data.autoThanks ? 'On · after inbox save' : 'Off'
    const results = { accepted:'Accepted by WhatsApp', failed:'Failed', skipped:'Skipped', unconfirmed:'Not confirmed' }
    el('lastThanks').textContent = Object.hasOwn(results, data.lastThanks?.status)
      ? results[data.lastThanks.status] + ' · ' + time(data.lastThanks.stamp) : '—'
    const note = Object.hasOwn(notice, data.delivery) ? notice[data.delivery] : ''
    const code = Number.isInteger(data.code) && data.code > 0 && current !== 'linked' ? 'Connection code ' + data.code : ''
    const summary = [note, code].filter(Boolean).join(' ')
    if (summary !== el('notice').textContent) el('notice').textContent = summary
    el('start').hidden = !startable.has(current)
    el('start').textContent = current === 'expired' ? 'Get a new code' : 'Start listener'
    el('stop').hidden = startable.has(current)
    el('detail').textContent = startable.has(current) ? 'Signing out of this page clears your admin key from memory.' : 'Signing out leaves the listener running. Stopping it pauses collection and keeps the phone linked.'
    gate.hidden = true
    panel.hidden = el('privacy').hidden = el('lock').hidden = false
    if (fresh) el('title').focus()
  }
  async function request(active, action) {
    const response = await fetch('/' + action, {
      method: action === 'state' ? 'GET' : 'POST',
      mode: 'same-origin', credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'same-origin',
      headers: { Authorization: 'Bearer ' + active.token },
      signal: AbortSignal.any([active.controller.signal, AbortSignal.timeout(12000)])
    })
    if (response.status === 401 || response.status === 403) {
      if (active === session) discard('Access denied. Check your listener admin key.')
      throw Error()
    }
    if (!response.ok) throw Error()
    return response.json()
  }
  async function refresh(action = 'state') {
    if (!session || busy) return
    clearTimeout(timer)
    const active = session
    busy = true
    el('problem').textContent = ''
    el('start').disabled = el('stop').disabled = el('refresh').disabled = true
    if (action !== 'state') clearCode()
    try {
      if (action !== 'state') {
        const result = await request(active, action)
        if (active !== session || result.ok !== true) throw Error()
      }
      const data = await request(active, 'state')
      if (active === session) render(data)
    } catch {
      if (active !== session) return
      if (panel.hidden) return discard('Could not reach the listener. Check your connection and try again.')
      clearCode()
      current = ''
      el('status').textContent = 'Status unknown'
      el('status').removeAttribute('data-state')
      el('title').textContent = 'Checking the connection…'
      el('guide').textContent = 'Refresh to confirm the current state before taking further action.'
      el('problem').textContent = 'Could not confirm listener status. Retrying automatically.'
      el('stats').hidden = el('start').hidden = el('stop').hidden = true
      el('notice').textContent = el('detail').textContent = ''
    } finally {
      if (active === session) {
        busy = false
        el('start').disabled = el('stop').disabled = el('refresh').disabled = false
        if (!document.hidden) {
          const fast = ['connecting','pairing','reconnecting'].includes(current)
          timer = setTimeout(() => refresh(), fast ? 2000 : current ? 20000 : 5000)
        }
      }
    }
  }
  function unlock(value) {
    key.value = ''
    if (session) return
    if (!/^[A-Za-z0-9_-]{32,160}$/.test(value)) return discard('Check your listener admin key.')
    el('error').textContent = ''
    el('unlock').disabled = key.disabled = true
    session = { token: value, controller: new AbortController() }
    refresh()
  }
  el('login').onsubmit = event => { event.preventDefault(); unlock(key.value.trim()) }
  el('start').onclick = () => refresh('start')
  el('stop').onclick = () => refresh('stop')
  el('refresh').onclick = () => refresh()
  el('lock').onclick = () => { discard(); key.focus() }
  addEventListener('pagehide', () => discard())
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { clearTimeout(timer); clearCode() }
    else refresh()
  })
  el('unlock').disabled = false
  addEventListener('hashchange', readLink)
  readLink()
})()
</script>
</body>
</html>`
