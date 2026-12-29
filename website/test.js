// Run from the repo after npm ci with Chrome installed. Add --social to rebuild the sharing image.
import { chromium } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import express from 'express'
import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { readFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const path = (s) => fileURLToPath(new URL(s, import.meta.url))
const dir = path('public')
const headers = readFileSync(path('public/_headers'), 'utf8').split('\n\n')[0].split('\n').slice(1)
const app = express()
app.use((req, res, next) => {
  for (const line of headers) {
    const index = line.indexOf(':')
    if (index > 0) res.set(line.slice(0, index).trim(), line.slice(index + 1).trim())
  }
  next()
})
app.use(express.static(dir))
app.use((req, res) => res.status(404).type('html').send(readFileSync(path('public/404.html'), 'utf8')))
const server = app.listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = 'http://127.0.0.1:' + server.address().port
const errors = []
let browser
mkdirSync(path('.browser'), { recursive: true })
const shot = (p, name, extra = {}) => p.screenshot({ path: path('.browser/' + name + '.png'), animations: 'disabled', ...extra })
async function checkWidth(p) {
  const [client, scroll] = await p.evaluate(() => [document.documentElement.clientWidth, document.documentElement.scrollWidth])
  assert.ok(scroll === client, 'Horizontal overflow (' + client + ' / ' + scroll + ')')
}
async function audit(page, label) {
  const report = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()
  for (const item of report.violations) {
    errors.push([label, item.id, item.nodes.map(n => [n.target, n.failureSummary])])
  }
}
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  console.log('Chrome', browser.version())
  const ctx = await browser.newContext({ reducedMotion: 'reduce', locale: 'en-US' })
  const page = await ctx.newPage()
  await page.addInitScript(() => {
    // Keep automated copy checks inside the test browser.
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (value) => { window.lastCopy = value } } })
  })
  page.setDefaultTimeout(6000)
  await page.route('**/*', (r) => {
    if (r.request().url().startsWith(origin + '/')) return r.continue()
    errors.push('External request ' + r.request().url())
    return r.abort()
  })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text())
  })
  page.on('response', (r) => {
    if (r.status() >= 400 && !r.url().endsWith('/not-found')) errors.push([r.status(), r.url()])
  })
  const home = await page.goto(origin)
  assert.equal(home.status(), 200)
  assert.match(home.headers()['content-security-policy'], /frame-ancestors 'none'/)
  await page.evaluate(() => document.fonts.ready)
  assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'), 'https://heardoften.com/')
  assert.ok(await page.locator('a[href="https://github.com/abhigop/heardoften"]').count() >= 2)
  const broken = await page.locator('a[href^="#"]').evaluateAll(as => as.map(a => a.hash).filter(h => !document.querySelector(h)))
  assert.deepEqual(broken, [])
  if (process.argv.includes('--social')) {
    const cover = await browser.newPage({ viewport: { width: 1200, height: 630 }, reducedMotion: 'reduce' })
    const hero = await page.locator('.hero').evaluate(el => el.outerHTML)
    const mark = await page.locator('.wordmark').first().evaluate(el => el.outerHTML)
    await cover.route(origin + '/social-card', r => r.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="site.css">' + hero,
    }))
    await cover.goto(origin + '/social-card')
    await cover.locator('.hero-copy').evaluate((el, logo) => el.insertAdjacentHTML('afterbegin', logo), mark)
    await cover.addStyleTag({ content: `
      .hero .wrap { padding-block: 0; height: 630px; width: 1108px; grid-template-columns: 1.04fr 1fr }
      .wordmark { font-size: 32px; margin-bottom: 40px }
      .wordmark img { width: 45px; height: 45px }
      h1 { font-size: 71px }
      .hero-copy p:first-of-type { display: block; margin-top: 30px; font-size: 21px }
      .exercise { box-shadow: 0 16px 36px #25203522 }
      .actions, .licence, .hint, .reset, noscript { display: none }
    ` })
    await cover.evaluate(() => document.fonts.ready)
    await cover.screenshot({ path: path('public/assets/social.png') })
    await cover.close()
  }
  for (const width of [320, 360, 390, 430, 640, 768, 880, 881, 949, 1024, 1190, 1280, 1440, 1680]) {
    await page.setViewportSize({ width, height: 960 })
    await checkWidth(page)
    if ([320, 390, 881, 1024, 1280, 1440].includes(width)) await shot(page, 'hero-' + width)
    if ([390,1440].includes(width)) await shot(page, 'full-' + width, { fullPage: true })
  }
  if (process.argv.includes('--layout')) {
    console.log('Layout checks', errors)
  } else {
    await page.setViewportSize({ width: 1440, height: 920 })
    await audit(page, 'desktop')
    const reports = page.locator('.report input')
    const output = page.locator('output')
    assert.equal(await output.textContent(), '2 reports from 2 customers')
    await reports.nth(2).check()
    assert.equal(await output.textContent(), '3 reports from 2 customers')
    await reports.nth(3).check()
    assert.match(await page.locator('.hint').textContent(), /separate theme/)
    await page.getByRole('button', { name: 'Reset', exact: true }).click()
    assert.equal(await output.textContent(), '2 reports from 2 customers')
    for (let i = 0; i < 16; i++) {
      const selected = []
      for (let j = 0; j < 4; j++) {
        const checked = !!(i & (1 << j))
        if (checked) selected.push(['Maya','Leo','Maya','Sofia'][j])
        await reports.nth(j).setChecked(checked)
      }
      const counts = (await output.textContent()).match(/\d+/g).map(Number)
      assert.deepEqual(counts, [selected.length, new Set(selected).size])
    }
    await page.locator('.reset').click()
    for (const m of [0,1,2]) {
      await page.locator('[data-mode="' + m + '"]').click()
      const states = await page.locator('[data-state]').evaluateAll(list => list.map(tag => Number(tag.dataset.state)))
      assert.deepEqual(states, [[0,0,0],[1,1,0],[1,2,0]][m])
    }
    for (let i = 0; i < 4; i++) {
      await page.locator('[data-screen]').nth(i).click()
      const fig = page.locator('figure:visible')
      assert.equal(await fig.count(), 1)
      await fig.locator('img').evaluate(el => el.decode())
      await fig.locator('a').click()
      assert.ok(await page.locator('dialog[open]').isVisible())
      assert.equal(await page.locator('.zoom img').getAttribute('src'), await fig.locator('img').getAttribute('src'))
      await page.keyboard.press('Escape')
    }
    await page.locator('.copy').click()
    await page.getByText('Copied', { exact: true }).waitFor()
    assert.equal(await page.evaluate(() => window.lastCopy), await page.locator('pre code').textContent())
    await page.setViewportSize({ width: 390, height: 844 })
    await page.locator('.menu').click()
    assert.ok(await page.locator('#links').isVisible())
    await page.getByText('AI controls', { exact: true }).click()
    assert.equal(await page.locator('#links').isVisible(), false)
    await page.locator('#sources summary').click()
    assert.ok(await page.locator('.source-body').isVisible())
    await checkWidth(page)
    for (const summary of await page.locator('.faq summary').all()) await summary.click()
    await audit(page, 'mobile')
    await checkWidth(page)
    await page.locator('figure:visible a').click()
    await page.locator('dialog[open]').waitFor()
    await checkWidth(page)
    await page.getByRole('button', { name: 'Close screenshot' }).click()
    const noJS = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 360, height: 820 } })
    await noJS.goto(origin)
    assert.equal(await noJS.locator('figure:visible').count(), 4)
    assert.ok(await noJS.locator('#links').isVisible())
    await checkWidth(noJS)
    await noJS.close()
    const missing = await page.goto(origin + '/not-found')
    assert.equal(missing.status(), 404)
    await checkWidth(page)
    assert.equal(await page.locator('meta[name=robots]').getAttribute('content'), 'noindex')
    for (const file of ['favicon.svg','sitemap.xml','robots.txt','assets/social.png']) assert.equal((await page.request.get(origin + '/' + file)).status(), 200)
    assert.deepEqual(errors, [])
    console.log('Responsive layouts, 16 report combinations, 3 policies, 4 screenshots, navigation, clipboard, no JS, 404 and axe checks passed.')
  }
} finally {
  await browser?.close()
  server.close()
  server.closeAllConnections()
}
