// Real Chrome, throwaway in-memory workspace. Never navigate to an external provider.
import { chromium } from '@playwright/test'
import { once } from 'node:events'
import { mkdirSync, readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import AxeBuilder from '@axe-core/playwright'
import { createApp } from '../server/app.js'
const app = createApp({ demo: true, autoSync: false })
const srv = app.app.listen(0, '127.0.0.1')
await once(srv, 'listening')
const origin = 'http://127.0.0.1:' + srv.address().port
const browser = await chromium.launch({ channel: 'chrome', headless: true })
console.log('Chrome ' + browser.version())
mkdirSync('.browser', { recursive: true })
const problems = []
let active
const width = 1366,
  height = 864
async function open(url, customer = false) {
  const context = await browser.newContext({ viewport: { width, height }, locale: 'en-US' })
  const p = await context.newPage()
  p.setDefaultTimeout(5500)
  p.on('pageerror', (e) => problems.push(e.message))
  p.on('request', (r) => {
    if (!r.url().startsWith(origin + '/') && !r.url().startsWith('blob:'))
      problems.push('Unexpected external browser request')
    const path = new URL(r.url()).pathname
    if (
      customer &&
      path.startsWith('/api/') &&
      !(path.startsWith('/api/survey/') || path.startsWith('/api/portal/public/'))
    )
      problems.push('Public form requested private data')
  })
  active = p
  await p.goto(url)
  return p
}
const click = (p, name) => p.getByRole('button', { name, exact: true }).last().click()
const label = (p, name) => p.getByLabel(name).first()
const wait = (p, text) => p.getByText(text, { exact: true }).first().waitFor()
const audit = async (p, name) => {
  active = p
  for (const w of [1280, 390, 320]) {
    await p.setViewportSize({ width: w, height })
    await p.evaluate(() => document.fonts.ready)
    await p.waitForTimeout(60)
    if (
      await p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)
    )
      problems.push(name + ' overflow ' + w)
    if (w !== 320) await p.screenshot({ path: '.browser/journey-' + name + '-' + w + '.png' })
  }
  await p.setViewportSize({ width, height })
  if (!process.argv.includes('--axe')) return
  const scan = await new AxeBuilder({ page: p })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  for (const v of scan.violations)
    problems.push(
      name +
        ' ' +
        v.id +
        ' ' +
        v.nodes
          .slice(0, 3)
          .map((n) => n.target.join(':'))
          .join(', '),
    )
}
const report = async (p) => (await p.request.get(origin + '/api/workspace')).json()
const go = (p, path) => {
  active = p
  return p.goto(origin + '/#/' + path)
}
const screen = process.argv.find((v) => v.startsWith('--only='))?.split('=')[1]
const include = (part) => !screen || screen === part
try {
  const admin = await open(origin + '/#/collect')
  await wait(admin, 'Open portal')
  if (include('portal')) {
    const url = await admin.getByRole('link', { name: 'Open portal' }).getAttribute('href')
    const person = await open(url, true)
    await wait(person, 'Share feedback')
    await audit(person, 'portal')
    await person.getByRole('link', { name: 'Roadmap', exact: true }).click()
    await audit(person, 'roadmap')
    await person.getByRole('link', { name: 'Updates', exact: true }).click()
    await audit(person, 'updates')
    await person.goto(url)
    const watched = person.locator('.vp-idea h2 a').first()
    const title = await watched.textContent()
    await watched.click()
    await click(person, 'Follow idea')
    await wait(person, 'Following')
    await audit(person, 'follow-idea')
    const before = await (await admin.request.get(origin + '/api/portal')).json()
    const idea = before.ideas.find((i) => i.title === title)
    const response = await admin.request.patch(origin + '/api/portal/ideas/' + idea.id, {
      data: { ...idea, reviewed: true, visible: true, update: 'This feature is ready for testing.' },
    })
    assert.equal(response.status(), 200)
    await person.goto(url)
    await person.reload()
    await wait(person, 'New update')
    await audit(person, 'following')
    await person.locator('.vp-following a').click()
    await wait(person, 'This feature is ready for testing.')
    await person.goto(url)
    await person.locator('.vp-following').waitFor()
    assert.equal(await person.getByText('New update', { exact: true }).count(), 0)
    assert.equal(await person.getByRole('button', { name: /^Remove vote for/ }).count(), 0)
    const vote = person.getByRole('button', { name: /^Vote for/ }).first()
    await vote.click()
    await person
      .getByRole('button', { name: /^Remove vote for/ })
      .first()
      .waitFor()
    await person.reload()
    await person
      .getByRole('button', { name: /^Remove vote for/ })
      .first()
      .waitFor()
    await person.getByRole('link', { name: 'Share feedback' }).click()
    const original = 'Please keep the accessibility panel open when switching accounts.'
    await label(person, 'What would you like us to know').fill(original)
    await person.locator('summary').filter({ hasText: 'Add contact details' }).click()
    await person.locator('input[name=person]').fill('Hannah Lee')
    await person.locator('input[name=company]').fill('Lake Labs')
    await person.locator('input[name=email]').fill('hannah@example.com')
    await person.getByRole('checkbox').first().check()
    await audit(person, 'submit')
    await click(person, 'Send feedback')
    await wait(person, 'Thanks for your feedback')
    assert.ok(person.url().includes('receipt='))
    await audit(person, 'receipt')
    const downloaded = person.waitForEvent('download')
    await click(person, 'Download private link')
    const receiptFile = readFileSync(await (await downloaded).path(), 'utf8')
    assert.ok(
      receiptFile.includes(person.url()) &&
        !receiptFile.includes(original) &&
        !receiptFile.includes('Hannah'),
    )
    const storage = await person.evaluate(() => JSON.stringify(localStorage))
    assert.ok(!storage.includes(person.url().split('receipt=')[1]))
    console.log('Browser-only idea follows, new public updates and a private receipt link file passed')
    assert.equal((await person.context().cookies()).length, 0)
    const record = (await report(admin)).feedback.find((f) => f.text === original)
    assert.equal(record.followUp, 'Requested')
    active = admin
    await admin.reload()
    await admin
      .getByRole('button', { name: /Private feedback/ })
      .first()
      .click()
    await wait(admin, original)
    await click(admin, 'Reply')
    const reply = 'We are testing a fix for switching accounts.'
    await label(admin, 'Reply to customer').fill(reply)
    await admin.locator('dialog input[type=checkbox]').last().check()
    await audit(admin, 'reply')
    await click(admin, 'Post reply')
    await admin.locator('dialog').waitFor({ state: 'hidden' })
    active = person
    await person.reload()
    await wait(person, reply)
    await person.locator('textarea').last().fill('Happy to try it.')
    await click(person, 'Send message')
    await wait(person, 'Happy to try it.')
    active = admin
    await admin.reload()
    await admin
      .getByRole('button', { name: /Private feedback/ })
      .first()
      .click()
    await wait(admin, original)
    await click(admin, 'Reply')
    await label(admin, 'Status on customer receipt').selectOption('Resolved')
    await label(admin, 'Reply to customer').fill('We fixed account switching. Can you try again?')
    await admin.locator('dialog input[type=checkbox]').last().check()
    await click(admin, 'Post reply')
    await admin.locator('dialog').waitFor({ state: 'hidden' })
    active = person
    await person.reload()
    await wait(person, 'Did this fix your issue?')
    await audit(person, 'confirmation')
    await click(person, 'I’m still affected')
    await wait(person, 'Your report is back under review. You can add details below.')
    assert.equal((await report(admin)).feedback.find((f) => f.id === record.id).portalCheck, 'Still affected')
    const other = await open(url, true)
    await wait(other, 'Share feedback')
    assert.ok(!(await other.locator('body').innerText()).includes('Hannah'))
    assert.ok(!(await other.locator('body').innerText()).includes(original))
    console.log('Customer board, vote, receipt, private replies and anonymous isolation passed')
  }
  if (include('survey')) {
    await go(admin, 'surveys')
    await click(admin, 'New survey')
    await label(admin, 'Survey name').fill('March quality study')
    await audit(admin, 'new-survey')
    await click(admin, 'Create survey')
    await admin.locator('dialog').waitFor({ state: 'hidden' })
    await admin.locator('select[aria-label=Campaign][title="March quality study"]').waitFor()
    const url = await admin.getByRole('link', { name: 'Open survey' }).getAttribute('href')
    await click(admin, 'QR code')
    await wait(admin, 'Share QR code')
    await audit(admin, 'qr')
    const download = admin.waitForEvent('download')
    await click(admin, 'Download PNG')
    const code = await download
    assert.equal(code.suggestedFilename(), 'heardoften-survey.png')
    assert.equal(await code.failure(), null)
    await admin.keyboard.press('Escape')
    const guest = await open(url, true)
    const radio = guest.getByRole('radio', { name: /^8 out of 10/ })
    await radio.waitFor({ state: 'attached' })
    await audit(guest, 'nps')
    await radio.focus()
    await guest.keyboard.press('Space')
    const original = 'The time picker is hard to find.'
    await guest.locator('textarea[name=text]').fill(original)
    await guest.getByRole('checkbox').first().check()
    await guest.locator('input[name=email]').fill('reader@example.com')
    await audit(guest, 'survey-comment')
    await click(guest, 'Send feedback')
    await wait(guest, 'Thank you for sharing.')
    const f = (await report(admin)).feedback.find((r) => r.text === original)
    assert.equal(f.followUp, 'Requested')
    assert.equal(f.rating.value, 8)
    assert.equal(f.rating.kind, 'NPS')
    assert.equal((await guest.context().cookies()).length, 0)
    active = admin
    await click(admin, 'Pause')
    await wait(admin, 'Resume')
    const paused = await open(url, true)
    await paused.getByRole('alert').first().waitFor()
    assert.equal(await paused.getByRole('radio').count(), 0)
    await click(admin, 'Resume')
    await wait(admin, 'Pause')
    console.log('Survey creation, keyboard rating, optional contact, response and paused link passed')
  }
  if (include('transcript')) {
    await go(admin, 'integrations')
    await click(admin, 'Import transcript')
    await click(admin, 'Try example')
    await click(admin, 'Preview quotes')
    await wait(admin, 'Review quotes')
    await audit(admin, 'quotes')
    await click(admin, 'Import 2 quotes')
    await wait(admin, 'Import complete')
    const rows = (await report(admin)).feedback.filter((f) => f.externalId?.startsWith('transcript:v1:'))
    assert.equal(rows.length, 2)
    await admin.keyboard.press('Escape')
    console.log('Two reviewed customer transcript quotes imported successfully')
  }
  if (include('duplicates')) {
    const payload = {
      text: 'Please allow shared tasks to be marked as recurring in the calendar.',
      person: 'Dana',
      company: 'Eastbrook',
      email: 'dana@example.org',
    }
    for (const source of ['Zendesk', 'Email']) {
      const res = await admin.request.post(origin + '/api/feedback', { data: { ...payload, source } })
      assert.equal(res.status(), 200)
    }
    await go(admin, 'insights?tab=quality')
    await admin.reload()
    const pair = admin.locator('.qa-pair').filter({ hasText: payload.text }).first()
    await pair.waitFor()
    await audit(admin, 'quality')
    await click(pair, 'Archive other copy')
    await pair.waitFor({ state: 'hidden' })
    const copies = (await report(admin)).feedback.filter((f) => f.email === payload.email)
    assert.equal(copies.length, 2)
    const duplicate = copies.find((f) => f.archived)
    assert.equal(duplicate.duplicateOf, copies.find((f) => !f.archived).id)
    await go(admin, 'feedback/' + duplicate.id)
    await wait(admin, 'View kept report')
    await click(admin, 'Restore')
    await wait(admin, 'Restored to inbox')
    assert.equal((await report(admin)).feedback.find((f) => f.id === duplicate.id).archived, false)
    console.log('Cross-channel duplicate review and restoration passed')
  }
  if (include('quote')) {
    const sample =
      'The dashboard loads very slowly. Sharing charts with contractors also needs separate access controls.'
    const sent = await admin.request.post(origin + '/api/feedback', {
      data: { text: sample, source: 'Interview', person: 'Jordan Davis', themeId: 't1' },
    })
    const f = await sent.json()
    await go(admin, 'feedback/' + f.id)
    await admin.reload()
    await click(admin, 'Highlight a passage')
    const box = admin.getByLabel('Select quote text')
    await box.focus()
    await box.press('Control+End')
    await box.press('Control+Shift+ArrowLeft')
    await box.press('Control+Shift+ArrowLeft')
    await box.press('Control+Shift+ArrowLeft')
    await click(admin, 'Use selected words')
    await admin.getByLabel('Theme for this quote').selectOption('new')
    await admin.getByLabel('New theme name').fill('Delegated chart access')
    await audit(admin, 'highlight')
    await click(admin, 'Save highlight')
    const mark = admin.locator('blockquote mark')
    await mark.waitFor()
    const excerpt = await mark.innerText()
    assert.ok(sample.endsWith(excerpt))
    assert.ok(excerpt.includes('access controls'))
    const result = (await report(admin)).feedback.find((r) => r.id === f.id)
    assert.equal(result.otherThemes.length, 1)
    assert.equal(result.themeId, 't1')
    assert.equal(result.text, sample)
    await go(admin, 'themes/' + result.otherThemes[0])
    await wait(admin, excerpt)
    assert.equal(await admin.locator('.quoted-evidence').innerText(), excerpt)
    console.log('Keyboard highlights, new secondary theme and exact evidence excerpt passed')
  }
  if (include('trends')) {
    await go(admin, 'themes/t1?tab=trends')
    await wait(admin, 'What changed?')
    await admin.locator('.driver-row button').first().scrollIntoViewIfNeeded()
    await audit(admin, 'trends')
    await label(admin, 'Trend breakdown').selectOption('segment')
    await label(admin, 'Trend period').selectOption('14')
    const openCount = admin.locator('.driver-row button:enabled').first()
    const n = Number(await openCount.locator('b').innerText())
    assert.ok(n > 0)
    await openCount.click()
    await admin.locator('.fbrow').first().waitFor()
    assert.ok(admin.url().includes('period=') && admin.url().includes('segment='))
    await wait(admin, n + ' reports')
    console.log('Theme share comparison, segment drivers and exact period drill-down passed')
  }
  if (include('plan')) {
    await go(admin, 'themes?layout=plan')
    await wait(admin, 'Quarterly shortlist')
    const rows = admin.locator('.plan-row:not(.plan-labels)')
    await rows.nth(0).getByRole('checkbox').check()
    await rows.nth(1).getByRole('checkbox').check()
    await label(admin, 'Capacity (person-months)').fill('3')
    await admin.getByText(/over capacity/).waitFor()
    await audit(admin, 'plan')
    await rows
      .filter({ hasText: 'Estimate needed' })
      .first()
      .getByRole('button', { name: 'Estimate', exact: true })
      .click()
    await label(admin, 'Quarterly reach').fill('4000')
    await label(admin, 'Effort (person-months)').fill('1')
    await label(admin, 'Evidence & assumptions').fill('Release planning research.')
    await audit(admin, 'plan-estimate')
    await click(admin, 'Save estimate')
    await wait(admin, 'Planning estimate saved')
    assert.equal(await rows.first().locator('.plan-score b').innerText(), '3,200')
    await admin.reload()
    await wait(admin, 'Quarterly shortlist')
    assert.equal(await admin.locator('.plan-picks button').count(), 2)
    assert.equal(await label(admin, 'Capacity (person-months)').inputValue(), '3')
    console.log('Planning estimates, capacity warning and persistent shortlist link passed')
  }
  if (include('calendar')) {
    await go(admin, 'overview')
    await click(admin, 'Last 30 days')
    await click(admin, 'Custom dates')
    await click(admin, 'Last quarter')
    await audit(admin, 'quarter')
    const reference = (await report(admin)).feedback.find(
      (f) => !f.archived && Date.parse(f.createdAt) < Date.now() - 48 * 3600 * 1000,
    )
    const day = new Date(reference.createdAt).toLocaleDateString('sv-SE')
    await label(admin, 'Start date').fill(day)
    await label(admin, 'End date').fill(day)
    await click(admin, 'Compare dates')
    await admin.locator('.single-day-chart').waitFor()
    await audit(admin, 'day-volume')
    assert.ok(!(await admin.getByText('Today*', { exact: true }).count()))
    await admin.locator('.single-day-chart').click()
    await admin.locator('.fbrow').first().waitFor()
    assert.ok(admin.url().includes('period=' + day))
    await go(admin, 'insights?period=' + day + '&period=' + day)
    await wait(admin, 'Custom dates')
    await click(admin, 'Custom dates')
    await click(admin, 'Last 14 days')
    assert.ok(!admin.url().includes('period='))
    console.log('Quarter shortcut, inclusive single-day summary, drill-down and period reset passed')
  }
  if (include('search')) {
    await go(admin, 'feedback')
    await click(admin, 'Advanced search')
    await label(admin, 'Find feedback').fill('source:Slack -login OR "dashboard"')
    await label(admin, 'Report dates').selectOption('custom')
    await label(admin, 'From').last().fill('2020-01-01')
    await label(admin, 'Through').fill('2090-12-31')
    await audit(admin, 'advanced')
    await click(admin, 'Show results')
    await admin.locator('.fbrow').first().waitFor()
    assert.ok(admin.url().includes('period=2020-01-01'))
    await click(admin, 'Save view')
    await label(admin, 'View name').fill('Filtered feedback')
    await click(admin, 'Save view')
    await click(admin, 'Filtered feedback')
    await click(admin, 'Feedback actions')
    await click(admin, 'Share search')
    const url = await label(admin, 'Internal link').inputValue()
    assert.ok(url.includes('period=2020-01-01') && !url.includes('view='))
    await click(admin, 'Close')
    await admin.goto(url)
    assert.equal(await label(admin, 'Search feedback…').inputValue(), 'source:Slack -login OR "dashboard"')
    await click(admin, 'Custom dates')
    await click(admin, 'All time')
    assert.ok(!admin.url().includes('period='))
    console.log('Advanced search, custom date bounds, saved filters and team link passed')
  }
  if (include('contact')) {
    const data = {
      person: 'Morgan Blake',
      source: 'Help desk',
      text: 'Do you have a fix for the missing dates in the export?',
      url: 'https://example.invalid/help/452',
      followUp: 'Requested',
    }
    const item = await (await admin.request.post(origin + '/api/feedback', { data })).json()
    await go(admin, 'feedback/' + item.id)
    await click(admin, 'Prepare follow-up')
    const record = admin.getByRole('button', { name: 'Record contact' })
    assert.equal(await record.isDisabled(), true)
    await label(admin, 'Start a reply').selectOption('Check a fix')
    assert.ok((await label(admin, 'Draft message').inputValue()).includes('released a change'))
    await label(admin, 'Draft message').fill('Is the new date filter working for you?')
    await label(admin, 'Next step').selectOption('Check in again')
    await label(admin, 'Check-in date').fill('2090-02-05')
    await audit(admin, 'followup')
    await label(admin, 'contacted this customer').check()
    await click(admin, 'Record contact')
    await admin.locator('.contact-dialog').waitFor({ state: 'hidden' })
    const updated = (await report(admin)).feedback.find((f) => f.id === item.id)
    assert.equal(updated.followUpDue, '2090-02-05')
    assert.equal(updated.followUp, 'Requested')
    assert.ok(!JSON.stringify(updated).includes('working for you'))
    await click(admin, 'Prepare follow-up')
    await label(admin, 'contacted this customer').check()
    await click(admin, 'Record contact')
    await admin.locator('.contact-dialog').waitFor({ state: 'hidden' })
    assert.equal((await report(admin)).feedback.find((f) => f.id === item.id).followUp, 'Done')
    await admin.keyboard.press('Escape')
    console.log('Private draft, recorded contact, next check-in and explicit completion passed')
  }
  if (include('claim')) {
    for (let n = 0; n < 6; n++) {
      const result = await admin.request.post(origin + '/api/feedback', {
        data: {
          person: 'Demo ' + n,
          text: 'I had a question about my screen ' + n,
          themeId: null,
          source: 'Claim check',
        },
      })
      assert.equal(result.status(), 200)
    }
    await go(admin, 'work?scope=team&tab=review')
    await admin.reload()
    await wait(admin, 'Team queues')
    await audit(admin, 'team-queues')
    await admin.locator('.workload').filter({ hasText: 'Unassigned' }).getByRole('button').first().click()
    await wait(admin, 'Owner · Unassigned')
    await go(admin, 'feedback?source=Claim+check&reviewed=Needs+review')
    await audit(admin, 'claim')
    await click(admin, 'Claim reports')
    await click(admin, 'Take up to 5 unassigned')
    await wait(admin, 'Feedback details')
    assert.equal(new URLSearchParams(admin.url().split('?')[1]).getAll('batch').length, 5)
    const { user, feedback } = await report(admin)
    assert.equal(feedback.filter((f) => f.source === 'Claim check' && f.ownerId === user.id).length, 5)
    const first = admin.url()
    await click(admin, 'Review and next')
    await admin.waitForURL((u) => u.href !== first)
    await admin.keyboard.press('Escape')
    await wait(admin, '4 reports')
    console.log('Team workload, unassigned review queue and private five-report batch passed')
  }
  if (include('preferences')) {
    const managed = await open(origin)
    await managed.addInitScript(() =>
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('Storage unavailable', 'SecurityError')
        },
      }),
    )
    await managed.goto(origin + '/#/feedback')
    await managed.reload()
    await click(managed, 'Compact rows')
    await managed.getByRole('button', { name: 'Comfortable rows' }).waitFor()
    await managed.locator('.fbrow').first().waitFor()
    await managed.context().close()
    console.log('Workspace and inbox usable with preference storage blocked')
  }
  if (include('inbox')) {
    await go(admin, 'feedback?source=Slack')
    await click(admin, 'Compact rows')
    await admin.reload()
    await wait(admin, 'Source · Slack')
    await admin.getByRole('button', { name: 'Comfortable rows' }).waitFor()
    await audit(admin, 'compact')
    await admin.locator('.fbmain').first().click()
    await wait(admin, 'Feedback details')
    const original = admin.url()
    await admin.keyboard.press('j')
    await admin.waitForURL((u) => u.href !== original)
    await wait(admin, 'Feedback details')
    await audit(admin, 'detail')
    await admin.keyboard.press('k')
    await admin.waitForURL(original)
    await wait(admin, 'Feedback details')
    await click(admin, 'Edit details')
    assert.ok(await admin.getByRole('button', { name: 'Next report (J)', exact: true }).isDisabled())
    await admin.keyboard.press('Escape')
    await click(admin, 'Comfortable rows')
    console.log('Per-account density and filtered keyboard review passed')
  }
  if (include('related')) {
    const create = async (data) => (await admin.request.post(origin + '/api/feedback', { data })).json()
    const text = 'Budget alerts only arrive several hours after the spending limit.'
    const a = await create({ text, themeId: 't1', person: 'Amy', source: 'Help desk' })
    const b = await create({ text, themeId: 't2', person: 'Ben', source: 'Phone' })
    await go(admin, 'feedback/' + a.id)
    await click(admin, 'Find similar feedback')
    await admin.locator('.rel-item').first().waitFor()
    await label(admin, 'Other sources only').check()
    await admin.locator('.rel-item').filter({ hasText: 'Ben' }).getByRole('checkbox').check()
    await audit(admin, 'related')
    await click(admin, 'Link reports')
    await wait(admin, 'Theme details')
    const updated = (await report(admin)).feedback.find((f) => f.id === b.id)
    assert.equal(updated.themeId, 't2')
    assert.ok(updated.otherThemes.includes('t1'))
    await admin.keyboard.press('Escape')
    await go(admin, 'themes')
    await click(admin, 'Find related reports')
    await label(admin, 'Report keyword').fill('neverfoundxyz')
    await click(admin, 'Compare')
    await wait(admin, 'No strong pairs found')
    await audit(admin, 'discover')
    await click(admin, 'Done')
    console.log('Similar reports across sources, non-destructive grouping and scoped discovery passed')
  }
  if (include('sheets')) {
    await go(admin, 'integrations')
    await admin.locator('.provider').filter({ hasText: 'Google Sheets' }).getByRole('button').click()
    await label(admin, 'Spreadsheet ID').fill('1-FictionalSheet')
    await label(admin, 'Tab name').fill('Support')
    await label(admin, 'Company column').fill('a')
    await wait(admin, 'Choose a different column for each field.')
    await label(admin, 'Company column').fill('d')
    await label(admin, 'Rating column').fill('f')
    await label(admin, 'Rating scale').fill('NPS')
    const columns = await admin.locator('input[name=columns]').inputValue()
    assert.equal(columns, 'externalId=A,text=B,company=D,score=F')
    await audit(admin, 'sheet-fields')
    await admin.keyboard.press('Escape')
    console.log('Google Sheets column mapping, validation and compact layout passed')
  }
  if (include('mapping')) {
    await go(admin, 'integrations')
    await admin.locator('.provider').filter({ hasText: 'Custom webhook' }).getByRole('button').click()
    await label(admin, 'Source name').fill('Customer cases')
    const example = JSON.parse(await label(admin, 'Sample event').inputValue())
    await click(admin, 'Match fields')
    await label(admin, 'Rating value').selectOption({ label: 'response.score' })
    await wait(admin, 'Report preview')
    await audit(admin, 'mapper')
    assert.match(await admin.locator('.map-preview').innerText(), /NPS|CSAT/)
    const request = admin.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/sources'))
    await click(admin, 'Create webhook')
    assert.ok(!(await request).postData().includes('alex@example.org'))
    const token = await admin.locator('textarea[aria-label="API key"]').inputValue()
    const post = () =>
      admin.request.post(origin + '/api/v1/feedback', {
        headers: { Authorization: 'Bearer ' + token },
        data: example,
      })
    assert.equal((await post()).status(), 201)
    assert.equal((await post()).status(), 200)
    await click(admin, 'Done')
    const items = (await report(admin)).feedback.filter((f) => f.source === 'Customer cases')
    assert.equal(items.length, 1)
    assert.equal(items[0].rating.value, 3)
    await click(admin, 'Mapping')
    await wait(admin, 'Saved paths')
    await click(admin, 'Load example')
    await click(admin, 'Match fields')
    await click(admin, 'Save mapping')
    await wait(admin, 'Mapping saved for future deliveries')
    console.log('Webhook preview, sample isolation, delivery, duplicate prevention and editing passed')
  }
  if (include('brief')) {
    await go(admin, 'insights?tab=briefs')
    await wait(admin, 'Build a brief')
    await label(admin, 'Title').last().fill('Product council · Weekly customer brief')
    await label(admin, 'Decisions & next steps').fill(
      'Reporting team to reproduce slow dashboards with a large account and compare load time after the next release.',
    )
    await admin.getByRole('button', { name: 'Add quote', exact: true }).first().click()
    await admin.locator('dialog .br-choice').first().click()
    await wait(admin, 'Change quote')
    await audit(admin, 'brief')
    await click(admin, 'Save brief')
    await wait(admin, 'Copy team link')
    const url = admin.url()
    await admin.reload()
    await wait(admin, 'Copy team link')
    const pdf = await admin.pdf({
      path: '.browser/brief.pdf',
      format: 'A4',
      printBackground: true,
      margin: { top: '10mm', bottom: '10mm', left: '10mm', right: '10mm' },
    })
    assert.ok(pdf.byteLength > 25000)
    assert.ok((await admin.locator('.br-quote').textContent()).length > 5)
    await admin.locator('.br-theme-row').first().click()
    await admin.locator('dialog .br-choice').first().click()
    await admin.waitForSelector('dialog.drawer')
    await admin.keyboard.press('Escape')
    await click(admin, 'Archive')
    await wait(admin, 'Restore')
    await click(admin, 'Restore')
    await wait(admin, 'Archive')
    await click(admin, 'New brief')
    await click(admin, 'Team briefs')
    await admin.locator('dialog .br-choice').first().click()
    await wait(admin, 'Copy team link')
    assert.equal(admin.url(), url)
    console.log('Selected quote, team brief, print, supporting evidence and reversible archive passed')
  }
  if (include('work')) {
    await go(admin, 'themes/t1')
    await click(admin, 'Follow')
    await wait(admin, 'Following')
    await admin.keyboard.press('Escape')
    await go(admin, 'themes?layout=board')
    const first = admin.locator('.board-card').first()
    const name = await first.locator('h3').innerText()
    const current = await first.locator('select').inputValue()
    const next = current === 'Planned' ? 'In progress' : 'Planned'
    await first.locator('select').selectOption(next)
    await wait(admin, 'Moved to ' + next)
    const lane = admin.locator('section.board-lane').filter({ hasText: name }).first()
    assert.equal(await lane.getAttribute('aria-label'), next)
    const source = lane
      .locator('.board-card')
      .filter({ has: admin.getByRole('heading', { name, exact: true }) })
    const destination = admin.locator('section.board-lane[aria-label="Exploring"]')
    if (process.env.JOURNEY_DEBUG) {
      admin.on('console', (e) => console.log(e.text()))
      await admin.evaluate(() => {
        for (const t of ['dragstart', 'drop', 'dragend', 'dragover'])
          document.addEventListener(t, (e) =>
            console.log(
              t,
              e.target.tagName,
              e.target.className,
              e.target.closest('article')?.querySelector('h3')?.textContent,
              e.defaultPrevented,
            ),
          )
      })
    }
    const handle = source.locator('.board-meta svg')
    await handle.scrollIntoViewIfNeeded()
    const from = await handle.boundingBox()
    const to = await destination.boundingBox()
    // Drag across the visible part of both columns. Scrolling the target into view
    // after mouse down would place an unrelated card under the mouse.
    const startX = from.x + from.width / 2
    const y = from.y + from.height / 2
    const endX = to.x + to.width / 2
    await admin.mouse.move(startX, y)
    await admin.mouse.down()
    await admin.mouse.move(startX - 12, y, { steps: 5 })
    await admin.mouse.move(endX, y, { steps: 12 })
    await admin.mouse.move(endX - 1, y)
    await admin.mouse.up()

    await wait(admin, 'Moved to Exploring')
    assert.equal((await report(admin)).themes.find((t) => t.title === name).status, 'Exploring')
    await go(admin, 'work?tab=watching')
    await wait(admin, 'Following')
    await go(admin, 'overview')
    await click(admin, 'Next spotlight')
    await click(admin, 'Ask about this')
    await wait(admin, 'In their words')
    await go(admin, 'overview')
    await click(admin, 'Metrics')
    await click(admin, 'NPS / 10')
    await admin.locator('.pulse-keys button').last().click()
    await wait(admin, 'Rating group · Detractor')
    const groups = await admin.locator('.fbcopy').count()
    assert.ok(groups > 0)
    await go(admin, 'customers?tab=companies')
    await click(admin, 'Add company')
    await label(admin, 'Company name').fill('Green River')
    await label(admin, 'Annual recurring revenue').fill('19762')
    await admin.getByLabel('Currency').first().selectOption('INR')
    await click(admin.locator('dialog'), 'Add company')
    await admin.locator('dialog form').waitFor({ state: 'hidden' })
    assert.equal((await report(admin)).accounts.find((a) => a.name === 'Green River').currency, 'INR')
    console.log('Follow, move via menu and drag, ask about a theme, rating drill-down and ARR profile passed')
  }
  assert.deepEqual(problems, [])
  console.log('Journey and layout checks passed', process.argv.includes('--axe') ? 'with axe' : '')
} catch (e) {
  console.error(problems)
  if (active)
    await active
      .screenshot({ path: '.browser/journey-failure-' + (screen || 'all') + '.png' })
      .catch(() => {})
  throw e
} finally {
  await browser.close()
  srv.close()
  app.close()
}
