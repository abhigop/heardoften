// Test the shipped runtime isolated from this project's node_modules, without
// provisioning an account or writing to any existing Heard Often installation.
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { join, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'
const root = mkdtempSync(join(tmpdir(), 'heardoften-smoke-'))
const files = unzipSync(readFileSync('release/heardoften-runtime.zip'))
const guide = 'output/pdf/heardoften-guide.pdf'
assert.deepEqual(Buffer.from(files['heardoften/' + guide]), readFileSync(guide))
for (const [file, bytes] of Object.entries(files)) {
  assert.ok(file.startsWith('heardoften/') && !file.includes('..') && !file.includes('\\') && !file.includes(':'))
  const dest = join(root, file)
  mkdirSync(dirname(dest), { recursive: true })
  writeFileSync(dest, bytes, { flag: 'wx' })
}
const { createApp } = await import(pathToFileURL(join(root, 'heardoften', 'server', 'app.js')).href)
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  for (const demo of [true, false]) {
    const team = createApp({
      demo,
      autoSync: false,
      analystEnv: {},
      setupToken: randomBytes(32).toString('hex'),
    })
    const srv = team.app.listen(0, '127.0.0.1')
    await once(srv, 'listening')
    const url = 'http://127.0.0.1:' + srv.address().port
    const context = await browser.newContext()
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('response', (r) => {
      if (!r.ok() && r.status() !== 304) errors.push(r.status() + ' ' + r.url())
    })
    await context.route('**/*', (route) => {
      if (
        !route
          .request()
          .url()
          .startsWith(url + '/')
      ) {
        errors.push('External resource')
        return route.abort()
      }
      return route.continue()
    })
    try {
      const health = await (await fetch(url + '/api/health')).json()
      assert.equal(health.demo, demo)
      assert.equal(health.app, 'sonora')
      assert.equal(health.product, 'Heard Often')
      for (const suffix of ['-widget.js', '.svg']) {
        const legacy = await fetch(url + '/sonora' + suffix + '?v=1')
        const current = await fetch(url + '/heardoften' + suffix)
        assert.equal(current.status, 200)
        assert.equal(legacy.status, 200)
        assert.equal(await legacy.text(), await current.text())
        for (const response of [legacy, current])
          assert.equal(
            response.headers.get('cross-origin-resource-policy'),
            suffix === '-widget.js' ? 'cross-origin' : 'same-origin',
          )
      }
      assert.equal((await fetch(url + '/api/workspace')).status, 401)
      await page.goto(url)
      await page
        .getByRole('heading', { name: demo ? 'Overview' : 'Create your workspace', exact: true })
        .first()
        .waitFor({ timeout: 7000 })
      await page.evaluate(() => document.fonts.ready)
      assert.equal(await page.locator('.brand:visible').first().innerText(), 'Heard Often')
      if (demo) {
        const response = await page.request.get(url + '/api/workspace')
        assert.ok(response.ok())
        const workspace = await response.json()
        console.log(
          'Runtime demo opened with ' +
            workspace.feedback.length +
            ' fictional records and ' +
            workspace.themes.length +
            ' themes.',
        )
        assert.ok(workspace.feedback.length > 500)
        await page.goto(url + '/#/collect')
        const href = await page.getByRole('link', { name: 'Open portal' }).getAttribute('href')
        await page.goto(href)
        await page.getByRole('link', { name: 'Share feedback' }).first().waitFor({ timeout: 7000 })
      } else {
        assert.equal((await page.request.get(url + '/api/workspace')).status(), 401)
        console.log('Blank team setup opened and protected workspace access was denied.')
      }
      assert.deepEqual(errors, [])
    } finally {
      await context.close()
      srv.close()
      srv.closeAllConnections()
      team.close()
    }
  }
  console.log('Isolated Chrome runtime checks passed without an installation step.')
} finally {
  await browser.close()
}
