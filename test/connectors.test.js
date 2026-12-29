import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, verify } from 'node:crypto'
import {
  ConnectorError,
  normalize,
  providers,
  pull,
  validateConfig,
  validateRating,
} from '../server/connectors.js'
import { openStore } from '../server/store.js'
import { ingest } from '../server/workflow.js'
import { totalPeople } from '../shared/model.js'

const slack = { workspace: 'example', channel: 'C0123', token: 'xoxb-test' }
const zendesk = { subdomain: 'example', token: 'example-auth-token' }
const intercom = { appId: 'app42', region: 'eu', token: 'example-access-token' }
const github = { repository: 'example/product' }
const freshdesk = { subdomain: 'demo-support', token: 'agent-example-token' }
const hubspot = { token: 'demo-hubspot-token', portalId: '81234567' }
const typeform = { formId: 'xY45Qz', token: 'typeform-test-token' }
const appstore = { appId: '123456789', keyId: 'A12BC345DE', issuerId: 'bf123456-9965-a4f7-0300-76e255b3ab58' }
const dateAgo = (seconds) => new Date(Date.now() - seconds * 1000).toISOString()
const json = (body, headers = {}) => Response.json(body, { headers })

// Record outbound requests without touching the network, including across retries.
function responses(...list) {
  const calls = []
  return {
    calls,
    async fetch(url, init) {
      calls.push({ url: new URL(url), ...init })
      const response = list.shift()
      if (response instanceof Error) throw response
      return response || new Response('Unexpected request', { status: 400 })
    },
  }
}

test('Linear uses a read-only paged team query, filters labels and preserves an overlapping cursor', async () => {
  const cfg = { teamId: '9cfb482a-81e3-4154-b5b9-2c805e70a02d', token: 'test-linear-key', label: 'Feedback' }
  const item = {
    id: 'issue-a',
    url: 'https://linear.app/org/issue/ABC-1',
    title: 'Dashboard crash',
    description: 'It closes when I export.',
    createdAt: dateAgo(100),
    updatedAt: dateAgo(90),
    labels: { nodes: [{ name: 'feedback' }, { name: 'Bug' }] },
    creator: { name: 'Staff' },
  }
  const response = (nodes, hasNextPage = true) =>
    json({ data: { team: { issues: { nodes, pageInfo: { hasNextPage, endCursor: 'second' } } } } })
  const mock = responses(
    response([item, { ...item, id: 'b', labels: { nodes: [] } }]),
    response([{ ...item, id: 'older', updatedAt: dateAgo(35 * 86400) }]),
    json({ errors: [{ message: 'private provider data' }] }),
  )
  const a = await pull('linear', cfg, null, mock)
  assert.equal(a.items.length, 1)
  assert.equal(a.items[0].category, 'Bug')
  assert.ok(!a.items[0].person)
  assert.equal(a.cursor.after, 'second')
  assert.equal(mock.calls[0].url.href, 'https://api.linear.app/graphql')
  assert.equal(mock.calls[0].headers.Authorization, cfg.token)
  assert.equal(JSON.parse(mock.calls[0].body).variables.team, cfg.teamId)
  assert.ok(!mock.calls[0].body.includes('mutation'))
  const b = await pull('linear', cfg, a.cursor, mock)
  assert.equal(JSON.parse(mock.calls[1].body).variables.after, 'second')
  assert.equal(b.items.length, 0)
  assert.equal(b.hasMore, false)
  assert.equal(b.cursor.since, a.cursor.started - 120)
  await assert.rejects(
    pull('linear', cfg, b.cursor, mock),
    (e) => e.code === 'linear_query' && !e.message.includes('private'),
  )
  assert.throws(() => validateConfig('linear', { ...cfg, teamId: 'invalid' }))
})
test('provider definitions are public, declarative and have no credential defaults', () => {
  assert.deepEqual(providers.map((p) => p.id).sort(), [
    'appstore',
    'freshdesk',
    'github',
    'googleplay',
    'googlesheets',
    'hubspot',
    'intercom',
    'jira',
    'linear',
    'slack',
    'typeform',
    'zendesk',
  ])
  for (const { fields, docsUrl } of providers) {
    assert.ok(fields.find((field) => field.name === 'token')?.secret)
    assert.ok(!fields.some((field) => field.value))
    assert.equal(new URL(docsUrl).protocol, 'https:')
  }
  assert.deepEqual(
    validateConfig('github', { ...github, token: '', baseUrl: 'https://invalid.example/' }),
    github,
  )
  assert.deepEqual(validateConfig('slack', { ...slack, workspace: ' EXAMPLE ', channel: 'c0123' }), slack)
  assert.equal(validateConfig('intercom', { ...intercom, region: '' }).region, 'us')
})

test('configuration rejects untrusted destinations, redirects by input, header mixing and unsupported providers before fetch', async () => {
  const mock = responses()
  for (const [provider, config] of [
    ['api', {}],
    ['__proto__', {}],
    ['toString', {}],
    ['zendesk', { ...zendesk, subdomain: 'example.invalid/#' }],
    ['zendesk', { ...zendesk, subdomain: 'acme.zendesk.com' }],
    ['zendesk', { ...zendesk, email: 'token:malformed@example.com' }],
    ['slack', { ...slack, token: 'token\r\nExample: Y' }],
    ['slack', { ...slack, channel: 'D000001' }],
    ['slack', { ...slack, workspace: 'a/b' }],
    ['intercom', { ...intercom, region: 'eu.example.invalid/' }],
    ['intercom', { ...intercom, appId: '../foo' }],
    ['github', { repository: '../test' }],
    ['github', { repository: 'example/..' }],
    ['github', { repository: 'example/test?foo' }],
    ['github', { repository: 'example/test', token: {} }],
    ['freshdesk', { ...freshdesk, subdomain: 'invalid.example#' }],
    ['freshdesk', { ...freshdesk, token: 'key:X' }],
    ['typeform', { ...typeform, formId: '../test' }],
    ['typeform', { ...typeform, region: 'invalid.example' }],
    ['typeform', { ...typeform, ratingField: 'a', ratingKind: 'NPS', ratingMax: '5' }],
    ['typeform', { ...typeform, ratingField: 'a', ratingKind: 'Score' }],
    ['typeform', { ...typeform, ratingKind: 'NPS' }],
    ['typeform', { ...typeform, ratingField: 'comment', ratingKind: 'CES', textField: 'comment' }],
    ['hubspot', { ...hubspot, portalId: 'https://example.invalid' }],
    ['hubspot', { ...hubspot, contactDetails: 'include' }],
    ['appstore', { ...appstore, token: 'invalid-key' }],
  ]) {
    await assert.rejects(pull(provider, config, null, mock), { code: 'invalid_config', status: 400 })
  }
  assert.equal(mock.calls.length, 0)
})

test('API normalization preserves external IDs, customer and classification metadata and drops unknown properties', () => {
  const fields = {
    text: 'Bitte CSV-Export hinzufügen.',
    category: 'Feature request',
    person: 'Klara',
    title: 'CSV request',
    urgency: 'High',
    sentiment: 'Neutral',
    area: 'Reporting',
    company: 'Example',
    email: 'klara@example.org',
    segment: 'Enterprise',
    url: 'https://example.org/path?q=4',
    tags: ['usage', 'data'],
  }
  assert.deepEqual(
    normalize('api', {
      ...fields,
      id: 123,
      tags: [' usage ', 'usage', 'data'],
      createdAt: '2026-05-09T12:00:00+05:30',
      token: 'excluded',
      ownerId: 'admin',
      themeId: 'reserved',
    }),
    { ...fields, externalId: '123', createdAt: '2026-05-09T06:30:00.000Z' },
  )
  assert.deepEqual(normalize('api', { externalId: ' 0001 ', text: ' ok ' }), {
    externalId: '0001',
    text: 'ok',
  })
})

test('invalid API entries are actionable and never include user input or credentials in errors', () => {
  const base = { text: 'Please help', externalId: 'record-1' }
  for (const bad of [
    { text: ' \n ' },
    { text: {} },
    { text: 'a'.repeat(20001) },
    { externalId: '' },
    { externalId: 'a'.repeat(301) },
    { externalId: 2 ** 55 },
    { url: 'javascript:sentinel()' },
    { url: 'https://sentinel@example.org/' },
    { tags: 'sentinel' },
    { tags: ['a'.repeat(61)] },
    { tags: Array(21).fill('x') },
    { createdAt: 'bad' },
    { createdAt: '2026-02-30' },
    { createdAt: '2026-01-01T01:00' },
    { person: { name: 'sentinel' } },
    { email: 'sentinel' },
  ]) {
    assert.throws(
      () => normalize('api', { ...base, ...bad }),
      (error) =>
        error instanceof ConnectorError &&
        error.code === 'invalid_record' &&
        !error.message.includes('sentinel'),
    )
  }
  assert.throws(() => normalize('unknown', base), { code: 'invalid_provider' })
})

test('native metadata is bounded without splitting surrogate pairs, and source text stays plain', () => {
  const labels = Array.from({ length: 40 }, (_, i) => i + '-'.repeat(100))
  const issue = normalize('github', {
    id: 14,
    title: 'A'.repeat(299) + '🙃',
    body_text: 'X'.repeat(19998) + '🙏 and more',
    labels,
  })
  assert.equal(issue.tags.length, 20)
  assert.equal(issue.tags[0].length, 60)
  assert.equal(issue.title, 'A'.repeat(299) + '…')
  assert.equal(issue.text, 'X'.repeat(19998) + '…')
  assert.equal(
    normalize('intercom', {
      id: '5',
      source: { body: '<p>Alpha<br>Bravo</p><a href="https://example.org">Details</a>' },
    }).text,
    'Alpha\nBravo\nDetails',
  )
  assert.equal(normalize('intercom', { id: '7', source: { delivered_as: 'outbound', body: 'Hello!' } }), null)
})

test('Slack pages progress back through time, resume from newest timestamp, skip bots, threads and service events', async () => {
  const first = {
    ts: '1800000001.000021',
    user: 'U1',
    type: 'message',
    text: 'Fast &amp; clear <https://example.org|reports>',
  }
  const mock = responses(
    json({
      ok: true,
      messages: [
        first,
        { ts: '1800000001.000020', text: 'service', bot_id: 'bot' },
        { ts: '1800000000.999999', text: 'joined', subtype: 'channel_join' },
        { ts: '1800000000.000001', text: 'thread', thread_ts: '1799999999.111111' },
      ],
      has_more: true,
      response_metadata: { next_cursor: 'opaque-timestamp' },
    }),
    json({
      ok: true,
      messages: [
        { ts: '1799999999.322123', user: 'U2', user_profile: { real_name: 'Jane' }, text: 'Thanks!' },
      ],
      has_more: false,
    }),
    json({ ok: true, messages: [] }),
  )
  const page = await pull('slack', slack, null, mock)
  const older = await pull('slack', slack, JSON.parse(JSON.stringify(page.cursor)), mock)
  const incremental = await pull('slack', slack, older.cursor, mock)
  const [one, two, three] = mock.calls
  assert.equal(one.url.origin + one.url.pathname, 'https://slack.com/api/conversations.history')
  assert.equal(one.url.searchParams.get('limit'), '15')
  assert.ok(!one.url.href.includes(slack.token))
  assert.equal(one.headers.Authorization, 'Bearer ' + slack.token)
  assert.equal(page.hasMore, true)
  assert.equal(page.items.length, 1)
  const [item] = page.items
  assert.equal(item.person, 'U1')
  assert.equal(item.externalId, 'C0123:1800000001.000021')
  assert.equal(item.url, 'https://example.slack.com/archives/C0123/p1800000001000021')
  assert.equal(item.text, 'Fast & clear reports')
  assert.equal(item.createdAt, new Date(1800000001000).toISOString())
  assert.equal(two.url.searchParams.get('oldest'), one.url.searchParams.get('oldest'))
  assert.equal(two.url.searchParams.get('latest'), '1800000000.000001')
  assert.equal(older.items[0].person, 'Jane')
  assert.equal(older.hasMore, false)
  assert.equal(three.url.searchParams.get('oldest'), first.ts)
  assert.equal(three.url.searchParams.has('latest'), false)
  assert.deepEqual(incremental.cursor, older.cursor)
  assert.equal(
    normalize('slack', { event: { ...first, channel: slack.channel } }).externalId,
    item.externalId,
  )
})

test('Slack checks ok even on HTTP 200 and handles empty cursor pages without losing progress', async () => {
  const mock = responses(
    json({ ok: true, messages: [], response_metadata: { next_cursor: 'opaque+/' } }),
    json({ ok: true, messages: [{ ts: '1800000001.000100', user: 'U9', text: 'Hello' }] }),
    json({ ok: false, error: 'not_in_channel' }),
    json({ ok: false, error: 'ratelimited' }),
    json({ ok: false, error: 'sensitive-message' }),
  )
  const empty = await pull('slack', slack, null, mock)
  assert.equal(empty.hasMore, true)
  const page = await pull('slack', slack, empty.cursor, mock)
  assert.equal(mock.calls[1].url.searchParams.get('cursor'), 'opaque+/')
  assert.equal(page.cursor.oldest, '1800000001.000100')
  await assert.rejects(pull('slack', slack, null, mock), { code: 'access_denied' })
  await assert.rejects(pull('slack', slack, null, mock), { code: 'rate_limit', retryAfter: 60 })
  await assert.rejects(
    pull('slack', slack, null, mock),
    (error) => !error.message.includes('sensitive-message'),
  )
})

test('Zendesk cursor export uses OAuth or API token, sideloads customer data, ignores deletion and never follows after_url', async () => {
  const ticket = {
    id: 25,
    subject: 'Bug',
    description: 'Reports freeze',
    requester_id: 9,
    priority: 'urgent',
    tags: ['export'],
  }
  const mock = responses(
    json({
      after_cursor: 'abcd+xyz/',
      after_url: 'https://invalid.example/test',
      end_of_stream: false,
      tickets: [ticket, { ...ticket, id: 87, status: 'deleted' }],
      users: [{ id: 9, email: 'j@example.org', name: 'Jane', organization_id: 17 }],
      organizations: [{ id: 17, name: 'Acme' }],
    }),
    json({ tickets: [], after_cursor: 'complete', end_of_stream: true }),
    json({ tickets: [], after_cursor: 'complete', end_of_stream: true }),
  )
  const page = await pull('zendesk', zendesk, null, mock)
  const last = await pull('zendesk', zendesk, page.cursor, mock)
  await pull('zendesk', { ...zendesk, email: 'user@example.org' }, last.cursor, mock)
  assert.equal(page.hasMore, true)
  assert.equal(last.hasMore, false)
  assert.deepEqual(page.items, [
    {
      externalId: '25',
      title: 'Bug',
      text: 'Reports freeze',
      person: 'Jane',
      email: 'j@example.org',
      company: 'Acme',
      urgency: 'Critical',
      tags: ['export'],
      url: 'https://example.zendesk.com/agent/tickets/25',
    },
  ])
  const [a, b, c] = mock.calls
  assert.equal(a.headers.Authorization, 'Bearer ' + zendesk.token)
  assert.equal(a.url.searchParams.get('include'), 'users,organizations')
  assert.equal(a.url.searchParams.get('exclude_deleted'), 'true')
  assert.ok(a.url.searchParams.has('start_time'))
  assert.equal(b.url.origin, 'https://example.zendesk.com')
  assert.equal(b.url.searchParams.get('cursor'), 'abcd+xyz/')
  assert.equal(b.url.searchParams.has('start_time'), false)
  assert.equal(c.url.searchParams.get('cursor'), 'complete')
  assert.equal(
    c.headers.Authorization,
    'Basic ' + Buffer.from('user@example.org/token:' + zendesk.token).toString('base64'),
  )
  assert.equal(normalize('zendesk', { ticket }).externalId, '25')
})

test('Intercom fixes the search window during paging and resumes with overlap, filters outbound and redacted text', async () => {
  const conversation = {
    id: '293',
    source: {
      subject: '<b>CSV</b>',
      body: '<p>Please fix &amp; retry</p><p>ASAP &#x1f64f;</p>',
      author: { type: 'user', name: 'Mo', email: 'mo@example.org' },
    },
    tags: { tags: [{ name: 'urgent' }] },
    created_at: 1799999998,
  }
  const mock = responses(
    json({
      conversations: [
        conversation,
        { id: '294', source: { body: 'Bot', author: { type: 'admin' } } },
        { id: '295', source: { redacted: true, body: 'removed' } },
      ],
      pages: { next: { starting_after: 'abc==' } },
    }),
    json({ conversations: [], pages: {} }),
    json({ conversations: [], pages: null }),
  )
  const page = await pull('intercom', intercom, null, mock)
  const last = await pull('intercom', intercom, page.cursor, mock)
  await pull('intercom', intercom, last.cursor, mock)
  assert.equal(page.hasMore, true)
  assert.equal(last.hasMore, false)
  assert.deepEqual(page.items, [
    {
      externalId: '293',
      text: 'Please fix & retry\nASAP 🙏',
      title: 'CSV',
      tags: ['urgent'],
      person: 'Mo',
      email: 'mo@example.org',
      createdAt: new Date(1799999998000).toISOString(),
      url: 'https://app.eu.intercom.com/a/inbox/app42/inbox/shared/all/conversation/293',
    },
  ])
  const [a, b, c] = mock.calls
  assert.equal(a.method, 'POST')
  assert.equal(a.url.href, 'https://api.eu.intercom.io/conversations/search')
  assert.equal(a.headers.Authorization, 'Bearer ' + intercom.token)
  assert.ok(!a.body.includes(intercom.token))
  assert.deepEqual(JSON.parse(a.body).query, JSON.parse(b.body).query)
  assert.equal(JSON.parse(b.body).pagination.starting_after, 'abc==')
  assert.equal(JSON.parse(c.body).query.value[0].value, JSON.parse(a.body).query.value[1].value - 120)
  assert.equal(normalize('intercom', { data: { item: conversation } }).externalId, '293')
})

test('GitHub handles issue labels, excludes pull requests and bots, permits anonymous requests, and trusts no Link URL', async () => {
  const issue = { id: 802, number: 17, title: 'Freezes', user: { login: 'mo' }, labels: [{ name: 'bug' }] }
  const mock = responses(
    json([issue, { ...issue, pull_request: {} }, { ...issue, user: { type: 'Bot' } }], {
      Link: '<https://invalid.example/escape>; rel="next"',
    }),
    json([{ ...issue, id: 803, body_text: 'Please help', labels: ['enhancement'] }]),
    json([]),
  )
  const first = await pull('github', github, null, mock)
  const second = await pull('github', github, first.cursor, mock)
  await pull('github', { ...github, token: 'secret', label: 'UX & Docs' }, second.cursor, mock)
  assert.equal(first.hasMore, true)
  assert.equal(second.hasMore, false)
  assert.deepEqual(first.items, [
    {
      externalId: '802',
      text: 'Freezes',
      title: 'Freezes',
      person: 'mo',
      tags: ['bug'],
      category: 'Bug',
      url: 'https://github.com/example/product/issues/17',
    },
  ])
  assert.equal(second.items[0].text, 'Please help')
  assert.equal(second.items[0].category, 'Feature request')
  const [a, b, c] = mock.calls
  assert.equal(a.headers.Authorization, undefined)
  assert.equal(a.url.searchParams.get('state'), 'all')
  assert.equal(a.url.searchParams.get('since'), b.url.searchParams.get('since'))
  assert.equal(b.url.origin, 'https://api.github.com')
  assert.equal(b.url.searchParams.get('page'), '2')
  assert.equal(c.url.searchParams.get('page'), '1')
  assert.equal(c.url.searchParams.get('labels'), 'UX & Docs')
  assert.equal(c.headers.Authorization, 'Bearer secret')
  assert.equal(normalize('github', { issue }).externalId, '802')
})

test('API validates scales and treats only a rating with no written comment as score-only', () => {
  const rating = { kind: 'NPS', value: 0, max: 10 }
  const only = normalize('api', { id: 10, rating: { ...rating, extra: 'ignored' } })
  assert.deepEqual(only, { externalId: '10', text: 'NPS 0/10', rating, scoreOnly: true })
  assert.deepEqual(normalize('api', only), only)
  const message = normalize('api', { id: 11, text: 'My app crashes.', scoreOnly: true, rating })
  assert.deepEqual(message, { externalId: '11', text: 'My app crashes.', rating })
  assert.equal(normalize('api', { id: 12, scoreOnly: true, text: 'NPS 8/10' }).scoreOnly, undefined)
  for (const custom of [
    { kind: 'CSAT', value: 2, max: 2 },
    { kind: 'CES', value: 7, max: 7 },
    { kind: 'Stars', value: 5, max: 5 },
    { kind: 'Score', value: 72.4, max: 100 },
  ])
    assert.deepEqual(validateRating(custom), custom)
  for (const broken of [
    false,
    {},
    null,
    { kind: 'Unspecified', value: 1, max: 10 },
    { ...rating, value: 10.1 },
    { ...rating, value: 3.4 },
    { ...rating, value: '4' },
    { ...rating, max: 5 },
    { kind: 'Stars', value: 0, max: 5 },
    { kind: 'Stars', value: 3.5, max: 5 },
    { kind: 'Score', value: -1, max: 100 },
    { kind: 'Score', value: 1, max: 101 },
    { kind: 'Score', value: Infinity, max: 20 },
    { kind: 'CSAT', value: 2, max: 2.5 },
    { kind: 'CES', value: 8, max: 7 },
    { kind: 'CES', value: 4, max: 0 },
  ])
    assert.throws(() => validateRating(broken), { code: 'invalid_record' })
})

test('Freshdesk imports requester metadata and follows update boundaries and ties without sending credentials to Link targets', async () => {
  const updated = dateAgo(600)
  const ticket = {
    id: 201,
    subject: 'Bug',
    description: '<p>Failed &amp; lost my work.</p>',
    created_at: dateAgo(9000),
    updated_at: updated,
    priority: 4,
    tags: ['data-loss'],
    requester: { id: 7, name: 'Kim', email: 'kim@example.com', phone: 'not-imported' },
  }
  const more = { Link: '<https://invalid.example/stolen>; rel="next"' }
  const mock = responses(
    json([ticket, { ...ticket, id: 202, spam: true }, { ...ticket, id: 203, deleted: true }], more),
    json([{ ...ticket, description_text: 'Native text' }], more),
    json([{ ...ticket, id: 204, requester: undefined, requester_id: 91, priority: 1 }]),
    json([]),
  )
  const first = await pull('freshdesk', freshdesk, null, mock)
  const repeated = await pull('freshdesk', freshdesk, first.cursor, mock)
  const last = await pull('freshdesk', freshdesk, repeated.cursor, mock)
  await pull('freshdesk', freshdesk, last.cursor, mock)
  assert.equal(first.hasMore, true)
  assert.deepEqual(first.items, [
    {
      externalId: '201',
      title: 'Bug',
      text: 'Failed & lost my work.',
      createdAt: ticket.created_at,
      urgency: 'Critical',
      email: 'kim@example.com',
      person: 'Kim',
      tags: ['data-loss'],
      url: 'https://demo-support.freshdesk.com/a/tickets/201',
    },
  ])
  assert.equal(repeated.items[0].text, 'Native text')
  assert.equal(last.items[0].person, 'Freshdesk 91')
  assert.equal(last.items[0].urgency, 'Low')
  assert.equal(last.hasMore, false)
  assert.ok(
    mock.calls.every(
      (request) =>
        request.url.origin === 'https://demo-support.freshdesk.com' &&
        !request.url.href.includes(freshdesk.token),
    ),
  )
  const [a, b, c, d] = mock.calls
  assert.equal(a.headers.Authorization, 'Basic ' + Buffer.from(freshdesk.token + ':X').toString('base64'))
  assert.equal(a.url.pathname, '/api/v2/tickets')
  assert.equal(a.url.searchParams.get('include'), 'description,requester')
  assert.equal(a.url.searchParams.get('order_by'), 'updated_at')
  assert.equal(a.url.searchParams.get('order_type'), 'asc')
  assert.equal(
    Date.parse(b.url.searchParams.get('updated_since')),
    Math.floor(Date.parse(updated) / 1000) * 1000 - 1000,
  )
  assert.equal(c.url.searchParams.get('page'), '2')
  assert.equal(d.url.searchParams.get('page'), '1')
  const full = responses(json(Array(100).fill(ticket)))
  await assert.rejects(pull('freshdesk', freshdesk, { ...first.cursor, page: 300 }, full), {
    code: 'page_limit',
  })
})

test('HubSpot reads standard and custom surveys, preserving scoring systems, a fixed window and account links', async () => {
  const createdAt = dateAgo(3000)
  const row = {
    id: '9901',
    properties: {
      hs_survey_name: 'Onboarding',
      hs_survey_type: 'CSAT',
      hs_survey_channel: 'EMAIL',
      hs_value: '0',
      hs_contact_id: '20',
      hs_sentiment: 'Unhappy',
      hs_content: 'Reports need context.',
      hs_createdate: createdAt,
    },
  }
  const mock = responses(
    json({
      results: [row, { ...row, archived: true }],
      paging: { next: { after: '2', link: 'https://invalid.example' } },
    }),
    json({
      results: [
        {
          id: '9902',
          properties: {
            hs_survey_type: 'CUSTOM',
            hs_industry_standard_question_type: 'NPS',
            hs_value: '10',
            hs_submission_timestamp: String(Date.parse(createdAt)),
          },
        },
        { id: '9903', properties: { hs_survey_type: 'CES', hs_sentiment: 'Easy', hs_value: '6' } },
        {
          id: '9904',
          properties: { hs_survey_type: 'CUSTOM', hs_value: '37', hs_content: 'Extra options, please.' },
        },
        { id: '9905', properties: { hs_survey_type: 'CSAT', hs_value: '', hs_content: 'Question only' } },
      ],
    }),
    json({ results: [] }),
  )
  const first = await pull('hubspot', hubspot, null, mock)
  const last = await pull('hubspot', hubspot, first.cursor, mock)
  await pull('hubspot', hubspot, last.cursor, mock)
  assert.equal(first.hasMore, true)
  assert.deepEqual(first.items, [
    {
      externalId: '9901',
      text: 'Reports need context.',
      person: 'HubSpot 20',
      createdAt,
      rating: { kind: 'CSAT', value: 0, max: 2 },
      tags: ['Onboarding', 'EMAIL', 'CSAT', 'Unhappy'],
      url: 'https://app.hubspot.com/contacts/81234567/record/0-19/9901',
    },
  ])
  assert.equal(last.hasMore, false)
  assert.equal(last.items[0].createdAt, createdAt)
  assert.equal(last.items[0].text, 'NPS 10/10')
  assert.equal(last.items[0].scoreOnly, true)
  assert.deepEqual(last.items[1].rating, { kind: 'CES', value: 6, max: 7 })
  assert.equal(last.items[1].sentiment, 'Positive')
  assert.equal(last.items[2].rating, undefined)
  assert.equal(last.items[3].rating, undefined)
  assert.ok(
    mock.calls.every(
      (call) =>
        call.url.href === 'https://api.hubapi.com/crm/objects/2026-09/feedback_submissions/search' &&
        call.method === 'POST',
    ),
  )
  assert.equal(mock.calls[0].headers.Authorization, 'Bearer ' + hubspot.token)
  const [a, b, c] = mock.calls.map((call) => JSON.parse(call.body))
  assert.ok(['hs_value', 'hs_content', 'hs_survey_type'].every((property) => a.properties.includes(property)))
  assert.deepEqual(a.filterGroups, b.filterGroups)
  assert.equal(b.after, 2)
  assert.equal(c.after, undefined)
  assert.equal(
    Number(c.filterGroups[0].filters[0].value),
    Number(a.filterGroups[0].filters[1].value) - 300000,
  )
})

test('HubSpot reads only opted-in respondents, batches distinct IDs and keeps unknown profiles out of the result', async () => {
  const record = (id, contactId) => ({
    id,
    properties: { hs_contact_id: contactId, hs_content: 'Survey comment' },
  })
  const page = () =>
    json({
      results: [
        record(1, 11),
        record(2, 11),
        record(3, 12),
        record(4, 15),
        { ...record(5, 14), archived: true },
        { id: 6, properties: { hs_contact_id: 17 } },
      ],
    })
  const profiles = json({
    status: 'COMPLETE',
    results: [
      {
        id: '11',
        properties: {
          firstname: 'Kim',
          lastname: 'May',
          company: 'Acme',
          email: 'kim@example.com',
          phone: 'private',
        },
      },
      { id: '12', properties: { firstname: 'Hidden' }, archived: true },
      { id: '13', properties: { firstname: 'Unrelated' } },
    ],
  })
  const mock = responses(page(), profiles, page(), page(), new Response('sensitive text', { status: 403 }))
  const connected = { ...hubspot, contactDetails: 'Yes' }
  const enriched = await pull('hubspot', connected, null, mock)
  assert.equal(mock.calls.length, 2)
  const batch = mock.calls[1]
  assert.equal(batch.url.href, 'https://api.hubapi.com/crm/objects/2026-09/contacts/batch/read')
  assert.equal(batch.headers.Authorization, 'Bearer ' + hubspot.token)
  assert.deepEqual(JSON.parse(batch.body), {
    inputs: [{ id: '11' }, { id: '12' }, { id: '15' }],
    properties: ['firstname', 'lastname', 'email', 'company'],
  })
  assert.deepEqual(
    enriched.items.map((item) => item.person),
    ['Kim May', 'Kim May', 'HubSpot 12', 'HubSpot 15'],
  )
  assert.equal(enriched.items[0].email, 'kim@example.com')
  assert.equal(enriched.items[1].company, 'Acme')
  assert.doesNotMatch(JSON.stringify(enriched), /private|Unrelated|Hidden/)
  const standard = await pull('hubspot', { ...hubspot, contactDetails: 'No' }, null, mock)
  assert.equal(mock.calls.length, 3)
  assert.equal(standard.items[0].person, 'HubSpot 11')
  assert.equal(standard.items[0].email, undefined)
  await assert.rejects(pull('hubspot', connected, null, mock), { code: 'access_denied' })
})

test('HubSpot narrows the time range at its search limit and refuses stalled continuations', async () => {
  const createdAt = dateAgo(40000)
  const result = { id: '4', createdAt, properties: { hs_content: 'Hello' } }
  const response = () => json({ results: [result], paging: { next: { after: '10000' } } })
  const mock = responses(
    response(),
    response(),
    json({ results: [result], paging: { next: { after: '3' } } }),
  )
  const page = await pull('hubspot', hubspot, null, mock)
  assert.equal(page.cursor.since, Date.parse(createdAt))
  assert.equal(page.cursor.after, undefined)
  await assert.rejects(pull('hubspot', hubspot, page.cursor, mock), { code: 'page_limit' })
  await assert.rejects(pull('hubspot', hubspot, { after: 3 }, mock), { code: 'invalid_response' })
})

test('HubSpot checks for more submissions when the provider silently stops at 10,000 rows', async () => {
  const createdAt = dateAgo(100)
  const results = Array.from({ length: 100 }, (_, index) => ({
    id: String(index + 9901),
    createdAt,
    properties: { hs_survey_type: 'NPS', hs_value: '5' },
  }))
  const mock = responses(json({ results, total: 10000 }))
  const cursor = { since: Date.parse(dateAgo(86400)), until: Date.now(), after: 9900 }
  const page = await pull('hubspot', hubspot, cursor, mock)
  assert.equal(page.hasMore, true)
  assert.deepEqual(page.cursor, { since: Date.parse(createdAt), until: cursor.until })
})

test('Typeform reads completed long text and native NPS with no unrelated fields, paging and allowing for late indexing', async () => {
  const form = { ...typeform, region: 'EU' }
  const response = {
    token: 'response-key',
    response_id: 'response-id',
    submitted_at: dateAgo(1234),
    hidden: { company: 'Acme', segment: 'SMB', name: 'Hazel', phone: 'not-imported' },
    answers: [
      { type: 'text', text: 'service issue', field: { id: 'field1', type: 'long_text' } },
      { type: 'text', text: 'private detail', field: { id: 'field2', type: 'short_text' } },
      { type: 'email', email: 'hazel@example.com', field: { id: 'field3', type: 'email' } },
      { type: 'number', number: 2, field: { id: 'field4', type: 'nps' } },
      { type: 'number', number: 75, field: { id: 'field5', type: 'number' } },
    ],
  }
  const mock = responses(
    json({ page_count: 2, items: [response] }),
    json({ page_count: 2, items: [{ ...response, token: 'previous', submitted_at: dateAgo(40 * 86400) }] }),
    json({ page_count: 0, items: [] }),
  )
  const first = await pull('typeform', form, null, mock)
  const last = await pull('typeform', form, first.cursor, mock)
  await pull('typeform', form, last.cursor, mock)
  assert.deepEqual(first.items, [
    {
      externalId: 'response-id',
      text: 'service issue',
      person: 'Hazel',
      company: 'Acme',
      email: 'hazel@example.com',
      segment: 'SMB',
      rating: { kind: 'NPS', max: 10, value: 2 },
      createdAt: response.submitted_at,
      url: 'https://admin.typeform.com/form/xY45Qz/results?responseId=response-id#responses',
    },
  ])
  assert.equal(last.hasMore, false)
  assert.deepEqual(last.items, [])
  assert.equal(normalize('typeform', { form_response: { ...response, response_type: 'partial' } }), null)
  const [a, b, c] = mock.calls
  assert.equal(a.url.origin + a.url.pathname, 'https://api.eu.typeform.com/forms/xY45Qz/responses')
  assert.equal(a.headers.Authorization, 'Bearer ' + typeform.token)
  assert.equal(a.url.searchParams.get('response_type'), 'completed')
  assert.equal(b.url.searchParams.get('before'), 'response-key')
  assert.equal(b.url.searchParams.has('since'), false)
  assert.equal(Number(c.url.searchParams.get('since')), Number(a.url.searchParams.get('until')) - 3600)
})

test('Typeform maps explicit questions by reference or ID and never assumes an arbitrary rating is a five-star score', async () => {
  const form = {
    ...typeform,
    region: 'EU2',
    textField: 'comment',
    ratingField: 'q2',
    ratingKind: 'csat',
    ratingMax: '4',
  }
  const response = {
    token: 'key',
    submitted_at: dateAgo(500),
    answers: [
      { type: 'text', text: 'New field', field: { id: 'q1', ref: 'comment', type: 'short_text' } },
      { type: 'number', number: 3, field: { id: 'q2', type: 'rating' } },
      { type: 'text', text: 'Omitted', field: { id: 'q3', type: 'long_text' } },
    ],
  }
  const mock = responses(json({ items: [response] }))
  const result = await pull('typeform', form, null, mock)
  assert.equal(mock.calls[0].url.origin, 'https://api.typeform.eu')
  assert.equal(result.items[0].text, 'New field')
  assert.deepEqual(result.items[0].rating, { kind: 'CSAT', max: 4, value: 3 })
  assert.equal(normalize('typeform', response).rating, undefined)
  assert.equal(normalize('typeform', response).text, 'Omitted')
  assert.throws(() => normalize('typeform', response, { ratingField: 'comment' }), { code: 'invalid_record' })
  assert.throws(() => normalize('typeform', response, { textField: 'q2' }), { code: 'invalid_record' })
  const multi = {
    token: 'form-choice',
    answers: [
      {
        field: { ref: 'reasons', type: 'multiple_choice' },
        choices: { labels: ['Slow', 'Incomplete'], other: 'Confusing' },
      },
    ],
  }
  assert.equal(normalize('typeform', multi, { textField: 'reasons' }).text, 'Slow, Incomplete, Confusing')
})

test('App Store Connect signs scoped two-minute requests with team and individual keys, filters old reviews and follows only approved cursors', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  const team = { ...appstore, token: pem }
  const individual = { ...appstore, issuerId: '', token: pem.replace(/\n/g, '') }
  const config = validateConfig('appstore', team)
  assert.deepEqual(validateConfig('appstore', config), config)
  const endpoint = 'https://api.appstoreconnect.apple.com/v1/apps/123456789/customerReviews'
  const review = {
    type: 'customerReviews',
    id: 'review-id',
    attributes: {
      createdDate: dateAgo(900),
      rating: 4,
      reviewerNickname: 'Kelly',
      territory: 'IND',
      title: 'Better',
      body: 'Love the new reports.',
    },
  }
  const links = { next: endpoint + '?cursor=AQ.abC%2B%3D&limit=2&unexpected=unsafe' }
  const mock = responses(
    json({ data: [review], links }),
    json({
      data: [{ ...review, attributes: { ...review.attributes, createdDate: dateAgo(40 * 86400) } }],
      links,
    }),
    json({ data: [] }),
    json({ data: [review], links: { next: 'https://invalid.example/?cursor=wrong' } }),
  )
  const page = await pull('appstore', team, null, mock)
  const last = await pull('appstore', config, page.cursor, mock)
  await pull('appstore', individual, last.cursor, mock)
  await assert.rejects(pull('appstore', team, null, mock), { code: 'invalid_response' })
  assert.equal(page.hasMore, true)
  assert.deepEqual(page.items, [
    {
      externalId: 'review-id',
      title: 'Better',
      person: 'Kelly',
      text: 'Love the new reports.',
      createdAt: review.attributes.createdDate,
      tags: ['IND'],
      rating: { kind: 'Stars', value: 4, max: 5 },
      url: 'https://appstoreconnect.apple.com/apps/123456789',
    },
  ])
  assert.equal(last.hasMore, false)
  assert.deepEqual(last.items, [])
  assert.equal(last.cursor.since, page.cursor.started - 86400)
  assert.equal(mock.calls[1].url.searchParams.get('cursor'), 'AQ.abC+=')
  assert.equal(mock.calls[1].url.searchParams.has('unexpected'), false)
  for (const [index, call] of mock.calls.entries()) {
    assert.equal(call.method, 'GET')
    assert.equal(call.url.origin + call.url.pathname, endpoint)
    assert.equal(call.url.searchParams.get('sort'), '-createdDate')
    const [head, payload, signature] = call.headers.Authorization.slice(7).split('.')
    const decode = (value) => JSON.parse(Buffer.from(value, 'base64url'))
    assert.deepEqual(decode(head), { alg: 'ES256', kid: team.keyId, typ: 'JWT' })
    const claims = decode(payload)
    assert.deepEqual(claims.scope, ['GET /v1/apps/123456789/customerReviews'])
    assert.equal(claims.exp - claims.iat, 120)
    assert.equal(claims.aud, 'appstoreconnect-v1')
    assert.equal(claims.iss, index === 2 ? undefined : appstore.issuerId)
    assert.equal(claims.sub, index === 2 ? 'user' : undefined)
    assert.equal(
      verify(
        'sha256',
        Buffer.from(head + '.' + payload),
        { key: publicKey, dsaEncoding: 'ieee-p1363' },
        Buffer.from(signature, 'base64url'),
      ),
      true,
    )
  }
})

test('App Store Connect validates credentials, identifiers and dates before advancing any checkpoint', async () => {
  const token = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
    .privateKey.export({ type: 'pkcs8', format: 'der' })
    .toString('base64')
  const wrong = generateKeyPairSync('ec', { namedCurve: 'secp384r1' }).privateKey.export({
    type: 'pkcs8',
    format: 'pem',
  })
  const config = { ...appstore, token }
  const mock = responses(
    json({ data: [{ id: '1', type: 'customerReviews', attributes: { createdDate: 'invalid' } }] }),
  )
  for (const bad of [{ keyId: 'bad' }, { issuerId: 'bad' }, { token: wrong }, { appId: '../12345' }]) {
    await assert.rejects(
      pull('appstore', { ...config, ...bad }, null, mock),
      (error) => error.code === 'invalid_config' && !error.message.includes(token),
    )
  }
  assert.equal(mock.calls.length, 0)
  await assert.rejects(pull('appstore', config, null, mock), { code: 'invalid_response' })
})

test('out-of-order pages and stalled cursors cannot checkpoint past customer feedback', async () => {
  const mock = responses(
    json(
      [
        { id: 7, updated_at: dateAgo(90) },
        { id: 8, updated_at: dateAgo(180) },
      ],
      { link: '<https://example.org>; rel="next"' },
    ),
    json({
      items: [
        { token: 'older', submitted_at: dateAgo(180) },
        { token: 'newer', submitted_at: dateAgo(90) },
      ],
    }),
    json({ items: [{ token: 'same', submitted_at: dateAgo(200) }], page_count: 2 }),
    json({ results: [{ id: 1, properties: { hs_survey_type: 'NPS', hs_value: true } }] }),
  )
  await assert.rejects(pull('freshdesk', freshdesk, null, mock), { code: 'invalid_response' })
  await assert.rejects(pull('typeform', typeform, null, mock), { code: 'invalid_response' })
  await assert.rejects(pull('typeform', typeform, { before: 'same' }, mock), { code: 'invalid_response' })
  await assert.rejects(pull('hubspot', hubspot, null, mock), { code: 'invalid_record' })
})

test('survey-only ratings stay out of themes, while written surveys, tickets and app reviews group without losing scores', async (t) => {
  const store = openStore(':memory:')
  t.after(() => store.db.close())
  const token = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({
    type: 'pkcs8',
    format: 'pem',
  })
  const ratingOnly = (id, author) => ({
    id,
    properties: { hs_survey_type: 'NPS', hs_value: '0', hs_contact_id: author },
  })
  const sources = [
    [
      'hubspot',
      hubspot,
      {
        results: [
          ratingOnly('score-a', '10'),
          ratingOnly('score-b', '12'),
          {
            id: '1',
            properties: {
              hs_survey_type: 'CSAT',
              hs_value: '1',
              hs_contact_id: '43',
              hs_content: 'Please let us schedule weekly CSV exports.',
            },
          },
        ],
      },
    ],
    [
      'typeform',
      typeform,
      {
        items: [
          {
            token: '1',
            submitted_at: dateAgo(800),
            hidden: { name: 'Ana' },
            answers: [
              { field: { type: 'long_text' }, text: 'Our team needs automatic weekly CSV exports.' },
              { field: { type: 'nps' }, number: 8 },
            ],
          },
        ],
      },
    ],
    [
      'freshdesk',
      freshdesk,
      [{ id: 1, requester: { name: 'Hina' }, description_text: 'We need weekly CSV exports.' }],
    ],
    [
      'appstore',
      { ...appstore, token },
      {
        data: [
          {
            id: '1',
            type: 'customerReviews',
            attributes: {
              createdDate: dateAgo(600),
              body: 'Could I schedule a weekly CSV export?',
              reviewerNickname: 'Selva',
              rating: 3,
            },
          },
        ],
      },
    ],
  ]
  for (const [source, config, page] of sources) {
    const { items } = await pull(source, config, null, responses(json(page)))
    const origin = 'connection:' + source
    assert.equal(ingest(store, 'survey-team', items, { source, origin }).created, items.length)
    assert.equal(ingest(store, 'survey-team', items, { source, origin }).created, 0)
  }
  const team = store.scope('survey-team')
  const records = team.list('feedback')
  assert.equal(records.length, 6)
  assert.equal(records.filter((row) => row.scoreOnly && row.rating.value === 0 && !row.themeId).length, 2)
  assert.equal(team.list('theme').length, 1)
  const [theme] = team.list('theme')
  const grouped = records.filter((row) => row.themeId === theme.id)
  assert.equal(grouped.length, 4)
  assert.equal(totalPeople(grouped), 4)
  assert.deepEqual(
    grouped
      .map((row) => row.rating?.kind)
      .filter(Boolean)
      .sort(),
    ['CSAT', 'NPS', 'Stars'],
  )
})

const playKeys = generateKeyPairSync('rsa', { modulusLength: 2048 })
const playAccount = {
  type: 'service_account',
  client_email: 'reviews@example.iam.gserviceaccount.com',
  private_key_id: 'abcdef123456',
  private_key: playKeys.privateKey.export({ type: 'pkcs8', format: 'pem' }),
  token_uri: 'https://oauth2.googleapis.com/token',
  project_id: 'metadata-to-strip',
}
const googleplay = { packageName: 'com.example.app', token: JSON.stringify(playAccount, null, 2) }
const serviceToken = () =>
  json({ token_type: 'Bearer', access_token: 'temporary-access-token', expires_in: 3600 })
const sheetConfig = {
  spreadsheetId: '1-ExampleSheet',
  tab: "Team's voices",
  columns: 'text=C,externalId=A,score=F',
  ratingKind: 'NPS',
  token: googleplay.token,
}
const grid = (id = 0, rowCount = 180) =>
  json({
    sheets: [
      { properties: { title: sheetConfig.tab, sheetId: id, gridProperties: { rowCount, columnCount: 12 } } },
    ],
  })
const values = (ids, scores, comments) =>
  json({
    spreadsheetId: sheetConfig.spreadsheetId,
    valueRanges: [ids, scores, comments].map((v, i) => ({
      range: 'Range' + i,
      majorDimension: 'ROWS',
      values: v.map((s) => (s == null ? [] : [s])),
    })),
  })
test('Sheets reads only mapped columns with a read-only scope, respects blank cells, preserves zero and stops at the last response', async () => {
  const saved = validateConfig('googlesheets', sheetConfig)
  assert.equal(saved.columns, 'externalId=A,score=F,text=C')
  const mock = responses(
    serviceToken(),
    grid(),
    values(['001', null, '003'], ['0', null, '9'], [null, null, 'Great tool']),
    serviceToken(),
    grid(),
    values([], [], []),
  )
  const first = await pull('googlesheets', saved, null, mock)
  const assertion = new URLSearchParams(mock.calls[0].body).get('assertion')
  const payload = JSON.parse(Buffer.from(assertion.split('.')[1], 'base64url').toString())
  assert.equal(payload.scope, 'https://www.googleapis.com/auth/spreadsheets.readonly')
  assert.equal(mock.calls[1].url.host, 'sheets.googleapis.com')
  const req = mock.calls[2]
  assert.equal(req.url.pathname, '/v4/spreadsheets/1-ExampleSheet/values:batchGet')
  assert.deepEqual(
    req.url.searchParams.getAll('ranges'),
    ['A', 'F', 'C'].map((c) => "'Team''s voices'!" + c + '2:' + c + '101'),
  )
  assert.equal(req.headers.Authorization, 'Bearer temporary-access-token')
  assert.equal(first.items.length, 2)
  assert.equal(first.items[0].rating.value, 0)
  assert.equal(first.items[0].externalId, '001')
  assert.ok(first.items[0].scoreOnly)
  assert.equal(first.items[1].text, 'Great tool')
  assert.deepEqual(first.cursor, { next: 5, tabId: 0 })
  assert.equal(first.hasMore, false)
  const second = await pull('googlesheets', saved, first.cursor, mock)
  assert.deepEqual(second.cursor, first.cursor)
  assert.equal(second.items.length, 0)
  assert.ok(mock.calls[5].url.searchParams.get('ranges').endsWith('A5:A104'))
})
test('Sheets has bounded backfill, refuses invalid mapping, replaced tabs and malformed rows without echoing data', async () => {
  const run = (data, cursor, tab = grid()) =>
    pull('googlesheets', sheetConfig, cursor, responses(serviceToken(), tab, data))
  for (const columns of [
    'externalId=C,text=C',
    'text=B',
    'externalId=A,text=ZZ9',
    'externalId=A,token=B',
    'externalId=A,text=B,score=B',
    'externalId=A,text=A1:B',
    'externalId=A,text=C,text=F',
  ])
    assert.throws(() => validateConfig('googlesheets', { ...sheetConfig, columns }), {
      code: 'invalid_config',
    })
  const ids = Array.from({ length: 100 }, (_, i) => String(i + 1))
  const page = await run(
    values(
      ids,
      ids.map(() => '10'),
      [],
    ),
  )
  assert.equal(page.hasMore, true)
  assert.equal(page.cursor.next, 102)
  await assert.rejects(run(values(['a'], [], ['a']), page.cursor, grid(4)), /replaced/)
  await assert.rejects(
    run(values(['a', 'a'], [], ['sensitive text', 'more text']), page.cursor),
    (e) => e.message.includes('103') && !e.message.includes('sensitive text'),
  )
  await assert.rejects(run(values(['b'], ['10.5'], []), page.cursor), /Row 102/)
  await assert.rejects(run(values(['c'], [], ['#REF!']), page.cursor), /formula/)
  await assert.rejects(
    run(values([], [], ['sensitive']), page.cursor),
    (e) => e.code === 'invalid_record' && !e.message.includes('sensitive'),
  )
  await assert.rejects(run(json({}), page.cursor), { code: 'invalid_response' })
})
const cloudId = '0987abcd-1234-4321-b123-123456789abc'
const jira = {
  subdomain: 'demo-site',
  jql: 'project = HELP OR project = FEED AND labels = feedback',
  clientId: 'demoClient_id-123',
  token: 'client-secret+/=',
}
const playReview = (reviewId, seconds) => ({
  reviewId,
  authorName: 'Rae',
  comments: [
    {
      userComment: {
        text: 'Trouble with export',
        originalText: 'Export\tLe fichier est vide.',
        starRating: 2,
        reviewerLanguage: 'fr',
        appVersionName: '2.7',
        lastModified: { seconds: String(seconds), nanos: 123456789 },
        deviceMetadata: { productName: 'private-device' },
      },
    },
    { developerComment: { text: 'private-reply', lastModified: { seconds: seconds + 5 } } },
  ],
})

test('Google Play signs a scoped service assertion, reads only customer reviews and advances a weekly window', async () => {
  const now = Math.floor(Date.now() / 1000)
  const saved = validateConfig('googleplay', googleplay)
  assert.doesNotMatch(saved.token, /metadata-to-strip|token_uri/)
  assert.deepEqual(validateConfig('googleplay', saved), saved)
  const mock = responses(
    serviceToken(),
    json({ reviews: [playReview('review+/=1', now - 300)], tokenPagination: { nextPageToken: 'page+/=' } }),
    serviceToken(),
    json({
      reviews: [playReview('older', now - 3600), playReview('expired', now - 8 * 86400)],
      tokenPagination: { nextPageToken: 'unused' },
    }),
    serviceToken(),
    json({}),
  )
  const first = await pull('googleplay', saved, null, mock)
  const [oauth, feed] = mock.calls
  assert.equal(oauth.url.href, playAccount.token_uri)
  assert.equal(oauth.method, 'POST')
  assert.equal(oauth.headers.Authorization, undefined)
  assert.equal(oauth.headers['Content-Type'], 'application/x-www-form-urlencoded')
  const form = new URLSearchParams(oauth.body)
  assert.equal(form.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer')
  const [header, payload, signature] = form.get('assertion').split('.')
  const decode = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))
  assert.deepEqual(decode(header), { alg: 'RS256', typ: 'JWT', kid: playAccount.private_key_id })
  const claims = decode(payload)
  assert.deepEqual(claims, {
    iss: playAccount.client_email,
    aud: playAccount.token_uri,
    scope: 'https://www.googleapis.com/auth/androidpublisher',
    iat: first.cursor.started,
    exp: first.cursor.started + 300,
  })
  assert.ok(
    verify(
      'RSA-SHA256',
      Buffer.from(header + '.' + payload),
      playKeys.publicKey,
      Buffer.from(signature, 'base64url'),
    ),
  )
  assert.equal(feed.method, 'GET')
  assert.equal(
    feed.url.href,
    'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/com.example.app/reviews?maxResults=100',
  )
  assert.equal(feed.headers.Authorization, 'Bearer temporary-access-token')
  assert.equal(first.hasMore, true)
  assert.equal(first.cursor.started - first.cursor.since, 7 * 86400)
  assert.deepEqual(first.items, [
    {
      externalId: 'review+/=1',
      title: 'Export',
      text: 'Le fichier est vide.',
      person: 'Rae',
      createdAt: new Date((now - 300) * 1000 + 123).toISOString(),
      rating: { kind: 'Stars', value: 2, max: 5 },
      tags: ['Android', 'Version 2.7', 'Locale fr'],
      url: 'https://play.google.com/store/apps/details?id=com.example.app&reviewId=review%2B%2F%3D1',
    },
  ])
  assert.doesNotMatch(JSON.stringify(first), /private-|temporary-access|gserviceaccount/)
  const second = await pull('googleplay', saved, first.cursor, mock)
  assert.equal(mock.calls[3].url.searchParams.get('token'), 'page+/=')
  assert.deepEqual(
    second.items.map((item) => item.externalId),
    ['older'],
  )
  assert.deepEqual(second.cursor, { since: first.cursor.started - 3600 })
  assert.equal(second.hasMore, false)
  const empty = await pull('googleplay', saved, second.cursor, mock)
  assert.equal(mock.calls[5].url.searchParams.has('token'), false)
  assert.deepEqual(empty.items, [])
  assert.equal(
    mock.calls.every((c) => c.redirect === 'manual'),
    true,
  )
})

test('Google Play accepts only service account keys and package names and never follows key-supplied destinations', async () => {
  const mock = responses()
  for (const patch of [
    { type: 'authorized_user' },
    { client_email: 'admin@example.org' },
    { private_key: 'password' },
    { token_uri: 'https://invalid.example/' },
    { private_key_id: '' },
  ]) {
    const config = { ...googleplay, token: JSON.stringify({ ...playAccount, ...patch }) }
    await assert.rejects(pull('googleplay', config, null, mock), { code: 'invalid_config' })
  }
  for (const packageName of ['../secrets', 'example', 'com.test/other', 'com.example?x=1', 'com..test']) {
    await assert.rejects(pull('googleplay', { ...googleplay, packageName }, null, mock), {
      code: 'invalid_config',
    })
  }
  assert.equal(mock.calls.length, 0)
  assert.equal(normalize('googleplay', { comments: [{ developerComment: { text: 'private' } }] }), null)
  const review = playReview('id', 1777000000)
  delete review.comments[0].userComment.starRating
  assert.equal(normalize('googleplay', review).rating, undefined)
  review.comments[0].userComment.lastModified.nanos = 1000000000
  assert.throws(() => normalize('googleplay', review), { code: 'invalid_record' })
})

test('Jira Cloud binds a service account to its cloud ID, keeps JQL stable across pages and reads ADF text', async () => {
  const issue = {
    id: '10009',
    key: 'HELP-9',
    fields: {
      summary: 'Search is broken',
      created: '2026-01-03T17:30:00.123+0530',
      priority: { name: 'Highest' },
      issuetype: { name: 'Bug' },
      labels: ['feedback', 'search'],
      components: [{ name: 'Web' }],
      reporter: { displayName: 'Ana', emailAddress: 'ana@example.org', accountId: 'private-user-id' },
      description: {
        type: 'doc',
        version: 1,
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'It ' },
              { type: 'text', text: 'never works.', marks: [{ type: 'strong' }] },
              { type: 'hardBreak' },
              { type: 'mention', attrs: { text: '@Support', id: 'private-mention' } },
            ],
          },
          { type: 'paragraph', content: [{ type: 'text', text: 'Please fix this.' }] },
          { type: 'media', attrs: { url: 'https://private.example/image' } },
        ],
      },
    },
  }
  const mock = responses(
    json({ cloudId }),
    serviceToken(),
    json({ issues: [issue], nextPageToken: 'page+=/', isLast: false }),
    serviceToken(),
    json({
      issues: [
        {
          id: '10010',
          key: 'FEED-10',
          fields: { summary: 'Summary only', reporter: { accountId: 'user-10' } },
        },
      ],
      isLast: true,
    }),
    serviceToken(),
    json({ issues: [], isLast: true }),
  )
  const first = await pull('jira', jira, null, mock)
  const [lookup, oauth, search] = mock.calls
  assert.equal(lookup.url.href, 'https://demo-site.atlassian.net/_edge/tenant_info')
  assert.equal(lookup.headers.Authorization, undefined)
  assert.equal(lookup.body, undefined)
  assert.equal(oauth.url.href, 'https://auth.atlassian.com/oauth/token')
  assert.equal(oauth.method, 'POST')
  assert.deepEqual(Object.fromEntries(new URLSearchParams(oauth.body)), {
    grant_type: 'client_credentials',
    client_id: jira.clientId,
    client_secret: jira.token,
  })
  assert.equal(search.url.href, 'https://api.atlassian.com/ex/jira/' + cloudId + '/rest/api/3/search/jql')
  assert.equal(search.headers.Authorization, 'Bearer temporary-access-token')
  assert.equal(search.method, 'POST')
  const query = JSON.parse(search.body)
  const { since, until } = first.cursor
  assert.equal(until - since, 30 * 86400000)
  assert.equal(
    query.jql,
    '(' +
      jira.jql +
      ') AND updated >= ' +
      since +
      ' AND updated < ' +
      until +
      ' ORDER BY updated ASC, key ASC',
  )
  assert.equal(query.maxResults, 100)
  assert.ok(!query.fields.includes('comment') && !query.fields.includes('attachment'))
  assert.equal(first.hasMore, true)
  assert.deepEqual(first.items, [
    {
      externalId: '10009',
      title: 'Search is broken',
      text: 'It never works.\n@Support\nPlease fix this.',
      createdAt: '2026-01-03T12:00:00.123Z',
      urgency: 'Critical',
      category: 'Bug',
      person: 'Ana',
      email: 'ana@example.org',
      tags: ['Bug', 'feedback', 'search', 'Web'],
      url: 'https://demo-site.atlassian.net/browse/HELP-9',
    },
  ])
  assert.doesNotMatch(JSON.stringify(first), /private|temporary-access|client-secret|jql/)
  const second = await pull('jira', jira, first.cursor, mock)
  assert.deepEqual(JSON.parse(mock.calls[4].body), { ...query, nextPageToken: 'page+=/' })
  assert.equal(second.items[0].text, 'Summary only')
  assert.equal(second.items[0].person, 'Jira user-10')
  assert.equal(second.hasMore, false)
  assert.deepEqual(second.cursor, { cloudId, since: until - 300000 })
  await pull('jira', jira, second.cursor, mock)
  const nextQuery = JSON.parse(mock.calls[6].body)
  assert.ok(nextQuery.jql.includes('updated >= ' + second.cursor.since))
  assert.equal(nextQuery.nextPageToken, undefined)
  assert.equal(
    mock.calls.every((c) => c.redirect === 'manual'),
    true,
  )
})

test('Jira rejects untrusted site IDs, ambiguous ordering and incomplete page responses', async () => {
  const mock = responses(json({ cloudId: '../arbitrary' }))
  for (const subdomain of [
    'bad.example',
    'host:123',
    'https://acme',
    'bad/other',
    'user@host',
    'bad-',
    'x'.repeat(64),
  ]) {
    await assert.rejects(pull('jira', { ...jira, subdomain }, null, mock), { code: 'invalid_config' })
  }
  for (const jql of [
    '',
    'project = HELP order   BY priority',
    'project = HELP\nORDER BY key',
    'project = HELP) OR (labels = feedback',
    'project = HELP AND labels in (feedback, customer',
    'summary ~ "unfinished',
    'x'.repeat(4097),
  ]) {
    await assert.rejects(pull('jira', { ...jira, jql }, null, mock), { code: 'invalid_config' })
  }
  const quoted = 'project in (HELP, FEED) AND (summary ~ "order by date" OR summary ~ "unclosed (")'
  assert.equal(validateConfig('jira', { ...jira, jql: quoted }).jql, quoted)
  await assert.rejects(pull('jira', jira, { cloudId: 'invalid.example' }, mock), { code: 'invalid_response' })
  assert.equal(mock.calls.length, 0)
  await assert.rejects(pull('jira', jira, null, mock), { code: 'invalid_response' })
  assert.equal(mock.calls.length, 1)
  assert.equal(mock.calls[0].headers.Authorization, undefined)
  for (const response of [
    { issues: [], isLast: false },
    { issues: [], nextPageToken: 'repeat' },
    { issues: [], isLast: true, nextPageToken: 'extra' },
  ]) {
    await assert.rejects(
      pull('jira', jira, { cloudId, next: 'repeat' }, responses(serviceToken(), json(response))),
      { code: 'invalid_response' },
    )
  }
})

test('Service account requests fail closed on OAuth errors and honor rate limits without replaying credentials', async () => {
  for (const [id, config, cursor] of [
    ['jira', jira, { cloudId, next: 'page2' }],
    ['googleplay', googleplay, { next: 'page2' }],
  ]) {
    const rejected = responses(new Response('private-token-error', { status: 400 }))
    await assert.rejects(
      pull(id, config, cursor, rejected),
      (error) => error.code === 'request_rejected' && !error.message.includes('private'),
    )
    assert.equal(rejected.calls.length, 1)
    const malformed = responses(json({ access_token: 'invalid\nheader' }))
    await assert.rejects(pull(id, config, cursor, malformed), { code: 'invalid_response' })
    assert.equal(malformed.calls.length, 1)
    const limited = responses(
      serviceToken(),
      new Response('private', { status: 429, headers: { 'Retry-After': '76' } }),
    )
    await assert.rejects(pull(id, config, cursor, limited), { code: 'rate_limit', retryAfter: 76 })
    assert.equal(limited.calls.length, 2)
  }
})

test('Expired continuation tokens retry only the first page of the same scan, once', async () => {
  const expired = () => new Response('expired', { status: 400 })
  const play = responses(serviceToken(), expired(), json({ reviews: [] }))
  const google = await pull('googleplay', googleplay, { next: 'stale', since: 100, started: 4000 }, play)
  assert.equal(play.calls[1].url.searchParams.get('token'), 'stale')
  assert.ok(!play.calls[2].url.searchParams.has('token'))
  assert.deepEqual(google.cursor, { since: 400 })
  const search = responses(serviceToken(), expired(), json({ issues: [], isLast: true }))
  const result = await pull('jira', jira, { cloudId, since: 100, until: 1000000, next: 'stale' }, search)
  const initial = JSON.parse(search.calls[1].body)
  assert.equal(initial.nextPageToken, 'stale')
  delete initial.nextPageToken
  assert.deepEqual(JSON.parse(search.calls[2].body), initial)
  assert.deepEqual(result.cursor, { cloudId, since: 700000 })
  const repeated = responses(serviceToken(), expired(), expired())
  await assert.rejects(pull('jira', jira, { cloudId, next: 'stale' }, repeated), { code: 'request_rejected' })
  assert.equal(repeated.calls.length, 3)
  const blocked = responses(
    serviceToken(),
    expired(),
    json({ issues: [], nextPageToken: 'new-page' }),
    serviceToken(),
    expired(),
  )
  const restarted = await pull('jira', jira, { cloudId, next: 'stale' }, blocked)
  await assert.rejects(
    pull('jira', jira, restarted.cursor, blocked),
    (error) => error.code === 'page_rejected' && error.retryAfter > 0,
  )
  assert.equal(blocked.calls.length, 5)
  const valid = await pull(
    'jira',
    jira,
    restarted.cursor,
    responses(serviceToken(), json({ issues: [], isLast: true })),
  )
  assert.equal(valid.cursor.restartAfter, undefined)
})

test('provider and network errors are sanitized, retry is limited, Retry-After is propagated', async () => {
  const failure = (status) => new Response('private-data', { status })
  const mock = responses(
    new Response(null, { status: 301, headers: { location: 'https://invalid.example/' } }),
    failure(401),
    failure(403),
    new Response('secret', { status: 429, headers: { 'Retry-After': '87' } }),
    new Response('secret', { status: 403, headers: { 'X-RateLimit-Remaining': '0' } }),
    new Response('secret', { status: 503, headers: { 'Retry-After': '91' } }),
    failure(502),
    json([]),
    new Error('private-data'),
    new Error('private-data'),
  )
  const sync = () => pull('github', github, null, mock)
  await assert.rejects(sync(), { code: 'source_unavailable' })
  await assert.rejects(sync(), { code: 'access_denied' })
  await assert.rejects(sync(), { code: 'access_denied' })
  await assert.rejects(sync(), { code: 'rate_limit', retryAfter: 87, status: 429 })
  await assert.rejects(sync(), { code: 'rate_limit', retryAfter: 60 })
  await assert.rejects(sync(), { code: 'temporary', retryAfter: 91 })
  assert.equal(mock.calls.length, 6)
  assert.deepEqual((await sync()).items, [])
  await assert.rejects(
    sync(),
    (error) => error.code === 'temporary' && !JSON.stringify(error).includes('private-data'),
  )
  assert.equal(mock.calls.length, 10)
  assert.ok(mock.calls.every((call) => call.redirect === 'manual' && call.signal instanceof AbortSignal))
})

test('malformed responses, giant pages, unsafe cursor progress and truncated item IDs fail without a checkpoint', async () => {
  const mock = responses(
    new Response('not-json'),
    json(Array(101).fill({})),
    json({ tickets: [], after_cursor: 'same', end_of_stream: false }),
    json({ conversations: [], pages: { next: {} } }),
    json({ ok: true, messages: [], has_more: true }),
    json([{ id: 'a'.repeat(301), title: 'Bug' }]),
    new Response('a'.repeat(8 * 1024 * 1024 + 1)),
  )
  const before = { after: 'same' }
  for (const [provider, config] of [
    ['github', github],
    ['github', github],
    ['zendesk', zendesk],
    ['intercom', intercom],
    ['slack', slack],
  ]) {
    await assert.rejects(pull(provider, config, before, mock), { code: 'invalid_response' })
  }
  await assert.rejects(pull('github', github, null, mock), { code: 'invalid_record' })
  await assert.rejects(pull('github', github, null, mock), { code: 'too_large' })
  assert.deepEqual(before, { after: 'same' })
})

test('four pulls and a pushed event become one shared work item, preserving all five people across replays', async (t) => {
  const store = openStore(':memory:')
  t.after(() => store.db.close())
  const samples = [
    [
      'slack',
      slack,
      {
        ok: true,
        messages: [
          {
            ts: '1757180000.220201',
            user: 'U12345',
            text: 'Could I schedule a weekly CSV export for Finance?',
          },
        ],
      },
    ],
    [
      'zendesk',
      zendesk,
      {
        after_cursor: 'after',
        end_of_stream: true,
        tickets: [
          {
            id: 7,
            description: 'Our team needs automatic weekly CSV exports.',
            requester: { name: 'Daria', email: 'daria@example.com' },
          },
        ],
      },
    ],
    [
      'intercom',
      intercom,
      {
        conversations: [
          {
            id: '7',
            source: {
              body: '<p>Could I schedule a weekly CSV export?</p>',
              author: { name: 'Moira', type: 'user' },
            },
          },
        ],
      },
    ],
    ['github', github, [{ id: 7, number: 17, body: 'Enable weekly CSV exports', user: { login: 'mo' } }]],
    ['api', null, { externalId: '7', text: 'Please let us schedule weekly CSV exports.', person: 'Leon' }],
  ]
  for (const [provider, config, raw] of samples) {
    const items = config
      ? (await pull(provider, config, null, responses(json(raw)))).items
      : [normalize('api', raw)]
    const options = { origin: 'connection-' + provider, source: provider }
    assert.equal(ingest(store, 'team', items, options).created, 1)
    const replay = ingest(store, 'team', items, options)
    assert.equal(replay.created, 0)
    assert.equal(replay.duplicates, 1)
  }
  const team = store.scope('team')
  const feedback = team.list('feedback')
  assert.equal(feedback.length, 5)
  assert.equal(totalPeople(feedback), 5)
  assert.equal(team.list('theme').length, 1)
  const [theme] = team.list('theme')
  assert.ok(feedback.every((item) => item.themeId === theme.id))
  assert.equal(feedback.filter((item) => item.url).length, 4)
})
