// Exercise non-demo behavior with an in-memory server, an anonymous customer
// and a fake Mini runtime. No test records, prompts or credentials leave localhost.
import { chromium } from '@playwright/test'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import AxeBuilder from '@axe-core/playwright'
import { issueRecovery } from '../server/recovery.js'
import { createApp } from '../server/app.js'
const setupToken = randomBytes(20).toString('hex')
const requests = [],
  issues = []
const original = 'NorthMarsh Impossible de télécharger les factures depuis 3 jours.'
const translated = '[hidden] I have been unable to download invoices for 3 days.'
const loadMini = async () => ({
  AgentRuntime: class {
    async run(request) {
      requests.push(request)
      if (request.schema.properties.groups)
        return {
          output: {
            groups: [
              {
                title: 'Filtered exports are blank',
                problem: 'Filters cause blank reports.',
                evidence: ['E1', 'E2'].map((excerpt) => ({
                  excerpt,
                  quote: 'The filtered spreadsheet export is completely blank.',
                })),
              },
            ],
          },
        }
      return {
        output: {
          excerpt: 'E1',
          quote: 'Impossible de télécharger les factures',
          language: 'French',
          translation: translated,
          category: 'Bug',
          urgency: 'High',
          area: 'Billing',
          sentiment: 'Negative',
        },
      }
    }
  },
})
const deliveries = []
const team = createApp({
  setupToken,
  autoSync: false,
  fetch: async (url, options) => {
    deliveries.push({ url, options })
    return Response.json({ number: 27 }, { status: 201 })
  },
  analystEnv: { HEARDOFTEN_ANALYST: 'mini-codex' },
  loadMini,
})
const server = team.app.listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = 'http://127.0.0.1:' + server.address().port
const browser = await chromium.launch({ channel: 'chrome', headless: true })
mkdirSync('.browser', { recursive: true })
const page = async () => {
  const context = await browser.newContext({ viewport: { width: 1390, height: 890 } })
  const p = await context.newPage()
  p.setDefaultTimeout(6500)
  p.on('pageerror', (err) => issues.push(err.message))
  await context.route('**/*', (r) => {
    if (
      !r
        .request()
        .url()
        .startsWith(origin + '/')
    ) {
      issues.push('Unexpected external resource')
      return r.abort()
    }
    return r.continue()
  })
  return p
}
const admin = await page()
const goto = (path) => admin.goto(origin + '/#/' + path)
const by = (name, p = admin) => p.getByRole('button', { name, exact: true }).last()
const hit = (name, p) => by(name, p).click()
const field = (name, p = admin) => p.getByLabel(name).first()
const see = (s, p = admin) => p.getByText(s, { exact: true }).first().waitFor()
const shot = async (name) => {
  await admin.evaluate(() => document.fonts.ready)
  for (const width of [1390, 390, 320]) {
    await admin.setViewportSize({ width, height: 890 })
    if (await admin.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1))
      issues.push(name + ' overflow at ' + width)
    if (width !== 320 && (name !== 'setup' || !(await admin.locator('input[name=setupToken]').inputValue())))
      await admin.screenshot({ path: '.browser/team-' + name + '-' + width + '.png' })
  }
  await admin.setViewportSize({ width: 1390, height: 890 })
  if (process.argv.includes('--axe')) {
    const a = await new AxeBuilder({ page: admin })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze()
    for (const v of a.violations)
      issues.push(
        name +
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
const space = async () => (await admin.request.get(origin + '/api/workspace')).json()
try {
  console.log('Chrome ' + browser.version())
  await goto('overview')
  await see('Create your workspace')
  await shot('setup')
  for (const [label, value] of [
    ['Setup token', setupToken],
    ['Workspace name', 'Harbor'],
    ['Full name', 'Alex Tester'],
    ['Email', 'alex@example.com'],
    ['Password', 'test-only-password'],
  ])
    await field(label).fill(value)
  await hit('Create workspace')
  await see('Bring your first customer voices into Heard Often')
  assert.equal((await space()).feedback.length, 0)
  await shot('empty')
  await goto('feedback?q=factures')
  await hit('Save view')
  await field('View name').fill('Invoice issues')
  await hit('Save view')
  await see('Invoice issues')
  await goto('collect')
  await hit('Portal settings')
  await field('Public brand').fill('Harbor community')
  await field('Enable customer portal').check()
  await admin.locator('dialog input[type=checkbox]').last().check()
  await hit('Save and publish')
  await see('Open portal')
  const url = await admin.getByRole('link', { name: 'Open portal' }).getAttribute('href')
  const customer = await page()
  await customer.goto(url)
  await customer.getByRole('link', { name: 'Share feedback' }).first().click()
  await field('What would you like us to know', customer).fill(original)
  await hit('Send feedback', customer)
  await see('Thanks for your feedback', customer)
  const item = (await space()).feedback[0]
  assert.equal(item.text, original)
  assert.ok(item.viaPortal)
  assert.equal((await customer.context().cookies()).length, 0)
  assert.equal((await customer.request.get(origin + '/api/workspace')).status(), 401)
  await goto('work?tab=watching')
  await admin.reload()
  await see('1 new matching report')
  await admin.locator('.workopen').filter({ hasText: 'Invoice issues' }).click()
  await see('1 new match in Invoice issues')
  await hit('Mark seen')
  await admin.locator('.reviewbar').first().waitFor({ state: 'hidden' })
  await admin.locator('.fbcopy').first().click()
  await see('View conversation')
  await hit('Translate & classify')
  await see('Send for translation')
  assert.equal(requests.length, 0)
  assert.equal(await by('Send for translation').isDisabled(), true)
  await field('Phrase to hide').fill('NorthMarsh')
  await hit('Hide phrase')
  await admin
    .getByText(/1 phrase hidden/)
    .first()
    .waitFor()
  await shot('disclosure')
  assert.equal(requests.length, 0)
  await admin.locator('dialog[open]').last().getByRole('checkbox').check()
  await hit('Send for translation')
  await see('Review translation and labels')
  assert.equal(requests.length, 1)
  const payload = JSON.stringify(requests[0].input)
  assert.ok(!payload.includes('NorthMarsh') && payload.includes('[hidden]'))
  await shot('translate')
  assert.equal(await by('Apply selected').isDisabled(), true)
  await field('Save English translation').check()
  await hit('Apply 1 change')
  await admin.locator('.ask-review').waitFor({ state: 'hidden' })
  const updated = (await space()).feedback[0]
  assert.equal(updated.text, original)
  assert.equal(updated.translation, translated)
  for (const k of ['category', 'area', 'reviewed', 'sentiment', 'urgency']) assert.equal(updated[k], item[k])
  console.log(
    'Empty workspace, real portal path, tracked view and preview → redaction → consent → selective apply passed with a simulated provider',
  )
  await admin.keyboard.press('Escape')
  await admin.keyboard.press('Control+k')
  const query = admin.locator('dialog input[type=search]')
  await query.fill('invoices')
  await admin.locator('.searchresults button').filter({ hasText: 'factures' }).first().waitFor()
  await shot('search')
  await query.fill('weekly report')
  await query.press('ArrowDown')
  await query.press('Enter')
  await see('Build a brief')
  await admin.keyboard.press('Control+k')
  await query.fill('Theme board')
  await query.press('Enter')
  assert.ok(admin.url().includes('layout=board'))
  await goto('integrations')
  await hit('Ticket destinations')
  await hit('Add destination')
  await field('Repository').fill('company/product')
  await admin.locator('input[name=token]').fill('fictional-token')
  await admin.locator('dialog input[type=checkbox]').last().check()
  await hit('Add destination')
  await see('GitHub · company/product')
  await hit('Close')
  assert.equal(deliveries.length, 0)
  const created = await admin.request.post(origin + '/api/themes', {
    data: { title: 'Invoice downloads failing' },
  })
  const topic = await created.json()
  await goto('themes/' + topic.id)
  await hit('Prepare ticket')
  await see('Review ticket')
  await field('Ticket description').fill('Investigate invoice generation failures and test a retry.')
  await shot('draft')
  await hit('Review ticket')
  await see('Create issue')
  assert.equal(await by('Create issue').isDisabled(), true)
  assert.equal(deliveries.length, 0)
  await admin.locator('.ticket-dialog input[type=checkbox]').check()
  await hit('Create issue')
  await see('Ticket created')
  assert.equal(deliveries.length, 1)
  assert.ok(!deliveries[0].options.body.includes('NorthMarsh'))
  assert.equal(
    (await space()).themes.find((t) => t.id === topic.id).issueUrl,
    'https://github.com/company/product/issues/27',
  )
  await hit('Done')
  console.log('Reviewed tracker handoff and confirmed issue attachment passed with a simulated tracker')
  for (const [person, source] of [
    ['Jo', 'Slack'],
    ['Tara', 'Intercom'],
  ]) {
    const result = await admin.request.post(origin + '/api/feedback', {
      data: {
        person,
        source,
        themeId: topic.id,
        text: 'The filtered spreadsheet export is completely blank.',
      },
    })
    assert.ok(result.ok())
  }
  await goto('feedback?q=spreadsheet')
  await admin.reload()
  await admin.locator('.fbrow').first().waitFor()
  await field('Select this page').check()
  await hit('Suggest themes')
  await see('Approve group of 2 reports')
  await shot('group-local')
  await hit('Preview AI grouping')
  await see('Send for grouping')
  assert.equal(requests.length, 1)
  await admin.locator('dialog[open]').last().getByRole('checkbox').check()
  await hit('Send for grouping')
  await admin.locator('dialog textarea').first().waitFor()
  assert.equal(requests.length, 2)
  assert.equal(await field('Theme name').inputValue(), 'Filtered exports are blank')
  await shot('group-ai')
  await field('Approve group of 2 reports').check()
  await hit('Create 1 theme')
  await admin.getByRole('heading', { name: 'Filtered exports are blank' }).first().waitFor()
  const revised = await space()
  const newTheme = revised.themes.find((t) => t.title === 'Filtered exports are blank')
  assert.equal(
    revised.feedback.filter((f) => f.themeId === topic.id && f.otherThemes.includes(newTheme.id)).length,
    2,
  )
  console.log('Local and AI grouping proposals, approval and preservation of existing primary links passed')
  const { token } = issueRecovery(team.store.db, 'alex@example.com')
  const guest = await page()
  await guest.goto(origin + '/#/reset/' + token)
  await field('New password', guest).fill('just-test-reset-password')
  await field('Repeat password', guest).fill('just-test-reset-password')
  await hit('Save password', guest)
  await see('Password updated', guest)
  assert.equal((await admin.request.get(origin + '/api/workspace')).status(), 401)
  await hit('Go to sign in', guest)
  await field('Email', guest).fill('alex@example.com')
  await field('Password', guest).fill('just-test-reset-password')
  await hit('Sign in', guest)
  await guest.locator('aside.sidebar').waitFor()
  console.log('Single-use recovery, session expiry and ordinary sign-in after reset passed')
  assert.deepEqual(issues, [])
  console.log('Translation search, keyboard actions, layout and private workspace checks passed')
} catch (e) {
  console.error(issues)
  await admin.screenshot({ path: '.browser/team-failure.png' }).catch(() => {})
  throw e
} finally {
  await browser.close()
  server.close()
  team.close()
}
