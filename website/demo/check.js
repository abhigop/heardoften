import { chromium } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import express from 'express'
import { once } from 'node:events'
import { readFileSync, readdirSync } from 'node:fs'
import { strict as assert } from 'node:assert'

const assets = 'website/public/demo/'
for (const file of readdirSync(assets)) {
  assert.match(
    file,
    /^(?:app\.(?:css|js)|index\.html|licenses\.txt|heardoften\.svg|sql-wasm-browser\.wasm|geist-[\w-]+\.woff2)$/,
  )
  if (!/\.(?:js|css|html|svg)$/.test(file)) continue
  const body = readFileSync(assets + file, 'utf8')
  assert.doesNotMatch(
    body,
    /(?:HEARDOFTEN_|SONORA_|Bearer |openrouter\.ai|sk-or-v1-|ghp_|github_pat_|BEGIN .{0,20}PRIVATE KEY|password_hash|\.serviceWorker\.register)/,
  )
  for (const [, domain] of body.matchAll(/[a-z0-9.\-+]+@([a-z0-9.\-]+\.[a-z]{2,})/gi))
    assert.ok(
      ['company.com', 'example.com', 'orbit.example'].includes(domain),
      'Unrecognized email domain in ' + file,
    )
}
const headers = readFileSync('website/public/_headers', 'utf8').split('/demo/*')[1]
const csp = headers.match(/Content-Security-Policy: ([^\n\r]+)/)[1]
const app = express()
app.use((req, res, next) => {
  res.set('Content-Security-Policy', csp)
  next()
})
app.use(express.static('website/public'))
const server = app.listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = 'http://127.0.0.1:' + server.address().port + '/demo/'
let browser
const errors = []
const requests = new Set()
try {
  browser = await chromium.launch({ channel: 'chrome' })
  const context = await browser.newContext({
    viewport: { width: 1440, height: 990 },
    reducedMotion: 'reduce',
  })
  await context.route('**/*', async (route) => {
    const req = route.request()
    if (
      !req.url().startsWith(origin) ||
      req.method() !== 'GET' ||
      !/^(?:app\.(?:css|js)|heardoften\.svg|sql-wasm-browser\.wasm|geist-[\w-]+\.woff2)?$/.test(
        req.url().slice(origin.length),
      )
    ) {
      errors.push(req.method() + ' ' + req.url())
      return route.abort()
    }
    requests.add(req.url().slice(origin.length))
    return route.continue()
  })
  context.on('page', (p) => {
    p.on('pageerror', (error) => {
      errors.push(error.stack)
      console.log(error.stack)
    })
    p.on('console', (msg) => {
      if (msg.type() === 'error') {
        errors.push(msg.text())
        console.log(msg.text())
      }
    })
    p.on('response', (res) => {
      if (!res.ok()) errors.push(res.url() + ' ' + res.status())
    })
    p.setDefaultTimeout(9000)
  })
  const page = await context.newPage()
  const get = (name, p = page) => p.getByRole('button', { name, exact: true })
  const shot = (name) =>
    page.screenshot({ path: 'website/demo/.browser/' + name + '.png', animations: 'disabled' })
  const nav = (name, p = page) => p.locator('[data-page="' + name + '"]').click()
  const dialog = page.locator('dialog[open]')
  const noOverflow = async (p) => {
    const [client, scroll] = await p.evaluate(() => [
      document.documentElement.clientWidth,
      document.documentElement.scrollWidth,
    ])
    assert.ok(scroll <= client + 1, 'Overflow at ' + client + 'px: ' + scroll)
  }
  const audit = async () => {
    const report = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze()
    const issues = report.violations.map((v) => [v.id, v.nodes.slice(0, 3).map((n) => n.target)])
    assert.deepEqual(issues, [], 'Accessibility issues: ' + JSON.stringify(issues))
  }
  await page.goto(origin)
  await get('Try an example').waitFor()
  assert.equal(await page.locator('.demo-send').getAttribute('href'), '/feedback/?source=demo')
  assert.equal(await page.locator('.demo-back').getAttribute('href'), '/')
  await audit()
  await shot('overview')
  await get('Manage sources').click()
  await dialog.getByRole('heading', { name: 'Team server required' }).waitFor()
  await get('Close', dialog).first().click()
  await get('Try an example').click()
  await get('Add feedback', dialog).click()
  await dialog.getByText('Nina Brooks', { exact: true }).waitFor()
  await dialog.getByText(/Matched automatically/).waitFor()
  await get('Mark reviewed', dialog).click()
  await get('Reopen review', dialog).waitFor()
  await shot('added')
  await dialog.getByText('More export formats', { exact: true }).first().click()
  await get('Evidence', dialog).waitFor()
  assert.ok(Number(await dialog.locator('.summarystrip b').first().innerText()) >= 47)
  await dialog.locator('select').first().selectOption('Planned')
  await page.waitForFunction(() => document.querySelector('dialog select')?.value === 'Planned')
  await dialog.getByPlaceholder('Find evidence…').fill('Nina Brooks')
  await dialog
    .getByText(/Please add Excel/)
    .first()
    .waitFor()
  await shot('theme')
  await get('Close', dialog).first().click()
  await get('Plan the release').click()
  await get('Remove More export formats').waitFor()
  await page.goBack()
  await get('Plan the release').waitFor()
  await page.keyboard.press('Control+k')
  await dialog.getByLabel('Search workspace').fill('Nina Brooks')
  await dialog.locator('.searchresults button').filter({ hasText: 'Please add Excel' }).first().click()
  await get('Reopen review', dialog).waitFor()
  await get('Close', dialog).first().click()
  await nav('feedback')
  await page.getByPlaceholder('Search feedback…').fill('Nina Brooks')
  assert.equal(await page.locator('.fbrow').count(), 1)
  assert.equal(page.url(), origin)
  const second = await context.newPage()
  await second.goto(origin)
  await nav('feedback', second)
  await second.getByPlaceholder('Search feedback…').fill('Nina Brooks')
  assert.equal(await second.locator('.fbrow').count(), 0)
  await second.close()
  assert.equal(await page.locator('.fbrow').count(), 1)
  for (const expected of ['1 added · 1 duplicates skipped', '0 added · 2 duplicates skipped']) {
    await get('Feedback actions').click()
    await get('Import CSV').click()
    await dialog.locator('input[type=file]').setInputFiles({
      name: 'sandbox.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('text,customer\nPlease add export formats,Jane\nPlease add export formats,Jane\n'),
    })
    await get('Import feedback', dialog).click()
    await dialog.getByText(expected).waitFor()
    await get('Close', dialog).first().click()
  }
  await nav('themes')
  await get('Prioritize and plan').click()
  const rows = page.locator('.plan-row:not(.plan-labels)')
  await rows.nth(0).getByRole('checkbox').check()
  await rows.nth(1).getByRole('checkbox').check()
  await page.getByLabel('Capacity (person-months)').fill('3')
  await page.getByText(/over capacity/).waitFor()
  await get('Estimate', rows.filter({ hasText: 'Estimate needed' }).first()).click()
  await dialog.getByLabel('Quarterly reach').fill('4000')
  await dialog.getByLabel('Effort (person-months)').fill('1')
  await dialog.getByLabel('Evidence & assumptions').fill('Release planning research.')
  await get('Save estimate').click()
  await page.getByText('Planning estimate saved').waitFor()
  await nav('insights')
  for (const tab of [
    'Weekly digest',
    'Compare groups',
    'Release outcomes',
    'Data quality',
    'Briefs',
    'Breakdown',
  ]) {
    await get(tab).click()
    assert.equal(await get(tab).getAttribute('aria-pressed'), 'true')
    if (tab === 'Briefs') {
      await page.getByLabel('Title', { exact: true }).last().fill('Quarterly demo brief')
      await page.getByLabel('Decisions & next steps').fill('Review formats with finance teams.')
      await get('Save brief').click()
      await get('New brief').waitFor()
      assert.equal(await get('Copy team link').count(), 0)
      assert.equal(await page.locator('.br-paper').getByText('Quarterly demo brief').count(), 1)
    }
    assert.equal(await page.locator('.errorbox').count(), 0)
  }
  await nav('ask')
  await page.getByLabel('Ask a question about feedback').fill('What are customers saying about exports?')
  await get('Ask').click()
  await page.locator('.ask-answer').waitFor()
  await shot('ask')
  assert.equal(page.url(), origin)
  await get('Reset demo').click()
  await get('Reset demo', dialog).click()
  await get('Try an example').waitFor()
  await nav('feedback')
  await page.getByPlaceholder('Search feedback…').fill('Nina Brooks')
  assert.equal(await page.locator('.fbrow').count(), 0)
  assert.deepEqual(
    await page.evaluate(async () => [
      localStorage.length,
      sessionStorage.length,
      (await indexedDB.databases()).length,
      (await navigator.serviceWorker.getRegistrations()).length,
      document.cookie,
    ]),
    [0, 0, 0, 0, ''],
  )
  await nav('overview')
  for (const width of [320, 360, 390, 768, 1024]) {
    await page.setViewportSize({ width, height: 840 })
    await noOverflow(page)
    if (width === 390) {
      await shot('mobile')
      await audit()
      await get('Try an example').click()
      await get('Add feedback', dialog).click()
      await get('Mark reviewed', dialog).waitFor()
      await shot('mobile-added')
      await noOverflow(page)
      await get('Close', dialog).first().click()
      for (const name of ['feedback', 'themes', 'insights', 'overview']) {
        await get('Open navigation').click()
        await nav(name)
        await noOverflow(page)
      }
    }
  }
  console.log('Checked demo-only network traffic', [...requests])
  assert.deepEqual(errors, [])
} finally {
  if (browser) await browser.close()
  server.close()
}
