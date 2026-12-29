import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  callDetails,
  maskContacts,
  parseTranscript,
  transcriptItems,
  isSmallTalk,
} from '../shared/transcript.js'
import { dayKey } from '../shared/model.js'
import { openStore } from '../server/store.js'
import { analyze } from '../server/engine.js'
import { ingest } from '../server/workflow.js'

function turns(raw) {
  return parseTranscript(raw).quotes.map((q) => [q.time, q.speaker, q.text])
}

test('masking changes selected text without transmitting the original or damaging short figures', async () => {
  const d = draft('Customer: Contact maya+qa@example.com or +91 98765 43210 about 5 exports for $300.')
  const q = d.quotes[0]
  q.unmasked = q.text
  q.text = maskContacts(q.text)
  const items = await transcriptItems(d)
  assert.equal(items[0].text, 'Contact [email] or [number] about 5 exports for $300.')
  assert.doesNotMatch(JSON.stringify(items), /maya\+qa|98765/)
  assert.equal(maskContacts('(415) 555-0123 and 2025-04-01'), '[number] and 2025-04-01')
})

test('group interview speakers can each have different customer metadata', async () => {
  const d = draft('Speaker A: We need PDF reports.\nSpeaker B: We need Excel support.')
  d.details.company = 'Umbrella'
  d.details.segment = 'Enterprise'
  d.profiles.get('Speaker B').company = 'Oak'
  d.profiles.get('Speaker B').segment = 'SMB'
  d.profiles.get('Speaker B').person = 'Taylor'
  d.quotes.forEach((q) => (q.selected = true))
  const items = await transcriptItems(d)
  assert.deepEqual(
    items.map((f) => [f.person, f.company, f.segment]),
    [
      ['', 'Umbrella', 'Enterprise'],
      ['Taylor', 'Oak', 'SMB'],
    ],
  )
})

const raw = [
  '[00:10] Interviewer: Private roadmap prompt',
  '[00:17] Maya Chen (Customer): We need a weekly PDF export of our reports.',
  '[00:30] Interviewer: Who reviews them?',
  '[00:37] Maya Chen (Customer): The mobile app crashes whenever I open it.',
  '[00:48] Maya Chen (Customer): Thank you!',
].join('\n')
function draft(text = raw) {
  const { quotes, profiles } = parseTranscript(text)
  return { original: quotes, profiles, quotes: quotes.map((q) => ({ ...q })), details: {} }
}

test('customer labels preselect quotes while interviewer, unknown speakers and small talk stay opt-in', () => {
  const { quotes, profiles } = parseTranscript(
    '\ufeff' + raw.replace(/\n/g, '\r\n') + '\r\nSpeaker 1: Noted.\r\nCustomer Success: Good to hear.',
  )
  assert.deepEqual(
    quotes.map((q) => q.selected),
    [false, true, false, true, false, false, false],
  )
  assert.equal(profiles.get('Maya Chen (Customer)').person, 'Maya Chen')
  assert.equal(profiles.get('Speaker 1').person, '')
  assert.equal(quotes[4].noise, true)
  assert.equal(isSmallTalk('Thanks for adding the approval flows!'), false)
  assert.equal(isSmallTalk('Yes, but the button disappeared.'), false)
  assert.equal(isSmallTalk('[inaudible]'), true)
  assert.equal(isSmallTalk('No.'), false)
})

test('reads meeting transcript headings, wrapped lines, ranged offsets, time after name and URLs', () => {
  assert.deepEqual(
    turns(
      [
        'Jamie Sales  0:00',
        'Any issues?',
        'Customer 1 (00:05): First we needed',
        'additional seats.',
        '客服：[00:15.20] 需要些什么？',
        '[00:21 - 00:26] العميل: يرجى إضافة اللغة العربية.',
        'José Silva\t1:23: The docs link is broken.',
        'https://example.com/help',
        'Speaker 2 00:31 We use the Android version.',
        'María     00:33    - We met at 8:20 yesterday.',
        'Customer 0:45',
        '4 o’clock is late.',
        'Customer: 4:00 PM is too late.',
        '01:23:45.015 — [Client] Save my views.',
        'I have a problem.',
      ].join('\n'),
    ),
    [
      ['00:00', 'Jamie Sales', 'Any issues?'],
      ['00:05', 'Customer 1', 'First we needed additional seats.'],
      ['00:15.200', '客服', '需要些什么？'],
      ['00:21', 'العميل', 'يرجى إضافة اللغة العربية.'],
      ['01:23', 'José Silva', 'The docs link is broken. https://example.com/help'],
      ['00:31', 'Speaker 2', 'We use the Android version.'],
      ['00:33', 'María', 'We met at 8:20 yesterday.'],
      ['00:45', 'Customer', '4 o’clock is late.'],
      ['', 'Customer', '4:00 PM is too late.'],
      ['01:23:45.015', 'Client', 'Save my views. I have a problem.'],
    ],
  )
})

test('unattributed paragraphs remain anonymous and need manual selection', async () => {
  const d = draft('Flights are missing.\nThe list is blank.\n\nWe also need SMS reminders.')
  assert.deepEqual(
    d.quotes.map((q) => [q.speaker, q.text, q.selected]),
    [
      ['', 'Flights are missing. The list is blank.', false],
      ['', 'We also need SMS reminders.', false],
    ],
  )
  await assert.rejects(transcriptItems(d), /1 and 500/)
  d.quotes[1].selected = true
  const [entry] = await transcriptItems(d)
  assert.equal(entry.title, 'Interview · Quote 2')
  assert.equal(entry.person, '')
  assert.equal(entry.createdAt, undefined)
})

test('WebVTT metadata, voice markup, timing settings and nearby caption fragments resolve to customer turns', () => {
  const input = [
    'WEBVTT - team meeting',
    'Language: en',
    '',
    'NOTE editor only',
    'discussion about customer',
    '',
    'STYLE',
    '::cue { color: red; }',
    '',
    'phrase1',
    '00:00:02.200 --> 00:00:06.000 align:start',
    '<v Agent>What happened?</v>',
    '',
    'phrase2',
    '00:00:07.200 --> 00:00:08.900',
    '<v.a Customer>All <i>reports</i> &amp;</v>',
    '',
    'phrase3',
    '00:00:09.000 --> 00:00:12.100',
    '<v Customer>saved filters',
    'are gone.</v>',
    '',
    '00:00:13.200 --> 00:00:14.100',
    '<v Agent>Is the error on the web?</v><v Customer>Only on mobile.</v>',
  ].join('\n')
  assert.deepEqual(turns(input), [
    ['00:02.200', 'Agent', 'What happened?'],
    ['00:07.200', 'Customer', 'All reports & saved filters are gone.'],
    ['00:13.200', 'Agent', 'Is the error on the web?'],
    ['00:13.200', 'Customer', 'Only on mobile.'],
  ])
})

test('SRT accepts comma milliseconds, multiple speakers, dash dialogue and shorthand adjacent cue blocks', () => {
  const input = [
    '1',
    '00:00:01,000 --> 00:00:02,600',
    '- Agent: How is the app?',
    '- Customer: It is slow.',
    '2',
    '00:00:03,000 --> 00:00:06,000',
    '<i>Customer:</i> Our budget is tight.',
    '',
    '3',
    '00:01:02,550 --> 00:01:05,000',
    '- Hello',
    '- Welcome back',
  ].join('\r\n')
  assert.deepEqual(turns(input), [
    ['00:01', 'Agent', 'How is the app?'],
    ['00:01', 'Customer', 'It is slow.'],
    ['00:03', 'Customer', 'Our budget is tight.'],
    ['01:02.550', '', 'Hello'],
    ['01:02.550', '', 'Welcome back'],
  ])
})

test('rejects empty input, malformed captions and oversized previews without truncating the results', () => {
  for (const text of [
    ' ',
    '\0binary',
    'WEBVTT\n\n',
    'WEBVTT\n\nA bad block',
    '00:03 --> 00:02\nHi',
    '00:65 --> 00:67\nBad',
    '00:63:00 --> 01:04:00\nBad',
  ])
    assert.throws(() => parseTranscript(text))
  assert.throws(() => parseTranscript('旅'.repeat(333334)), /1 MB/)
  assert.throws(() => parseTranscript('Customer: A\n'.repeat(4001)), /4,000 quotes/)
  assert.throws(
    () => parseTranscript(Array.from({ length: 81 }, (_, i) => 'Participant ' + i + ': A').join('\n')),
    /80 speakers/,
  )
})

test('quote metadata, redactions and requested identities are preserved, excluded material stays local', async () => {
  const d = draft()
  d.details = {
    name: 'Reporting session',
    company: 'Maple',
    segment: 'Enterprise',
    source: 'Sales call',
    date: '2024-03-02',
    url: 'https://calls.example.com/one?clip=2#details',
    reference: 'private-id',
  }
  d.profiles.get('Maya Chen (Customer)').email = 'maya@example.com'
  d.quotes[1].text = ' We need an export. '
  d.quotes[3].selected = false
  const items = await transcriptItems(d)
  assert.equal(items.length, 1)
  const [item] = items
  assert.equal(item.title, 'Reporting session · 00:17')
  assert.equal(item.person, 'Maya Chen')
  assert.equal(item.email, 'maya@example.com')
  assert.equal(item.url, d.details.url)
  assert.equal(item.company, 'Maple')
  assert.equal(item.segment, 'Enterprise')
  assert.equal(item.source, 'Sales call')
  assert.equal(dayKey(item.createdAt), '2024-03-02')
  assert.equal(item.text, 'We need an export.')
  assert.match(item.externalId, /^transcript:v1:[\da-f]{64}:1$/)
  assert.doesNotMatch(
    JSON.stringify(items),
    /Interviewer|Private roadmap|crashes|Thank you|private-id|weekly PDF/,
  )
})

test('stable identity survives batching, whitespace, selection or profile changes and quote edits', async () => {
  const first = await transcriptItems(draft())
  const second = draft(raw.replace('weekly PDF', 'weekly    PDF').replaceAll('\n', '\r\n'))
  second.quotes[1].selected = false
  second.quotes[3].text = 'Some wording was removed.'
  second.details.source = 'Zoom'
  second.profiles.get('Maya Chen (Customer)').person = 'Maya'
  assert.equal((await transcriptItems(second))[0].externalId, first[1].externalId)
  second.details.reference = 'Distinct ID for an identical call'
  assert.notEqual((await transcriptItems(second))[0].externalId, first[1].externalId)
  const repeated = await transcriptItems(draft('Customer: The app stalls.\nCustomer: The app stalls.'))
  assert.notEqual(repeated[0].externalId, repeated[1].externalId)
})

test('invalid dates, links, quote lengths, email, batch and payload sizes are rejected locally', async () => {
  for (const url of [
    'https://user:pass@example.com',
    'file:///D:/call',
    '//example.com',
    'javascript:alert(1)',
    'https:\\bad.test',
    'https://a/\nfoo',
    'https://site.test/' + 'x'.repeat(2050),
  ])
    assert.throws(() => callDetails({ url }), /HTTP/)
  for (const date of ['2025-02-29', '2024-13-01', '3000-01-01', 'invalid'])
    assert.throws(() => callDetails({ date }), /call date/)
  const d = draft()
  d.quotes[1].text = ''
  await assert.rejects(transcriptItems(d), /Quote 2/)
  d.quotes[1].text = 'a'.repeat(20001)
  await assert.rejects(transcriptItems(d), /20,000/)
  d.quotes[1].text = 'A'
  d.profiles.get('Maya Chen (Customer)').email = 'invalid email'
  await assert.rejects(transcriptItems(d), /email/)
  const big = draft('Customer: Many quotes here.\n'.repeat(501))
  await assert.rejects(transcriptItems(big), /1 and 500/)
  assert.equal((await transcriptItems({ ...big, quotes: big.quotes.slice(0, 500) })).length, 500)
  for (const q of big.quotes) q.text = 'b'.repeat(7000)
  await assert.rejects(transcriptItems({ ...big, quotes: big.quotes.slice(0, 500) }), /3 MB/)
})

test('ingest assigns suggested topics from speech, skips replay and keeps original call context', async (t) => {
  const store = openStore(':memory:')
  t.after(() => store.db.close())
  const first = draft()
  first.details.name = 'Billing invoice errors and Slack integration'
  const items = await transcriptItems(first)
  const add = (rows) => ingest(store, 'sample', rows, { actor: 'Analyst', origin: 'csv' })
  assert.equal(add(items.slice(1)).created, 1)
  const retry = add(items)
  assert.deepEqual([retry.created, retry.duplicates], [1, 1])
  const scope = store.scope('sample')
  assert.equal(scope.list('feedback').length, 2)
  for (const { id } of retry.results) {
    const row = scope.requireRecord('feedback', id)
    assert.match(row.title, /Billing invoice errors/)
    assert.equal(row.source, 'Interview')
    assert.equal(row.reviewed, false)
    const expected = analyze({ text: row.text, title: '' })
    assert.equal(row.suggestedTitle, expected.title)
    assert.equal(row.area, expected.area)
  }
  assert.equal(scope.list('theme').length, 0)
})
