// Run from the repo after npm ci && npm run build. All endpoints, records and tokens are local fixtures.
import { chromium } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import express from 'express'
import { strict as assert } from 'node:assert'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import Papa from 'papaparse'
import { createApp } from '../server/app.js'

const dir = fileURLToPath(new URL('public/', import.meta.url))
const csp = readFileSync(dir + '_headers', 'utf8').match(/Content-Security-Policy: (.+)/)[1]
const token = randomUUID()
const app = express()
const requester = { name: 'Sam Hill', email: 'sam@example.org' }
const createdAt = '2025-12-15T09:45:00.000Z'
const record = (channel, type, message, props = {}) => ({
  id: randomUUID(), reference: 'HO-' + randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase(), status: 'new', channel, type,
  message, contact: '', author: '', url: '', source: channel, createdAt, updatedAt: createdAt, ...props,
})
let data = [
  record('website', 'idea', 'Could you add a quick shortcut from a customer’s timeline to all their open requests?',
    { source: 'demo', author: requester.name, contact: requester.email }),
  record('github', 'bug', 'Selecting “Last week” clears the team filter on my weekly digest.',
    { author: 'Casey', url: 'https://github.com/abhigop/heardoften/issues/12#issuecomment-6', status: 'reviewing' }),
  record('email', 'praise', 'I finally know which teams share the same request. Thanks!',
    { author: 'Taylor', contact: 'taylor@example.org', status: 'closed' }),
  record('whatsapp', 'other', 'Where do I find the CSV template?', { author: 'Jamie Lee', contact: '+12025550101' }),
  record('github', 'idea', '  \t=SUM(1,2)\n"<img src=x onerror=boom()>"', {
    author: '@example', contact: '+12025550123', url: 'https://github.com@not-github.example/x'
  }),
]
const pageSize = 4
let failSave = false
let unauthorized = false
let chatOnly = true
let delayRefresh = false
let delayed = null
let saved = 0
let requests = 0
const errors = []
app.use(express.json())
app.use((req, res, next) => {
  res.set('Content-Security-Policy', csp)
  if (req.url.includes(token)) errors.push('Token leaked to URL')
  if (!req.path.startsWith('/api/inbox')) {
    if (req.headers.authorization) errors.push('Authorization on an asset')
    return next()
  }
  requests++
  if (unauthorized || req.headers.authorization !== 'Bearer ' + token) return res.sendStatus(401)
  res.set('Cache-Control', 'private, no-store')
  next()
})
app.get('/api/inbox/channels', (req, res) => res.json({
  website: true, github: true, email: false, whatsapp: !chatOnly, whatsappChat: true, whatsappLinked: !chatOnly,
}))
app.get('/api/inbox', (req, res) => {
  if (req.query.limit !== '100') return res.sendStatus(400)
  const start = req.query.cursor ? Number(req.query.cursor.slice(3)) : 0
  const end = start + (data.length > 100 ? 100 : pageSize)
  const send = () => res.json({ items: data.slice(start, end), nextCursor: end < data.length ? 'a+/' + end : null })
  if (delayRefresh) delayed = send
  else send()
})
app.patch('/api/inbox/:id', (req, res) => {
  const item = data.find(r => r.id === req.params.id)
  if (!item || Object.keys(req.body).join() !== 'status') return res.sendStatus(400)
  if (failSave) return res.sendStatus(503)
  item.status = req.body.status
  saved++
  return res.json({ ok: true })
})
app.use(express.static(dir))
const site = app.listen(0, '127.0.0.1')
const demo = createApp({ demo: true, autoSync: false, analystEnv: {} })
const server = demo.app.listen(0, '127.0.0.1')
await Promise.all([once(site, 'listening'), once(server, 'listening')])
const origin = 'http://127.0.0.1:' + site.address().port
const base = 'http://127.0.0.1:' + server.address().port
let browser
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  const ctx = await browser.newContext({ viewport: { width: 1370, height: 900 }, locale: 'en-US', reducedMotion: 'reduce' })
  const p = await ctx.newPage()
  p.setDefaultTimeout(6000)
  p.on('pageerror', (e) => errors.push(e.message))
  await ctx.route('**/*', route => {
    const url = route.request().url()
    if (url.startsWith(origin + '/') || url.startsWith(base + '/')) return route.continue()
    errors.push('Unexpected outgoing request')
    return route.abort()
  })
  const btn = (name) => p.getByRole('button', { name, exact: true })
  const id = name => p.locator('#' + name)
  const login = async (secret = token) => {
    await id('token').fill(secret)
    await btn('Open inbox').click()
    await id(secret === token ? 'workspace' : 'login-error').waitFor()
  }
  async function audit(name) {
    const result = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()
    for (const violation of result.violations)
      errors.push([name, violation.id, violation.nodes.map(n => [n.target, n.failureSummary])])
  }
  async function size(width) {
    await p.setViewportSize({ width, height: 900 })
    await p.evaluate(() => document.fonts.ready)
    const [scroll, client] = await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
    assert.equal(scroll, client, 'Viewport width ' + width)
  }
  async function csv(index = 0) {
    const [file] = await Promise.all([p.waitForEvent('download'), p.locator('#files a').nth(index).click()])
    const content = readFileSync(await file.path())
    const result = Papa.parse(content.toString('utf8'), { header: true, skipEmptyLines: 'greedy' })
    assert.deepEqual(result.errors, [])
    return { content, items: result.data }
  }

  await p.goto(origin + '/inbox/')
  assert.match(await p.locator('meta[name=robots]').getAttribute('content'), /noindex/)
  assert.equal(requests, 0)
  await size(320)
  await size(1370)
  await audit('login')
  await login('bad-token')
  assert.match(await id('login-error').innerText(), /Access denied/)
  await login()
  assert.equal(await id('token').inputValue(), '')
  assert.equal(await p.evaluate(() => localStorage.length + sessionStorage.length), 0)
  assert.equal(await p.locator('.row').count(), 4)
  await p.getByText('Chat link only').waitFor()
  for (const width of [320, 375, 390, 580, 768, 860, 861, 1024, 1370]) await size(width)
  await audit('inbox')
  assert.equal(await p.locator('#reader h2').innerText(), requester.name)
  await p.locator('button[data-key=whatsapp]').click()
  assert.match(await id('channel-note').innerText(), /New messages stay there/)
  await p.locator('button[data-key=github]').click()
  assert.equal(await id('channel-note').textContent(), '')
  assert.equal(await p.locator('.row').count(), 1)
  assert.equal(await p.locator('#reader a').getAttribute('href'), data[1].url)
  await btn('Load more').click()
  await btn('Load more').waitFor({ state: 'hidden' })
  assert.equal(await p.locator('.row').count(), 2)
  await p.locator('.row').last().click()
  assert.equal(await p.locator('#reader a, #reader img').count(), 0)
  assert.match(await id('reader').innerText(), /<img src=x/)
  await btn('Export CSV').click()
  await audit('export')
  const first = await csv()
  assert.equal(first.items.length, 2)
  assert.equal(first.items[0].person, undefined)
  assert.ok(first.items[1].text.startsWith("'"))
  assert.equal(first.items[1].url, '')
  assert.equal(first.items[0].externalId, 'heardoften-' + data[1].id)
  await id('include-contacts').check()
  const withContacts = await csv()
  assert.equal(withContacts.items[1].person, "'@example")
  assert.ok(withContacts.items[1].contact.startsWith("'+"))
  await btn('Close export').click()
  await btn('Clear filters').click()
  await id('query').fill(requester.email)
  assert.equal(await p.locator('.row').count(), 1)
  await id('filter-type').selectOption('bug')
  await p.getByText('No matching reports').waitFor()
  await btn('Clear filters').click()
  await size(320)
  await id('filter-status').selectOption('new')
  await p.locator('.row').first().click()
  await btn('Back to reports').waitFor()
  await audit('mobile reading')
  await id('status').selectOption('planned')
  failSave = true
  await btn('Save status').click()
  await id('update-error').waitFor()
  assert.equal(saved, 0)
  failSave = false
  await btn('Save status').click()
  await p.getByText(/marked Planned/).waitFor()
  assert.equal(saved, 1)
  assert.equal(data[0].status, 'planned')
  await p.locator('.row').first().click()
  await btn('Back to reports').click()
  await btn('Clear filters').click()
  await size(1370)
  chatOnly = false
  await btn('Refresh').click()
  await p.getByText('Linked', { exact: true }).waitFor()
  await btn('Sign out').click()
  assert.doesNotMatch(await p.locator('body').textContent(), /Sam Hill|sam@example.org/)
  await login()
  await p.reload()
  await id('gate').waitFor()
  assert.ok(await id('workspace').isHidden())
  await login()
  unauthorized = true
  await btn('Refresh').click()
  await id('login-error').waitFor()
  assert.ok(await id('workspace').isHidden())
  unauthorized = false
  data = []
  await login()
  await p.getByText('Your inbox is ready').waitFor()
  await audit('empty')
  await btn('Sign out').click()
  data = Array.from({ length: 501 }, () => record('website', 'other', 'New report'))
  await login()
  for (let i = 1; i <= 5; i++) await btn('Load more').click()
  await btn('Load more').waitFor({ state: 'hidden' })
  await btn('Export CSV').click()
  assert.equal((await csv(0)).items.length, 500)
  assert.equal((await csv(1)).items.length, 1)
  await btn('Close export').click()
  delayRefresh = true
  const pending = p.waitForRequest(req => req.url().includes('/api/inbox?'))
  await btn('Refresh').click()
  await pending
  await btn('Sign out').click()
  delayed?.()
  await id('gate').waitFor()
  assert.equal(await p.locator('.row').count(), 0)
  console.log('Chrome owner access, request isolation, search, filters, channel health, pagination, status, sign out and safe CSV passed')

  // Confirm the actual workspace importer can consume an exported file and skip repeat IDs.
  await p.goto(base + '/#/feedback')
  for (const expected of ['2 added · 0 duplicates skipped', '0 added · 2 duplicates skipped']) {
    await btn('Feedback actions').click()
    await p.getByText('Import CSV', { exact: true }).first().click()
    await p.locator('input[type=file]').setInputFiles({ name: 'inbox.csv', mimeType: 'text/csv', buffer: first.content })
    await p.getByText('First report').waitFor()
    await p.locator('dialog').getByRole('button', { name: 'Import feedback' }).click()
    await p.getByText(expected).waitFor()
    await btn('Review feedback').click()
  }
  assert.deepEqual(errors, [])
  console.log('Workspace CSV import and deduplication, mobile layout and accessibility checks passed')
} finally {
  await browser?.close()
  server.close()
  site.close()
  server.closeAllConnections()
  site.closeAllConnections()
  demo.close()
}
