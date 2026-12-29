// Run after npm run build. The demo uses an in-memory database and a local,
// deterministic simulator, with no provider credentials or customer data.
import { chromium } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdirSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { createApp } from '../server/app.js'
import { ingest } from '../server/workflow.js'

const issues = []
async function deny() {
  issues.push('Unexpected provider request')
  throw Error('External calls are disabled in this test')
}
const app = createApp({ demo: true, analystEnv: {}, fetch: deny, loadMini: deny })
const server = app.app.listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = 'http://127.0.0.1:' + server.address().port
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const desktop = { width: 1390, height: 900 }
const context = await browser.newContext({ viewport: desktop, reducedMotion: 'reduce', locale: 'en-US' })
await context.route('**/*', (route) => {
  if (
    route
      .request()
      .url()
      .startsWith(origin + '/')
  )
    return route.continue()
  issues.push('Unexpected external browser request')
  return route.abort()
})
const page = await context.newPage()
page.setDefaultTimeout(10000)
page.on('pageerror', (error) => issues.push(error.message))
page.on('response', (response) => {
  if (response.status() >= 400) issues.push(response.status() + ' ' + new URL(response.url()).pathname)
})
mkdirSync('.browser', { recursive: true })
const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
const mode = (name) => page.getByRole('radio', { name, exact: true })
const check = (name, scope = page) => scope.getByRole('checkbox', { name })
const get = async (path) => {
  const res = await page.request.get(origin + '/api/ai/' + path)
  assert.ok(res.ok(), path + ' returned ' + res.status())
  return res.json()
}
function add(text) {
  const result = ingest(app.store, 'w1', [{ text }], { actor: 'Demo', origin: 'manual:test', manual: true })
  assert.equal(result.created, 1)
  return result.results[0].id
}
async function waitForReport(id, statuses) {
  const end = Date.now() + 20000
  let item
  while (Date.now() < end) {
    const { items } = await get('review')
    item = items.find((row) => row.ids.includes(id))
    if (item && statuses.includes(item.status)) return item
    if (['failed', 'skipped', 'dismissed'].includes(item?.status)) break
    await delay(150)
  }
  assert.fail(
    'Expected ' +
      statuses.join(' or ') +
      ', got ' +
      (item?.status || 'no request') +
      ' ' +
      (item?.reason || ''),
  )
}
async function savePolicy(expected) {
  const save = button('Save policy')
  if (expected !== 'local') {
    assert.ok(await save.isDisabled(), 'Saving outbound policy requires confirmation')
    await check(/I approve this policy/).check()
  }
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === 'PUT' && r.url() === origin + '/api/ai/policy'),
    save.click(),
  ])
  assert.ok(res.ok(), 'Saving ' + expected + ' returned ' + res.status())
  const { policy } = await res.json()
  assert.equal(policy.mode, expected)
  await page
    .locator('.aip-current')
    .filter({
      hasText: { automatic: 'Automatic AI', restricted: 'Restricted AI', local: 'Local only' }[expected],
    })
    .waitFor()
  return policy
}

async function inspect(label) {
  await page.evaluate(() => document.fonts.ready)
  for (const width of [1390, 760, 390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    const overflow = await page.evaluate(() => {
      const blocks = [
        document.documentElement,
        ...document.querySelectorAll(
          '.panel,.pagehead,dialog[open],.detailbody,.ar-queue,.aip-modes,.aip-usage',
        ),
      ]
      return blocks
        .filter((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2)
        .map((el) => el.className || el.tagName)
    })
    if (overflow.length) issues.push(label + ' at ' + width + 'px overflow in ' + overflow.join(', '))
    if (width === 1390 || width === 390) {
      await page.screenshot({
        path: '.browser/ai-' + label + '-' + width + '.png',
        fullPage: !(await page.locator('dialog[open]').count()),
      })
      if (process.argv.includes('--axe')) {
        const result = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
          .analyze()
        for (const v of result.violations)
          issues.push(
            label +
              ' ' +
              width +
              ' ' +
              v.id +
              ' ' +
              v.nodes
                .slice(0, 3)
                .map((n) => n.target.join(' '))
                .join(', '),
          )
      }
    }
  }
  await page.setViewportSize(desktop)
}

try {
  console.log('Google Chrome ' + browser.version() + ' · AI policy and review')
  await page.goto(origin + '/#/automation')
  await page.getByText('Demo simulator', { exact: true }).first().waitFor()
  assert.ok(await mode('Local only').isChecked())
  const initial = await get('policy')
  assert.equal(initial.policy.mode, 'local')
  assert.equal(initial.usage.calls, 0)
  assert.deepEqual(
    initial.providers.map((p) => p.provider),
    ['simulator'],
  )
  const local = add('Please add a sortable column to the task list.')
  await inspect('local')
  assert.equal((await get('policy')).usage.calls, 0)
  console.log('Local processing leaves the provider idle')

  await mode('Automatic AI').check()
  await check('Manual entries').check()
  assert.ok(await check('Automatically triage new reports').isChecked())
  await check('Allow editors to request analysis').check()
  await page.getByLabel('Extra phrases to mask').fill('Project Marigold')
  await page.getByLabel('Confidence threshold').fill('65')
  await page.getByLabel('Monthly requests').fill('80')
  await page.getByLabel('Monthly budget (USD)').fill('4.50')
  await page.getByLabel('Reserve per request (USD)').fill('0.04')
  await check(/I approve this policy/).check()
  await page.getByLabel('Monthly requests').fill('90')
  assert.ok(!(await check(/I approve this policy/).isChecked()), 'Editing invalidates old consent')
  const first = await savePolicy('automatic')
  assert.equal(first.autoTriage, true)
  assert.equal(first.allowEditors, true)
  assert.deepEqual(first.sources, ['manual'])
  assert.equal(first.monthlyLimit, 90)
  assert.equal(first.monthlyBudgetCents, 450)
  assert.equal(first.reserveCents, 4)
  assert.equal(first.threshold, 65)
  await page.reload()
  await mode('Automatic AI').waitFor()
  assert.ok(await mode('Automatic AI').isChecked())
  assert.ok(await check('Manual entries').isChecked())
  assert.equal(await page.getByLabel('Monthly budget (USD)').inputValue(), '4.50')
  const automatic = add('The CSV export fails whenever I apply a date filter.')
  await waitForReport(automatic, ['review', 'applied', 'completed'])
  const usage = (await get('policy')).usage
  assert.equal(usage.calls, 1)
  assert.equal(usage.spentCents, 4)
  await button('Refresh').click()
  await inspect('automatic')
  console.log('A new report ran automatically with one simulated reservation')

  await mode('Restricted AI').check()
  await page.getByLabel('Confidence threshold').fill('100')
  await savePolicy('restricted')
  const original =
    'Project Marigold needs a better way to export all subscription invoices. Email ria@example.org.'
  const sensitive = add(original)
  const waiting = await waitForReport(sensitive, ['approval'])
  assert.equal((await get('policy')).usage.calls, 1, 'Nothing is sent before approval')
  await button('Review queue').click()
  await page.locator('.ar-row').filter({ hasText: 'Needs approval' }).waitFor()
  await page.getByRole('button', { name: /^Needs approval/ }).click()
  await page.locator('.ar-summary').waitFor()
  await inspect('queue')
  await page.locator('.ar-row').filter({ hasText: 'Needs approval' }).click()
  const drawer = page.locator('dialog.ar-drawer[open]')
  const payload = await drawer.locator('.ar-payload').innerText()
  assert.match(payload, /\[hidden\]/)
  assert.match(payload, /\[email\]/)
  assert.doesNotMatch(payload, /marigold|ria@example\.org/i)
  const approve = button('Approve & queue', drawer)
  assert.ok(await approve.isDisabled())
  await inspect('approval')
  assert.equal((await get('policy')).usage.calls, 1)
  await check(/approve this simulation/i, drawer).check()
  await approve.click()
  await drawer.waitFor({ state: 'hidden' })
  const result = await waitForReport(sensitive, ['review', 'applied', 'completed'])
  assert.equal(result.id, waiting.id)
  const detail = await get('review/' + encodeURIComponent(result.id))
  assert.ok(detail.draft, 'The approval produced a verified draft or applied labels')
  assert.ok(original.includes(detail.draft.quote))
  if (result.status === 'review') {
    await page.getByRole('button', { name: /^Drafts/ }).click()
    await page.locator('.ar-row').filter({ hasText: 'Review draft' }).first().click()
    await drawer.getByRole('heading', { name: 'Review suggested labels' }).waitFor()
    await inspect('draft')
    await button('Apply draft', drawer).click()
    await drawer.waitFor({ state: 'hidden' })
  }
  assert.equal(app.store.scope('w1').get('feedback', sensitive).text, original)
  const after = await get('policy')
  assert.equal(after.usage.calls, 2)
  assert.equal(after.usage.spentCents, 8)
  assert.doesNotMatch(JSON.stringify(after.activity), /marigold|ria@example\.org/i)
  console.log('Sensitive report held, masked, approved and processed without changing its original text')

  await button('AI settings').click()
  await mode('Restricted AI').waitFor()
  await button('Activity log').click()
  await page.locator('.aip-log li').first().waitFor()
  await inspect('activity')
  await page.getByLabel('Activity status').selectOption('saved')
  assert.ok((await page.locator('.aip-log li').count()) >= 2)
  assert.equal(await page.locator('.aip-log .aip-status:not([data-state="saved"])').count(), 0)
  await page.getByLabel('Search activity').fill('No such event')
  await button('Clear filters').click()
  await button('Settings').click()
  await mode('Local only').check()
  await savePolicy('local')
  const final = add('Please make the mobile search field larger.')
  await page.reload()
  await mode('Local only').waitFor()
  assert.ok(await mode('Local only').isChecked())
  const history = await get('review')
  assert.equal(
    history.items.some((row) => row.ids.includes(local) || row.ids.includes(final)),
    false,
  )
  assert.equal((await get('policy')).usage.calls, 2)
  await mode('Restricted AI').check()
  if (!(await check('Manual entries').isChecked())) await check('Manual entries').check()
  await savePolicy('restricted')
  const response = page.waitForResponse((r) => r.url() === origin + '/api/ai/examples')
  await button('Add two sample reports').click()
  const { results } = await (await response).json()
  await waitForReport(results[0].id, ['completed', 'applied', 'review'])
  await waitForReport(results[1].id, ['approval'])
  await page.locator('.ar-row').first().waitFor()
  console.log('Two-report demo generated separate outcomes under the saved policy')
  await page.goto(origin + '/#/insights?tab=digest')
  const week = page.getByLabel('Week ending')
  await week.waitFor()
  const latest = await week.inputValue()
  await week.selectOption({ index: 1 })
  assert.notEqual(await week.inputValue(), latest)
  await button('Copy weekly digest').waitFor()
  await inspect('digest')
  await page.locator('.digest-evidence').first().click()
  await page.locator('dialog[open]').first().waitFor()
  console.log('Weekly summary, historical week and report drill-down passed')
  assert.deepEqual(issues, [])
  console.log('Activity filters, switch to local, mobile layout and browser checks passed')
} catch (error) {
  console.error(issues)
  await page.screenshot({ path: '.browser/ai-failure.png', fullPage: true }).catch(() => {})
  throw error
} finally {
  await browser.close()
  server.close()
  server.closeAllConnections()
  app.close()
}
