// Requires root dev dependencies, the local bridge dependencies and Chrome.
// All requests remain on a temporary loopback server. No real device or credentials.
import { strict as assert } from 'node:assert'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { chromium } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import qrCode from 'qrcode-generator'
import { adminPage } from './admin.js'

const key = randomBytes(32).toString('base64url')
const fixture = qrCode(0, 'M')
fixture.addData('Heard Often simulated device only')
fixture.make()
const gif = fixture.createDataURL(6)
const model = {
  state: 'idle',
  qr: null,
  queued: 0,
  delivery: 'ready',
  connectedAt: null,
  heartbeatAt: null,
  code: null,
}
const seen = []
let deny = false,
  error = false,
  delay = false,
  leak = false
const server = createServer(async (req, res) => {
  const path = req.url
  if (path.includes(key) || req.headers.referer?.includes(key) || req.headers.cookie?.includes(key))
    leak = true
  if (path === '/') {
    if (req.headers.authorization) leak = true
    const response = adminPage()
    res.writeHead(200, Object.fromEntries(response.headers))
    return res.end(await response.text())
  }
  if (!['/state', '/start', '/stop'].includes(path)) return res.writeHead(404).end()
  seen.push({ path, method: req.method, origin: req.headers.origin })
  const reply = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(body))
  }
  if (deny || req.headers.authorization !== 'Bearer ' + key) return reply(401, { error: 'Denied' })
  if (error) return reply(503, { error: 'Unavailable' })
  if (path === '/state') {
    if (delay) await new Promise((resolve) => setTimeout(resolve, 350))
    return reply(200, model)
  }
  if (req.method !== 'POST' || req.headers.origin !== origin) return reply(403, { error: 'Origin required' })
  Object.assign(model, path === '/start' ? { state: 'pairing', qr: gif } : { state: 'stopped', qr: null })
  reply(200, { ok: true })
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = 'http://127.0.0.1:' + server.address().port
let browser
try {
  browser = await chromium.launch({ channel: 'chrome' })
  const ctx = await browser.newContext()
  const blocked = [],
    failures = []
  await ctx.route('**/*', (route) => {
    if (new URL(route.request().url()).origin !== origin) {
      blocked.push('External request')
      return route.abort()
    }
    return route.continue()
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(6000)
  page.on('pageerror', () => failures.push('runtime'))
  page.on('console', (msg) => {
    if (msg.text().includes(key) || msg.text().includes(gif)) leak = true
    if (/Content Security Policy/i.test(msg.text())) failures.push('CSP')
  })
  const byId = (id) => page.locator('#' + id)
  const click = (id) => byId(id).click()
  const wait = (state) => page.locator('#status[data-state="' + state + '"]').waitFor()
  async function checkLayout() {
    const issues = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze()
    assert.deepEqual(
      issues.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
      [],
    )
    for (const width of [320, 390, 1360]) {
      await page.setViewportSize({ width, height: 860 })
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
    }
  }
  const response = await page.goto(origin)
  const headers = response.headers()
  assert.match(headers['cache-control'], /no-store/)
  assert.match(headers['x-robots-tag'], /noindex/)
  assert.match(headers['content-security-policy'], /script-src 'nonce-/)
  assert.match(headers['content-security-policy'], /frame-ancestors 'none'/)
  assert.notEqual(headers['content-security-policy'], adminPage().headers.get('Content-Security-Policy'))
  assert.equal(await byId('gate').isVisible(), true)
  await checkLayout()
  assert.equal(seen.length, 0)
  await byId('key').fill('unexpected short key')
  await click('unlock')
  assert.equal(seen.length, 0)
  await byId('key').fill('x'.repeat(36))
  await click('unlock')
  await page.getByText(/Access denied/).waitFor()
  assert.equal(await byId('key').inputValue(), '')
  await page.goto(origin + '/#token=' + key)
  await wait('idle')
  assert.equal(page.url(), origin + '/')
  assert.equal((await page.content()).includes(key), false)
  assert.equal(await page.evaluate(() => sessionStorage.length + localStorage.length), 0)
  assert.equal(seen.filter((request) => request.path === '/start').length, 0)
  await click('start')
  await wait('pairing')
  assert.equal(
    seen.filter((r) => r.path === '/start' && r.method === 'POST' && r.origin === origin).length,
    1,
  )
  await page.waitForFunction(() => document.querySelector('#qr').naturalWidth > 0)
  await checkLayout()
  model.qr = 'https://invalid.example/image'
  await click('refresh')
  await page.getByText(/Waiting for a fresh/).waitFor()
  assert.equal(await byId('qr').getAttribute('src'), null)
  model.qr = gif
  model.state = 'linked'
  model.autoThanks = true
  model.lastThanks = { status: 'accepted', stamp: Date.now() }
  model.connectedAt = model.heartbeatAt = Date.now()
  await wait('linked') // automatic poll
  assert.equal(await byId('qr').getAttribute('src'), null)
  assert.notEqual(await byId('heartbeat').innerText(), '—')
  assert.match(await byId('autoThanks').innerText(), /On/)
  assert.match(await byId('lastThanks').innerText(), /Accepted by WhatsApp/)
  await checkLayout()
  Object.assign(model, { delivery: 'retrying', queued: 5, code: 503, state: 'reconnecting' })
  await click('refresh')
  await wait('reconnecting')
  assert.equal(await byId('queued').innerText(), '5')
  assert.match(await byId('notice').innerText(), /503/)
  await click('stop')
  await wait('stopped')
  assert.equal(seen.filter((r) => r.path === '/stop' && r.method === 'POST' && r.origin === origin).length, 1)
  Object.assign(model, { state: 'expired', delivery: 'ready', queued: 0 })
  await click('refresh')
  await wait('expired')
  await page.getByRole('button', { name: 'Get a new code' }).click()
  await wait('pairing')
  error = true
  await click('refresh')
  await page.getByText(/Could not confirm/).waitFor()
  assert.equal(await byId('qr').getAttribute('src'), null)
  assert.equal(await byId('start').isHidden(), true)
  assert.equal(await byId('stop').isHidden(), true)
  error = false
  await click('refresh')
  await wait('pairing')
  delay = true
  await click('refresh')
  await click('lock')
  await page.waitForTimeout(450)
  assert.equal(await byId('gate').isVisible(), true)
  assert.equal(await byId('qr').getAttribute('src'), null)
  delay = false
  await byId('key').fill(key)
  await click('unlock')
  await wait('pairing')
  deny = true
  await click('refresh')
  await page.getByText(/Access denied/).waitFor()
  assert.equal(await byId('qr').getAttribute('src'), null)
  deny = false
  await page.goto('about:blank')
  await page.goto(origin + '/#' + key)
  await wait('pairing')
  assert.equal(page.url(), origin + '/')
  await page.reload()
  await byId('gate').waitFor()
  assert.equal(await byId('key').inputValue(), '')
  assert.equal(leak, false)
  assert.deepEqual(blocked, [])
  assert.deepEqual(failures, [])
  console.log(
    'Chrome listener controls, key isolation, QR renewal, status polling, narrow layouts and accessibility passed.',
  )
} finally {
  await browser?.close()
  server.close()
}
