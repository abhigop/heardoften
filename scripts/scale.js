// Synthetic capacity check. This script never connects to a live database or remote provider.
import { once } from 'node:events'
import { strict as assert } from 'node:assert'
import { chromium } from '@playwright/test'
import { createApp } from '../server/app.js'
import { readChanges } from '../shared/sync.js'
import { ingest } from '../server/workflow.js'

const size = Number(process.argv[2] || 10000)
assert.ok(Number.isInteger(size) && size >= 1000 && size <= 50000)
const ctx = createApp({ demo: true, autoSync: false })
const space = 'w1',
  s = ctx.store.scope(space)
const srv = ctx.app.listen(0, '127.0.0.1')
await once(srv, 'listening')
const url = 'http://127.0.0.1:' + srv.address().port
const reference = s.list('feedback')
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const origins = Array.from({ length: 500 }, (_, i) => ({
    externalId: 'qa-' + i,
    text: reference[i].text,
    email: reference[i].email,
    company: reference[i].company,
  }))
  const start = performance.now()
  const stored = ingest(ctx.store, space, origins, { origin: 'demo-load', source: 'Fixture' })
  assert.equal(stored.created, origins.length)
  assert.equal(
    ingest(ctx.store, space, origins, { origin: 'demo-load', source: 'Fixture' }).duplicates,
    origins.length,
  )
  console.log('500 real imports + 500 retries took ' + Math.round(performance.now() - start) + 'ms')
  const baseline = s.list('feedback').length
  s.transaction(() => {
    for (let i = baseline; i < size; i++) {
      const item = reference[i % reference.length]
      s.put('feedback', {
        ...item,
        id: 'load-' + i,
        externalId: 'id-' + i,
        person: 'Sample ' + i,
        email: 'contact' + i + '@example.test',
      })
    }
  })
  const total = Math.max(size, baseline)
  const errors = []
  const chrome = await browser.newPage({ viewport: { width: 1366, height: 880 } })
  chrome.on('pageerror', (e) => errors.push(e.message))
  let pages = 0
  chrome.on('response', (r) => {
    if (r.url().includes('/api/workspace?')) pages++
  })
  const uiStart = performance.now()
  await chrome.goto(url)
  await chrome.locator('button[title="View feedback"]').first().waitFor({ timeout: 90000 })
  console.log(
    'Chrome rendered overview with ' +
      total +
      ' reports over ' +
      pages +
      ' workspace pages in ' +
      Math.round(performance.now() - uiStart) +
      'ms',
  )
  await chrome.goto(url + '/#/feedback')
  await chrome
    .getByText(total.toLocaleString('en-US') + ' reports', { exact: true })
    .first()
    .waitFor()
  const snapshots = []
  for (let i = 0; i < 6; i++) {
    const res = await fetch(url + '/api/auth/me')
    const user = (await res.json()).user
    const session = res.headers.get('set-cookie').split(';')[0]
    const read = async (path) => {
      const r = await fetch(url + '/api' + path, { headers: { cookie: session } })
      assert.equal(r.status, 200)
      const body = await r.text()
      assert.ok(body.length < 1500000)
      return JSON.parse(body)
    }
    snapshots.push({ user, read })
  }
  const readStart = performance.now()
  const loaded = await Promise.all(
    snapshots.map(({ user, read }) =>
      readChanges(
        read,
        0,
        user,
        () => true,
        () => {},
      ),
    ),
  )
  console.log(
    'Six separate local sessions read the workspace concurrently in ' +
      Math.round(performance.now() - readStart) +
      'ms',
  )
  for (const data of loaded) {
    assert.equal(new Set(data.feedback.map((f) => f.id)).size, total)
    assert.equal(data.themes.length, s.list('theme').length)
    assert.equal(data.accounts.length, s.list('account').length)
  }
  const { user, read } = snapshots[0]
  const saved = s.put('feedback', { ...reference[0], reviewed: true })
  const delta = await readChanges(
    read,
    loaded[0].version,
    user,
    () => true,
    () => {},
  )
  assert.deepEqual(
    delta.feedback.map((f) => f.id),
    [saved.id],
  )
  assert.equal(delta.themes.length, 0)
  assert.equal(delta.accounts.length, 0)
  assert.deepEqual(errors, [])
  console.log('No missing or repeated IDs. One change returned exactly one report.')
} finally {
  await browser.close()
  srv.close()
  ctx.close()
}
