import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analyze, matchTheme, rankThemes, createMatcher } from '../server/engine.js'

const catalog = [
  ['Slow dashboard loading', 'Reporting'],
  ['More export formats', 'Reporting'],
  ['Slack notification controls', 'Notifications'],
  ['Mobile app crashes', 'Mobile'],
  ['Custom user permissions', 'Security'],
  ['Recurring tasks', 'Workspace'],
  ['Reliable calendar sync', 'Integrations'],
  ['Easier guest access', 'Onboarding'],
  ['Faster project setup', 'Onboarding'],
  ['Search across projects', 'Workspace'],
  ['Flexible seat billing', 'Billing'],
  ['Dark mode', 'Workspace'],
  ['Single sign-on setup', 'Security'],
  ['Bulk task editing', 'Workspace'],
  ['Clearer email digests', 'Notifications'],
  ['Offline access', 'Mobile'],
].map(([title, area]) => ({ id: title, title, area }))

test('each product area and each category can be inferred from an incoming report', () => {
  for (const [text, category, area, sentiment, urgency] of [
    ['I would love to have repeating tasks.', 'Feature request', 'Workspace', 'Neutral', 'Medium'],
    ['We can’t log in. The entire team is blocked!', 'Bug', 'Security', 'Negative', 'Critical'],
    ['The app crashes on my iPhone.', 'Bug', 'Mobile', 'Negative', 'High'],
    ['Our dashboard takes nearly a minute to load.', 'Performance', 'Reporting', 'Negative', 'Medium'],
    [
      'The calendar sync is fantastic but events keep disappearing. It is broken.',
      'Bug',
      'Integrations',
      'Mixed',
      'Medium',
    ],
    ['Inviting a guest is confusing.', 'Usability', 'Onboarding', 'Negative', 'Medium'],
    ['The cost per seat is too high.', 'Pricing', 'Billing', 'Negative', 'Medium'],
    ['I love the new weekly email digest!', 'Praise', 'Notifications', 'Positive', 'Low'],
    ['How do I reset my password?', 'Question', 'Security', 'Neutral', 'Low'],
    ['Received today.', 'Other', 'Other', 'Neutral', 'Low'],
  ]) {
    const item = analyze({ text })
    assert.deepEqual(
      [item.category, item.area, item.sentiment, item.urgency],
      [category, area, sentiment, urgency],
      text,
    )
    assert.ok(item.title && item.title.length <= 80)
    assert.ok(Array.isArray(item.tags))
  }
})

test('negation, hypotheticals and mixed opinions affect sentence polarity', () => {
  for (const [text, sentiment] of [
    ["It's not good.", 'Negative'],
    ['We would love to see a night theme.', 'Neutral'],
    ['CSV export would be great.', 'Neutral'],
    ['Not a bad update!', 'Positive'],
    ['No longer crashes on my phone.', 'Positive'],
    ['I love the charts but the dashboard is so slow.', 'Mixed'],
    ['This is not intuitive at all.', 'Negative'],
    ["I can't save edits.", 'Negative'],
    ['It doesn’t work.', 'Negative'],
    ['No more errors.', 'Positive'],
    ['This is not really great.', 'Negative'],
  ])
    assert.equal(analyze({ text }).sentiment, sentiment, text)
  assert.equal(analyze({ text: 'Not urgent, the app no longer crashes.' }).urgency, 'Low')
  assert.equal(analyze({ text: 'Charged me twice.' }).category, 'Bug')
  assert.equal(analyze({ text: 'Our exports are timing out.' }).category, 'Performance')
})

test('a stated renewal risk and an outage are distinguished from ordinary questions', () => {
  const atRisk = analyze({ text: 'At this price we won’t renew.' })
  assert.equal(atRisk.urgency, 'High')
  assert.equal(atRisk.sentiment, 'Negative')
  assert.ok(atRisk.tags.includes('Churn risk'))
  assert.ok(!analyze({ text: 'How can I cancel a subscription?' }).tags.includes('Churn risk'))
  assert.equal(analyze({ text: 'The whole site is down.' }).urgency, 'Critical')
  assert.equal(analyze({ text: 'I can’t sign up.' }).area, 'Onboarding')
  const blocked = analyze({ text: 'I cannot read the controls with my screen reader.' })
  assert.equal(blocked.category, 'Usability')
  assert.ok(blocked.tags.includes('Accessibility'))
})

test('title and tags use the subject when useful and omit common contact strings', () => {
  const item = analyze({ title: 'RE: Fwd: Outlook calendar sync', text: 'It stopped working yesterday.' })
  assert.equal(item.title, 'Outlook calendar sync')
  assert.equal(item.category, 'Bug')
  assert.equal(item.area, 'Integrations')
  assert.ok(item.tags.includes('Outlook') && item.tags.includes('Calendar'))
  const request = analyze({
    title: 'Feedback',
    text: 'Hello team! Please add dark mode. We would use it every evening.',
  })
  assert.equal(request.title, 'Dark mode')
  const long = analyze({
    text: 'Email pm@test.example https://acme.example/demo +1 800 555 1234 ' + 'camera '.repeat(1400),
  })
  assert.doesNotMatch(long.title, /@|https|555/)
  assert.ok(long.title.length <= 80)
  assert.equal(analyze({}).title, 'New feedback')
})

test('different expressions of each core issue match by content with no example quotes', () => {
  for (const [text, expected] of [
    ['Our overview takes ages to open.', 'Slow dashboard loading'],
    ['Can we download reports as spreadsheets?', 'More export formats'],
    ['Please let me mute Slack pings.', 'Slack notification controls'],
    ['It keeps crashing on my iPhone.', 'Mobile app crashes'],
    ['Could we define granular access rights?', 'Custom user permissions'],
    ['Can my to-dos repeat every Tuesday?', 'Recurring tasks'],
    ['Outlook calendar is no longer syncing.', 'Reliable calendar sync'],
    ['Clients struggle to join the board.', 'Easier guest access'],
    ['Please simplify project setup.', 'Faster project setup'],
    ['I need a global search.', 'Search across projects'],
    ['Per user prices are so high.', 'Flexible seat billing'],
    ['Can you add a night theme?', 'Dark mode'],
    ['Could you support SAML?', 'Single sign-on setup'],
    ['Please let us change tasks in batches.', 'Bulk task editing'],
    ['I hate the daily email summary.', 'Clearer email digests'],
    ['I need this to work without internet on field visits.', 'Offline access'],
  ]) {
    const match = matchTheme({ text }, catalog)
    assert.equal(match.themeId, expected, text)
    assert.ok(match.score > 0 && match.score <= 1 && match.reasons.some((s) => s.includes('title')))
  }
})

test('novel subjects match across sources without a predefined topic list', () => {
  for (const [a, b] of [
    ['I need to scan inventory barcodes in the warehouse', 'Barcode scanning for inventory would help.'],
    ['Invoice printing please', 'I want to print invoices directly.'],
    ['Our team needs the ability to sort invoices by due date', 'Please add invoice due date sorting.'],
    ['Can you back up the workspace nightly?', 'Add automatic backups every night.'],
    ['Would like custom domains for the customer portal', 'Customer portals with a custom domain, please.'],
    ['Please integrate with Figma', 'I need a Figma integration.'],
    ['Auto-save my drafts while editing', 'Please autosave drafts.'],
    ['I would like to reorder table columns.', 'Please allow column rearrangement in tables.'],
    ['Could I schedule a weekly CSV report for Finance?', 'Our team needs automatic weekly CSV exports.'],
    ['Assign multiple people to a task', 'Can we add more than one assignee to tasks?'],
    ['Our app crashes every time I open it.', 'App crashes on launch.'],
  ]) {
    const topic = { id: 'new', title: analyze({ text: a }).title, examples: [a] }
    assert.equal(matchTheme({ text: b }, [topic]).themeId, 'new', a + ' / ' + b)
  }
})

test('different symptoms, actions, channels and generic overlap remain separate', () => {
  for (const [a, b] of [
    ['My mobile app crashes', 'Our phone app is slow'],
    ['Export CSV data', 'Import CSV data'],
    ['Please add PDF export', 'Please add CSV export'],
    ['Slack notification controls', 'Email notification controls'],
    ['Slack reminder preferences', 'Slack notifications are broken'],
    ['Jira integration stopped working', 'Slack integration stopped working'],
    ['Missing video thumbnails on my phone', 'Mobile videos have no audio'],
    ['Trying to add a new payment card', "I can't remove my payment card"],
    ['Export to Excel', 'Excel downloads keep timing out'],
    ['Viewer permissions on iPhone are broken', 'The Android app is broken'],
    ['Figma comments are not loading', 'I cannot post comments from Figma'],
    ['Great product, thanks', 'Great product, thanks'],
    ['I want dark mode', 'I want to edit themes'],
    ['Our users love it', 'Users love the new app'],
  ])
    assert.equal(matchTheme({ text: b }, [{ id: 'other', title: a }]).themeId, null, a + ' / ' + b)
})

test('match against descriptions and evidence even when a PM has renamed a theme', () => {
  const renamed = { id: 'one', title: 'Field team priority', description: 'Inventory barcode scanning' }
  const byDescription = matchTheme({ text: 'Scan inventory barcodes' }, [renamed])
  assert.equal(byDescription.themeId, 'one')
  assert.match(byDescription.reasons[0], /description/)
  const byEvidence = matchTheme({ text: 'Scan inventory barcodes' }, [
    { ...renamed, description: '', examples: ['Scanning inventory barcodes'] },
  ])
  assert.equal(byEvidence.themeId, 'one')
  assert.match(byEvidence.reasons[0], /example/)
})

test('two plausible themes require review and do not silently pick the first', () => {
  const themes = [
    { id: 'A', title: 'Inventory barcode scanning' },
    { id: 'B', title: 'Scan inventory barcodes' },
  ]
  const input = { text: 'Could we scan warehouse inventory barcodes?' }
  assert.equal(rankThemes(input, themes).length, 2)
  assert.equal(rankThemes(input, themes, 1).length, 1)
  const result = matchTheme(input, themes)
  assert.equal(result.themeId, null)
  assert.match(result.reasons[0], /similarly close/)
  assert.equal(matchTheme(input, themes.reverse()).themeId, null)
  assert.equal(matchTheme(input, []).themeId, null)
  assert.equal(matchTheme({}, themes).themeId, null)
})

test('batch matching uses current examples and latest title, with independent caches', () => {
  const match = createMatcher()
  const input = { text: 'Scan inventory barcodes' }
  const theme = { id: 'a', title: 'Phone errors', examples: [] }
  assert.equal(match(input, [theme]).themeId, null)
  theme.examples.push('Inventory barcode scanning')
  assert.deepEqual(match(input, [theme]), matchTheme(input, [theme]))
  assert.equal(match(input, [theme]).themeId, 'a')
  theme.examples = []
  assert.equal(match(input, [theme]).themeId, null)
  theme.title = 'Scan inventory barcodes'
  assert.equal(match(input, [theme]).themeId, 'a')
  assert.equal(createMatcher()(input, []).themeId, null)
})
