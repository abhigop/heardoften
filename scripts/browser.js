import { chromium } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { mkdirSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { createApp } from '../server/app.js'

const appPair = []
async function listen(options) {
  const instance = createApp({ autoSync: false, ...options })
  const server = instance.app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  appPair.push({ server, instance })
  return 'http://127.0.0.1:' + server.address().port
}
const browser = await chromium.launch({ channel: 'chrome', headless: true })
console.log('Google Chrome ' + browser.version())
const errors = []
const out = '.browser/'
mkdirSync(out, { recursive: true })
async function newPage() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 950 }, locale: 'en-US' })
  const p = await context.newPage()
  p.setDefaultTimeout(4000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (msg) => {
    if (msg.type() === 'error' && !msg.text().includes('Failed to load resource')) errors.push(msg.text())
  })
  p.on('request', (req) => {
    if (!req.url().startsWith('http://127.0.0.1:') && !req.url().startsWith('blob:'))
      errors.push('Unexpected remote request')
  })
  return p
}
const button = (p, name) => p.getByRole('button', { name, exact: true })
const hit = (p, name) => button(p, name).last().click()
const field = (p, label) => p.getByLabel(label, { exact: false }).first()
const wait = async (p, text) => p.getByText(text, { exact: true }).first().waitFor()
const close = (p) =>
  p.locator('dialog[open]').last().getByRole('button', { name: 'Close', exact: true }).last().click()
async function checkWidth(p, label) {
  await p.evaluate(() => document.fonts.ready)
  const issue = await p.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement
    const dialogs = [...document.querySelectorAll('dialog[open]')].filter(
      (d) => d.scrollWidth > d.clientWidth + 1,
    )
    const bad = [
      ...document.querySelectorAll('.panel,dialog .formbody,.detailbody,.pagehead,.toolbar,.feedbacklist'),
    ].filter((d) => d.scrollWidth > d.clientWidth + 2)
    return { scrollWidth, clientWidth, oversize: [...dialogs, ...bad].map((d) => d.className) }
  })
  if (issue.scrollWidth > issue.clientWidth + 1 || issue.oversize.length)
    errors.push(label + ' overflow ' + JSON.stringify(issue))
}
let active
try {
  const demo = await listen({ demo: true })
  const p = (active = await newPage())
  await p.goto(demo)
  await wait(p, 'Feedback volume')
  assert.equal(await p.getByRole('button', { name: 'Heard Often overview' }).innerText(), 'Heard Often')
  await checkWidth(p, 'dashboard')
  await p.screenshot({ path: out + 'overview.png' })
  const top = p.locator('.toprow').nth(1)
  const count = await top.locator('b').innerText()
  await top.click()
  await wait(p, 'Theme details')
  assert.equal(await p.locator('.summarystrip b').first().innerText(), count)
  await p.locator('.scopechange').click()
  assert.ok(Number(await p.locator('.summarystrip b').first().innerText()) >= Number(count))
  await hit(p, 'Activity')
  await field(p, 'Internal note').fill('Investigating the dashboard regression.')
  await hit(p, 'Post')
  await wait(p, 'Investigating the dashboard regression.')
  await hit(p, 'Evidence')
  await p.locator('.evidence button').first().click()
  await wait(p, 'Feedback details')
  await close(p)
  await p.locator('.barlist button').filter({ hasText: 'Slack' }).click()
  await wait(p, 'Source · Slack')
  assert.equal(await p.locator('.fbrow').count(), 30)
  await p.getByRole('button', { name: /^Filters/ }).click()
  await hit(p, 'Sentiment')
  await p.getByLabel('Negative', { exact: true }).check()
  await hit(p, 'Apply filters')
  await wait(p, 'Sentiment · Negative')
  await hit(p, 'Save view')
  await field(p, 'View name').fill('Slack negatives')
  await hit(p, 'Save view')
  await wait(p, 'Slack negatives')
  await p.reload()
  await wait(p, 'Slack negatives')
  await p.locator('.navitem').filter({ hasText: 'Slack negatives' }).click()
  await wait(p, 'Source · Slack')
  console.log('Overview drill-down, notes, filters, saved views and refresh passed')
  await hit(p, 'Add feedback')
  await p
    .locator('dialog textarea[name=text]')
    .fill('Please let me export the dashboard as an editable Excel workbook.')
  await p.locator('input[name=person]').fill('Research Tester')
  await p.locator('input[name=company]').fill('Pilot Org')
  await hit(p.locator('dialog'), 'Add feedback')
  await wait(p, 'Feedback details')
  await Promise.all([
    p.waitForResponse((r) => r.url().includes('/workspace?')),
    p.locator('dialog select').nth(0).selectOption({ label: 'Question' }),
  ])
  await hit(p, 'Mark reviewed')
  await wait(p, 'Reopen review')
  await close(p)
  await p.keyboard.press('Control+k')
  await p.locator('dialog input[type=search]').fill('research tester')
  await p.locator('.searchresults button').filter({ hasText: 'Please let me' }).first().click()
  await wait(p, 'Feedback details')
  assert.equal(await p.locator('dialog select').nth(0).inputValue(), 'Question')
  await close(p)
  await p.locator('.navitem').filter({ hasText: 'Feedback' }).first().click()
  await wait(p, 'All feedback')
  await p.locator('.fbrow input').nth(1).check()
  await p.locator('.fbrow input').nth(2).check()
  await hit(p, 'Create theme')
  await p.locator('input[name=title]').fill('Multi-source review')
  await hit(p.locator('dialog'), 'Create theme')
  await wait(p, 'Theme details')
  assert.equal(await p.locator('.summarystrip b').first().innerText(), '2')
  await p.locator('dialog select').first().selectOption('Planned')
  await p.waitForFunction(() => document.querySelector('dialog select')?.value === 'Planned')
  await close(p)
  await hit(p, 'Feedback actions')
  await hit(p, 'Import CSV')
  await p.locator('input[type=file]').setInputFiles({
    name: 'two.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'id,comment,customer,company\nqa1,My tablet needs offline support,Mel,Pilot\nqa2,Give me offline mode please,Lee,Test\n',
    ),
  })
  await wait(p, 'First report')
  await hit(p.locator('dialog'), 'Import feedback')
  await wait(p, '2 added · 0 duplicates skipped')
  await hit(p, 'Review feedback')
  await wait(p, 'My tablet needs offline support')
  console.log('Create, classify, review, search, group, change status and CSV import passed')
  await hit(p, 'Routing')
  await hit(p, 'Add label')
  await p.locator('input[name=value]').fill('Delivery')
  await hit(p.locator('dialog'), 'Add label')
  await wait(p, 'Delivery')
  await hit(p, 'New rule')
  await field(p, 'Rule name').fill('Shipping routing')
  await field(p, 'Contains any phrase').fill('shipment, delivery delay')
  await p
    .locator('dialog select')
    .filter({ has: p.locator('option[value=Delivery]') })
    .last()
    .selectOption('Delivery')
  await hit(p, 'Create rule')
  await wait(p, 'Shipping routing')
  await hit(p, 'Integrations')
  await hit(p, 'Create source')
  await p.locator('dialog input[name=name]').fill('Product form')
  await hit(p, 'Create API key')
  const key = await p.locator('dialog textarea[aria-label="API key"]').inputValue()
  const send = () =>
    fetch(demo + '/api/v1/feedback', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ externalId: 'ship-1', text: 'Where is the shipment?', person: 'Sam P' }),
    })
  assert.equal((await send()).status, 201)
  assert.equal((await send()).status, 200)
  await hit(p, 'Done')
  await p.reload()
  await hit(p, 'History')
  await wait(p, '0 added · 1 duplicates skipped')
  await close(p)
  await p.locator('.navitem').filter({ hasText: 'Feedback' }).first().click()
  await p.locator('.fbmain').filter({ hasText: 'Where is the shipment?' }).click()
  await wait(p, 'Routed by Shipping routing')
  await close(p)
  console.log('Custom label, rule, ingestion key, deduplication, sync history and routing passed')
  await hit(p, 'Needs review')
  await hit(p, 'Start review')
  const firstQuote = await p.locator('dialog blockquote').innerText()
  await hit(p, 'Review and next')
  await p.waitForFunction(
    (first) => document.querySelector('dialog blockquote')?.innerText !== first,
    firstQuote,
  )
  await close(p)
  await hit(p, 'Insights')
  await p.locator('select[aria-label="Group by"]').selectOption('category')
  await p.reload()
  assert.equal(await p.locator('select[aria-label="Group by"]').inputValue(), 'category')
  await hit(p, 'Copy digest')
  await wait(p, 'Copied')
  const reports = Number(await p.locator('.freq').first().innerText())
  await p.locator('.freq').first().click()
  await wait(p, reports + ' reports')
  await hit(p, 'Themes')
  await hit(p, 'Find related reports')
  await p.locator('.proposal').first().waitFor()
  const grouped = await p.locator('.proposal').first().locator('input:checked').count()
  assert.ok(grouped >= 2)
  await p.locator('.proposal').first().locator('button').click()
  await p.locator('dialog input[name=title]').fill('Discovery review')
  await hit(p.locator('dialog'), 'Create theme')
  await wait(p, 'Theme details')
  assert.equal(await p.locator('.summarystrip b').first().innerText(), String(grouped))
  await close(p)
  console.log('Review queue, digest copy, category drill-down and group approval passed')
  for (const page of [
    'overview',
    'work',
    'work?tab=themes',
    'themes?layout=board',
    'themes?layout=plan',
    'work?tab=watching',
    'customers?tab=companies',
    'ask',
    'ask?themeId=t1',
    'collect',
    'surveys',
    'feedback',
    'themes',
    'customers',
    'insights',
    'insights?tab=briefs',
    'insights?tab=quality',
    'insights?tab=outcomes',
    'themes/t9?tab=outcome',
    'themes/t1?tab=trends',
    'collect?publish=t4',
    'insights?tab=compare',
    'insights?tab=compare&metric=NPS&across=source',
    'integrations',
    'team',
    'routing',
    'themes/t1',
    'feedback/f661',
  ]) {
    await p.goto(demo + '/#/' + page)
    await p.waitForTimeout(100)
    for (const width of [1440, 1200, 1024, 960, 800, 680, 390, 320]) {
      await p.setViewportSize({ width, height: 880 })
      await p.waitForTimeout(28)
      await checkWidth(p, page + ' ' + width)
      if ([1440, 390].includes(width))
        await p.screenshot({ path: out + page.replace(/[^a-z0-9-]/gi, '-') + '-' + width + '.png' })
    }
    await p.setViewportSize({ width: 1366, height: 820 })
    if (process.argv.includes('--axe')) {
      const result = await new AxeBuilder({ page: p })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze()
      for (const v of result.violations)
        errors.push(
          page +
            ' ' +
            v.id +
            ' ' +
            v.nodes.length +
            ' ' +
            v.nodes
              .slice(0, 5)
              .map((n) => n.target.join(':'))
              .join(', '),
        )
    }
  }
  console.log('Responsive screens checked')
  const setupToken = randomBytes(24).toString('hex')
  const team = await listen({ setupToken })
  const a = (active = await newPage())
  await a.goto(team)
  await field(a, 'Setup token').fill(setupToken)
  await field(a, 'Workspace name').fill('QA workspace')
  await field(a, 'Full name').fill('Admin Person')
  await field(a, 'Email').fill('admin@example.com')
  await field(a, 'Password').fill('test-only-password')
  await hit(a, 'Create workspace')
  await wait(a, 'Bring your first customer voices into Heard Often')
  await hit(a, 'Team')
  await hit(a, 'Invite teammate')
  await field(a, 'Email').fill('member@example.com')
  await a.locator('dialog select').selectOption('viewer')
  await hit(a, 'Create invite link')
  const invite = await field(a, 'Invitation link').inputValue()
  await hit(a, 'Done')
  const b = (active = await newPage())
  await b.goto(invite)
  await field(b, 'Full name').fill('Viewer Person')
  await field(b, 'Password').fill('example-review-password')
  await hit(b, 'Accept invitation')
  await wait(b, 'Overview')
  assert.ok(!b.url().includes('/invite/'))
  assert.equal(await button(b, 'Add feedback').count(), 0)
  await hit(a, 'Overview')
  await hit(a, 'Add feedback')
  await a.locator('textarea[name=text]').fill('Make our first dashboard load faster.')
  await hit(a.locator('dialog'), 'Add feedback')
  await wait(a, 'Feedback details')
  await b.reload()
  await wait(b, 'Make our first dashboard load faster.')
  await b.locator('.recentrow').first().click()
  assert.equal(await button(b, 'Mark reviewed').count(), 0)
  const sharedReport = b.url()
  await close(b)
  await b.locator('.profile').click()
  await hit(b, 'Sign out')
  await wait(b, 'Sign in')
  await b.goto(sharedReport)
  await field(b, 'Email').fill('member@example.com')
  await field(b, 'Password').fill('example-review-password')
  await hit(b, 'Sign in')
  await wait(b, 'Feedback details')
  assert.equal(await b.locator('dialog blockquote').innerText(), 'Make our first dashboard load faster.')
  console.log('First admin, guest invite, separate sessions, viewer permissions and shared feedback passed')
  assert.deepEqual(errors, [])
  console.log('Browser checks passed')
} catch (e) {
  if (active) await active.screenshot({ path: out + 'failure.png' }).catch(() => {})
  console.log(errors)
  throw e
} finally {
  await browser.close()
  for (const { server, instance } of appPair) {
    server.close()
    instance.close()
  }
}
