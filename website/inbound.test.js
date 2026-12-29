// All provider examples are synthetic. No external access or API key is needed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHmac, randomUUID } from 'node:crypto'
import { email, github, whatsapp } from './inbound/index.js'

const config = {
  GITHUB_WEBHOOK_SECRET: randomUUID(),
  WHATSAPP_APP_SECRET: randomUUID(),
  WHATSAPP_VERIFY_TOKEN: randomUUID(),
  WHATSAPP_PHONE_NUMBER_ID: '12345',
  FEEDBACK_EMAIL: 'feedback@heardoften.com',
}
const host = 'https://heardoften.com/api/hooks/'
const repo = { full_name: 'abhigop/heardoften' }
const strings = { channel: 15, externalId: 350, type: 10, contact: 254, author: 150, message: 4000, url: 700 }

function inbox() {
  const records = new Map()
  return {
    all: () => [...records.values()],
    save: async (row) => {
      for (const [name, max] of Object.entries(strings)) {
        assert.equal(typeof row[name], 'string')
        assert.ok(row[name].length <= max && row[name].isWellFormed())
      }
      assert.ok(row.externalId && row.message && row.channel)
      const id = row.channel + ':' + row.externalId
      if (!records.has(id)) records.set(id, row)
    },
  }
}

function signed(channel, data, { event = 'issues', signature, headers, json = true } = {}) {
  const token = channel === 'github' ? config.GITHUB_WEBHOOK_SECRET : config.WHATSAPP_APP_SECRET
  const body = json ? JSON.stringify(data, null, 2) : data
  const sign = 'sha256=' + createHmac('sha256', token).update(body).digest('hex')
  return new Request(host + channel, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-GitHub-Delivery': randomUUID(),
      'X-GitHub-Event': event,
      'X-Hub-Signature-256': signature ?? sign,
      ...headers,
    },
    body,
  })
}

const person = { type: 'User', login: 'example' }
const issue = {
  number: 87,
  title: 'Save my filters',
  user: person,
  body: 'Keep my view 🙏',
  labels: [{ name: 'enhancement' }],
}
const opened = { repository: repo, issue, action: 'opened', sender: person }
const comment = { id: 1537, body: 'I have the same issue.', user: person }
const created = { ...opened, action: 'created', comment }
const gh = (data, options) => signed('github', data, options)
const note = (id) => ({ id, from: '441111111111', type: 'text', text: { body: 'Add a feedback button.' } })
const change = (messages, extras = {}) => ({
  field: 'messages',
  value: {
    messaging_product: 'whatsapp',
    metadata: { phone_number_id: config.WHATSAPP_PHONE_NUMBER_ID },
    contacts: [{ wa_id: '441111111111', profile: { name: 'Jamie' } }],
    messages,
    ...extras,
  },
})
const wa = (...changes) => signed('whatsapp', { object: 'whatsapp_business_account', entry: [{ changes }] })

test('GitHub accepts signed pings, opened issues and issue comments with stable source IDs', async () => {
  const db = inbox()
  assert.equal((await github(gh({ repository: repo }, { event: 'ping' }), config, db.save)).status, 200)
  assert.equal(db.all().length, 0)
  for (let i = 0; i < 2; i++) {
    assert.equal((await github(gh(opened), config, db.save)).status, 200)
    assert.equal((await github(gh(created, { event: 'issue_comment' }), config, db.save)).status, 200)
  }
  assert.deepEqual(db.all(), [
    {
      channel: 'github',
      externalId: 'issue:87',
      message: 'Save my filters\n\nKeep my view 🙏',
      type: 'idea',
      author: 'example',
      contact: '@example',
      url: 'https://github.com/abhigop/heardoften/issues/87',
    },
    {
      channel: 'github',
      externalId: 'comment:1537',
      message: comment.body,
      type: 'idea',
      author: 'example',
      contact: '@example',
      url: 'https://github.com/abhigop/heardoften/issues/87#issuecomment-1537',
    },
  ])
})

test('GitHub limits capture to this repo, skips PRs, bots, edits, reopens and unrelated events', async () => {
  const db = inbox()
  const bot = { type: 'Bot', login: 'action[bot]' }
  assert.equal(
    (await github(gh({ ...opened, repository: { full_name: 'other/repo' } }), config, db.save)).status,
    403,
  )
  for (const payload of [
    { ...opened, issue: { ...issue, pull_request: {} } },
    { ...opened, sender: bot },
    { ...opened, issue: { ...issue, user: bot } },
    { ...opened, action: 'reopened' },
    { ...opened, action: 'edited' },
  ])
    await github(gh(payload), config, db.save)
  for (const payload of [
    { ...created, action: 'edited' },
    { ...created, comment: { ...comment, user: bot } },
    { ...created, issue: { ...issue, pull_request: {} } },
    { ...created, comment: { ...comment, body: '' } },
  ])
    await github(gh(payload, { event: 'issue_comment' }), config, db.save)
  await github(gh(opened, { event: 'pull_request' }), config, db.save)
  assert.deepEqual(db.all(), [])
})

test('GitHub recognizes the project issue forms and never trusts payload links', async () => {
  const db = inbox()
  for (const [index, body] of [
    '### How can we reproduce it?',
    '### Who needs this and what are they trying to do?',
    null,
  ].entries()) {
    const item = { ...issue, body, number: index + 1, labels: [], html_url: 'javascript:bad' }
    await github(gh({ ...opened, issue: item }), config, db.save)
  }
  assert.deepEqual(
    db.all().map((r) => r.type),
    ['bug', 'idea', 'other'],
  )
  assert.ok(db.all().every((row) => row.url.startsWith('https://github.com/abhigop/heardoften/issues/')))
  assert.equal(db.all()[2].message, issue.title)
})

test('HMAC verifies original bytes. Missing keys, invalid signatures, JSON and oversized bodies fail closed', async () => {
  const db = inbox()
  const correct = gh(opened).headers.get('x-hub-signature-256')
  assert.equal((await github(gh(opened), {}, db.save)).status, 503)
  for (const signature of ['', 'sha1=xyz', 'sha256=' + '0'.repeat(64), correct]) {
    const changed = gh(JSON.stringify(opened), { json: false, signature })
    assert.equal((await github(changed, config, db.save)).status, 401)
  }
  assert.equal((await github(gh('{', { json: false }), config, db.save)).status, 400)
  assert.equal(
    (await github(gh(opened, { headers: { 'Content-Type': 'text/plain' } }), config, db.save)).status,
    415,
  )
  for (const headers of [{}, { 'Content-Length': '12' }]) {
    assert.equal((await github(gh('a'.repeat(1024 * 1024), { headers }), config, db.save)).status, 413)
  }
  assert.deepEqual(db.all(), [])
  const transient = await github(gh(opened), config, async () => {
    throw Error('sensitive details')
  })
  assert.equal(transient.status, 503)
  assert.doesNotMatch(await transient.text(), /sensitive/)
})

test('WhatsApp returns only a matching verification challenge', async () => {
  const db = inbox()
  const challenge = (token, mode = 'subscribe') =>
    new Request(
      host +
        'whatsapp?' +
        new URLSearchParams({
          'hub.mode': mode,
          'hub.verify_token': token,
          'hub.challenge': '123456',
        }),
    )
  const match = await whatsapp(challenge(config.WHATSAPP_VERIFY_TOKEN), config, db.save)
  assert.equal(match.status, 200)
  assert.equal(await match.text(), '123456')
  assert.equal(match.headers.get('Cache-Control'), 'no-store')
  assert.equal((await whatsapp(challenge('wrong'), config, db.save)).status, 403)
  assert.equal((await whatsapp(challenge(config.WHATSAPP_VERIFY_TOKEN + '\0'), config, db.save)).status, 403)
  assert.equal((await whatsapp(challenge(config.WHATSAPP_VERIFY_TOKEN, 'foo'), config, db.save)).status, 403)
  assert.equal((await whatsapp(challenge(''), {}, db.save)).status, 503)
  assert.deepEqual(db.all(), [])
})

test('WhatsApp imports signed text and captions once, matching contacts per sender and excluding status notifications', async () => {
  const db = inbox()
  const picture = {
    id: 'wamid.2',
    type: 'image',
    from: '443333333333',
    image: { id: 'private', caption: 'The graph is missing.' },
  }
  const items = [note('wamid.1'), picture, { ...picture, id: 'wamid.3', image: { id: 'ignored' } }]
  for (let i = 0; i < 2; i++) {
    const request = wa(
      change(undefined, { statuses: [{ id: 'receipt', status: 'read' }] }),
      change([note('ignored')], { metadata: { phone_number_id: '999' } }),
      change(items),
    )
    assert.equal((await whatsapp(request, config, db.save)).status, 200)
  }
  assert.deepEqual(db.all(), [
    {
      channel: 'whatsapp',
      externalId: 'wamid.1',
      message: 'Add a feedback button.',
      type: 'other',
      author: 'Jamie',
      contact: '+441111111111',
      url: '',
    },
    {
      channel: 'whatsapp',
      externalId: 'wamid.2',
      message: 'The graph is missing.',
      type: 'other',
      author: '',
      contact: '+443333333333',
      url: '',
    },
  ])
})

test('WhatsApp ignores malformed senders and cannot be enabled by the verification token alone', async () => {
  const db = inbox()
  const items = [note('id')]
  for (const key of ['WHATSAPP_APP_SECRET', 'WHATSAPP_PHONE_NUMBER_ID']) {
    assert.equal((await whatsapp(wa(change(items)), { ...config, [key]: '' }, db.save)).status, 503)
  }
  assert.equal(
    (await whatsapp(wa(change(items)), { ...config, WHATSAPP_APP_SECRET: 'unknown' }, db.save)).status,
    401,
  )
  await whatsapp(wa(change([{ ...note('malformed'), from: 'bad' }])), config, db.save)
  assert.deepEqual(db.all(), [])
})

test('WhatsApp retry after partial persistence is idempotent', async () => {
  const db = inbox()
  const batch = () => wa(change([note('one'), note('two')]))
  const failOnSecond = async (item) => {
    if (item.externalId === 'two') throw Error('Storage offline')
    await db.save(item)
  }
  assert.equal((await whatsapp(batch(), config, failOnSecond)).status, 503)
  assert.equal(db.all().length, 1)
  assert.equal((await whatsapp(batch(), config, db.save)).status, 200)
  assert.equal(db.all().length, 2)
})

function mail(options = {}) {
  const headers = new Headers({
    From: 'Ada <ada@example.org>',
    'Message-ID': '<feedback-42@example.org>',
    Subject: 'New idea',
    'Content-Type': 'text/plain; charset=utf-8',
    ...options.headers,
  })
  const source =
    [...headers].map(([k, v]) => k + ': ' + v).join('\r\n') +
    '\r\n\r\n' +
    (options.body ?? 'Add a chart please.')
  const data = new Blob([source])
  return {
    to: options.to ?? config.FEEDBACK_EMAIL,
    from: options.from ?? 'ada@example.org',
    headers,
    raw: data.stream(),
    rawSize: options.size ?? data.size,
    setReject(reason) {
      this.rejected = reason
    },
  }
}

test('Email parses encoded headers and plain text, ignores attachments and deduplicates redelivery', async () => {
  const db = inbox()
  const multipart = {
    headers: {
      'Content-Type': 'multipart/mixed; boundary="BOUNDARY"',
      Subject: '=?UTF-8?Q?R=C3=A9sum=C3=A9?=',
    },
    body: [
      '--BOUNDARY',
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      'Please add search =E2=9C=93',
      '--BOUNDARY',
      'Content-Type: text/plain',
      'Content-Disposition: attachment; filename="sample.txt"',
      '',
      'private file content',
      '--BOUNDARY',
      'Content-Type: message/rfc822',
      '',
      'From: ignored@example.org',
      'Subject: private',
      '',
      'not the original',
      '--BOUNDARY--',
    ].join('\r\n'),
  }
  await email(mail(multipart), config, db.save)
  await email(
    mail({ ...multipart, headers: { ...multipart.headers, Received: 'additional-hop.example' } }),
    config,
    db.save,
  )
  assert.equal(db.all().length, 1)
  const [item] = db.all()
  assert.match(item.externalId, /^mail:[0-9a-f]{64}$/)
  assert.deepEqual(item, {
    channel: 'email',
    type: 'other',
    externalId: item.externalId,
    author: 'Ada',
    message: 'Résumé\n\nPlease add search ✓',
    contact: 'ada@example.org',
    url: '',
  })
})

test('HTML-only feedback is converted to text and a different From or Reply-To cannot replace the envelope sender', async () => {
  const db = inbox()
  const message = mail({
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      From: 'Other <other@example.org>',
      'Reply-To': 'different@example.org',
    },
    body: '<style>ignored</style><div hidden>secret</div><p>Bugs &amp; <em>fixes</em></p><img src="https://example.org/private"><script>ignored</script>',
  })
  await email(message, config, db.save)
  assert.equal(db.all()[0].message, 'New idea\n\nBugs & fixes')
  assert.equal(db.all()[0].contact, 'ada@example.org')
  assert.equal(db.all()[0].author, '')
})

test('Email routing rejects unknown targets, missing senders, large messages and attachment-only mail', async () => {
  const db = inbox()
  for (const options of [
    { to: 'unknown@heardoften.com' },
    { from: '' },
    { from: 'invalid' },
    { size: 1024 * 1024 + 1 },
    { size: 8, body: 'x'.repeat(1024 * 1024 + 1) },
    { headers: { 'Content-Disposition': 'attachment; filename="private.txt"' } },
    { body: ' ' },
  ]) {
    const m = mail(options)
    await email(m, config, db.save)
    assert.ok(m.rejected)
  }
  const disabled = mail()
  await email(disabled, {}, db.save)
  assert.ok(disabled.rejected)
  assert.deepEqual(db.all(), [])
})

test('Email filters auto responders, mailing lists, bounce senders and loops', async () => {
  const db = inbox()
  for (const options of [
    { from: 'mailer-daemon@example.org' },
    { from: config.FEEDBACK_EMAIL },
    { from: 'noreply@example.org' },
    { headers: { 'Auto-Submitted': 'auto-replied' } },
    { headers: { 'List-ID': 'sample' } },
    { headers: { Precedence: 'bulk' } },
    { headers: { 'Content-Type': 'multipart/report' } },
  ])
    await email(mail(options), config, db.save)
  assert.deepEqual(db.all(), [])
})

test('Email content fallback is sender-scoped, bounded and safe to retry on storage failure', async () => {
  const db = inbox()
  const same = { headers: { 'Message-ID': '', 'Auto-Submitted': 'no' }, body: '🍉'.repeat(2100) }
  await email(mail(same), config, db.save)
  await email(mail(same), config, db.save)
  await email(mail({ ...same, from: 'someone@example.org' }), config, db.save)
  assert.equal(db.all().length, 2)
  assert.equal(db.all()[0].message.length <= 4000, true)
  assert.ok(db.all()[0].message.endsWith('…'))
  const retry = mail()
  await assert.rejects(
    email(retry, config, () => {
      throw Error('private information')
    }),
    /^Error: Unable to store incoming mail$/,
  )
  assert.equal(retry.rejected, undefined)
})
