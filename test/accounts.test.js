import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import express from 'express'
import { openStore } from '../server/store.js'
import { createAuth } from '../server/auth.js'
import { accountRoutes } from '../server/accounts.js'
import {
  accountFields,
  accountIndex,
  accountImpact,
  accountKey,
  groupCompanies,
  formatARR,
  readAccountCsv,
  renewalDays,
  planAccountImport,
} from '../shared/accounts.js'

const members = [
  { id: 'a', active: true, email: 'ada@example.com', name: 'Ada' },
  { id: 'b', active: false, email: 'max@example.com', name: 'Max' },
]
const input = {
  name: 'Axon Systems',
  aliases: ['Axon SA', 'Axon HQ'],
  arr: 16000,
  currency: 'EUR',
  renewal: '2028-02-29',
  crmUrl: 'https://crm.example/company/123',
  ownerId: 'a',
}
const account = { ...input, id: 'a1', version: 2 }

test('company context combines exact aliases and repeated reporters without guessing other names', () => {
  const rows = [
    { company: ' Axon   Systems ' },
    { company: 'axon hq' },
    { company: 'AXON SA' },
    { company: 'Axon Inc.' },
    { company: 'axon inc.' },
    { company: '  ' },
    { person: 'A' },
    { company: 'Preview', archived: true },
  ]
  const index = accountIndex([account])
  assert.equal(index.get('axon hq'), account)
  assert.equal(accountKey(' Cafe\u0301 '), accountKey('Café'))
  const groups = groupCompanies(rows, index)
  assert.equal(groups.length, 2)
  assert.equal(groups[0].name, account.name)
  assert.equal(groups[0].items.length, 3)
  assert.equal(groups[1].profile, undefined)
  assert.equal(groupCompanies([], index, true).length, 1)
  const result = accountImpact(rows, index)
  assert.equal(result.companies, 2)
  assert.equal(result.matched, 1)
  assert.equal(result.valued, 1)
  assert.equal(result.currency, 'EUR')
  assert.equal(result.amount, 16000)
  assert.equal(result.label, '€16K')
  assert.match(result.detail, /1 of 2 companies/)
  assert.equal(rows[0].company, ' Axon   Systems ')
  assert.equal(accountImpact([], index).label, '—')
})

test('ARR distinguishes missing values from zero and keeps each currency separate', () => {
  const accounts = [
    account,
    { name: 'Alpha', currency: 'USD', arr: 0.1 },
    { name: 'Beta', currency: 'USD', arr: 0.2 },
    { name: 'Zero', currency: 'INR', arr: 0 },
    { name: 'Unknown', currency: 'USD', arr: null },
    { name: 'Unheard', currency: 'USD', arr: 2000000 },
  ]
  const rows = ['Alpha', 'Beta', 'Axon HQ', 'Zero', 'Unknown', 'Other'].map((company) => ({ company }))
  const result = accountImpact(rows, accounts)
  assert.deepEqual(result.totals, { EUR: 16000, USD: 0.3, INR: 0 })
  assert.equal(result.valued, 4)
  assert.equal(result.matched, 5)
  assert.equal(result.companies, 6)
  assert.equal(result.currency, null)
  assert.equal(result.amount, null)
  assert.match(result.label, /€16K/)
  assert.match(result.label, /₹0/)
  assert.equal(accountImpact([{ company: 'Zero' }], accounts).amount, 0)
  assert.equal(accountImpact([{ company: 'Unknown' }], accounts).amount, null)
  assert.match(formatARR(1600, 'INR'), /INR.*1,600/)
  assert.equal(formatARR(null, 'EUR'), '—')
})

test('calendar dates cross year, leap and DST boundaries without offset changes', () => {
  assert.equal(renewalDays('2028-03-01', '2028-02-28'), 2)
  assert.equal(renewalDays('2027-01-01', '2026-12-29'), 3)
  assert.equal(renewalDays('2026-03-09', '2026-03-08'), 1)
  assert.equal(renewalDays('2026-10-31', '2026-11-01'), -1)
  assert.equal(renewalDays(null), null)
  assert.equal(renewalDays('abc'), null)
})

test('validation preserves aliases and enforces real dates, currency precision, links and workspace owner', () => {
  const checked = accountFields(
    { ...input, aliases: ['AXON SYSTEMS', 'Axon HQ', 'axon   HQ'] },
    null,
    members,
  )
  assert.deepEqual(checked.aliases, ['Axon HQ'])
  assert.equal(accountFields({ currency: 'bhd', arr: '1.101' }, account, members).arr, 1.101)
  assert.equal(accountFields({ arr: '123.450' }, account, members).arr, 123.45)
  assert.equal(accountFields({ name: 'New name' }, account, members).aliases.at(-1), account.name)
  assert.equal(accountFields({ arr: '' }, account, members).arr, null)
  for (const patch of [
    { name: ' ' },
    { name: 55 },
    { aliases: [null] },
    { aliases: 'Acme' },
    { currency: 'usd' },
    { currency: 'JPY', arr: '12.1' },
    { currency: 'JPY', arr: '1,200' },
    { currency: 'USD', arr: 0.0001 },
    { currency: 'XYZ', arr: 1 },
    { renewal: '2026-02-29' },
    { renewal: '11/01/2027' },
    { arr: -1 },
    { arr: true },
    { arr: '1e8' },
    { arr: Infinity },
    { arr: 1e15 },
    { crmUrl: 'http://crm.example/' },
    { crmUrl: 'javascript:alert()' },
    { crmUrl: 'https://user:pass@crm.example/' },
    { ownerId: 'b' },
    { ownerId: false },
    { ownerId: 0 },
    { ownerId: 'unknown' },
  ])
    assert.throws(
      () => accountFields(patch, account, members),
      (e) => e.status === 400,
    )
  assert.throws(() => accountFields({ name: 'Missing currency', arr: 123 }, null, members), /currency code/)
  assert.throws(() => accountFields({ arr: 123 }, { ...account, arr: null }, members), /currency code/)
})

test('CSV preview understands aliases and explicit updates, preserving blanks and ignoring unrelated columns', () => {
  const { rows, ignored } = readAccountCsv(
    '\ufeffCompany Name,Aliases,ARR,Currency,Renewal date,Owner email,CRM URL,Skipped\n"Blue, Ltd",Blue HQ | Blue Global,14000.50,inr,2027-03-18,ADA@example.com,https://crm.example/blue,X\nAxon hq,Axon Labs,17000,,,,,Y\n',
  )
  assert.deepEqual(ignored, ['Skipped'])
  const plan = planAccountImport(rows, [account], members)
  assert.deepEqual(plan.expected, [null, { id: 'a1', version: 2 }])
  assert.equal(plan.created, 1)
  assert.equal(plan.updated, 1)
  const [newCo, update] = plan.entries
  assert.equal(newCo.fields.name, 'Blue, Ltd')
  assert.equal(newCo.fields.arr, 14000.5)
  assert.equal(newCo.fields.currency, 'INR')
  assert.equal(newCo.fields.ownerId, 'a')
  assert.deepEqual(newCo.fields.aliases, ['Blue HQ', 'Blue Global'])
  assert.deepEqual(update.fields, { ...input, arr: 17000, aliases: [...input.aliases, 'Axon Labs'] })
  assert.deepEqual(update.changes, ['aliases', 'arr'])
  assert.equal(
    planAccountImport([{ name: 'AXON SA', aliases: ['Axon HQ'] }], [account], members).unchanged,
    1,
  )
  assert.deepEqual(readAccountCsv('company\nNorthstar\n').rows, [{ name: 'Northstar' }])
  assert.deepEqual(readAccountCsv('Company;ARR;Currency\nQ;600;USD\n').rows, [
    { name: 'Q', arr: '600', currency: 'USD' },
  ])
  assert.deepEqual(readAccountCsv('Account\tarr\tcurrency\nX\t300\tUSD').rows, [
    { name: 'X', arr: '300', currency: 'USD' },
  ])
})

test('import rejects conflicting names, invalid values and stale or missing preview records', () => {
  for (const data of [
    'ARR,currency\n1,USD',
    'Company,Name\nA,A',
    'Company,Aliases\nA,Blue,Red',
    'Company,Alias\n"Missing,quote',
  ])
    assert.throws(() => readAccountCsv(data))
  for (const rows of [
    [],
    new Array(501).fill({ name: 'Company' }),
    [{ name: 'Orca', ownerEmail: 'max@example.com' }],
    [{ name: 'Orca', aliases: ['Axon HQ'] }],
    [{ name: 'Orca', aliases: ['B'] }, { name: 'b' }],
    [{ name: 'Y' }, { name: 'Z', aliases: ['y'] }],
    [{ name: 'Axon HQ' }, { name: 'Axon SA' }],
    [{ name: 'Orca', aliases: 'one' }],
    [{ name: 'Orca', arr: 14 }],
    [{ name: 'Acme' }, { name: '' }],
  ])
    assert.throws(() => planAccountImport(rows, [account], members))
  const rows = [{ name: account.name, arr: 90 }]
  for (const expected of [[null], [{ id: 'old', version: 2 }], [{ id: account.id, version: 1 }]])
    assert.throws(
      () => planAccountImport(rows, [account], members, expected),
      (e) => e.status === 409,
    )
})

async function fixture(t) {
  const app = express()
  const store = openStore(':memory:')
  const s = store.scope('w1')
  app.use(express.json())
  const auth = createAuth(app, store.db, { demo: true })
  accountRoutes(app, store, auth)
  app.use((err, req, res, next) =>
    res.status(err.status || 500).json({ error: err.publicMessage || err.message }),
  )
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port + '/api/'
  t.after(() => {
    server.close()
    store.db.close()
  })
  async function client(id) {
    const headers = { 'Content-Type': 'application/json' }
    if (id) {
      const response = await fetch(url + 'auth/demo', {
        method: 'POST',
        headers,
        body: JSON.stringify({ id }),
      })
      assert.equal(response.status, 200)
      headers.Cookie = response.headers.get('set-cookie').split(';')[0]
    }
    return async (body, id = '', status = 200) => {
      const target = id === 'import' ? '/import' : id ? '/' + id : ''
      const response = await fetch(url + 'accounts' + target, {
        method: id && id !== 'import' ? 'PATCH' : 'POST',
        headers,
        body: JSON.stringify(body),
      })
      const data = await response.json()
      assert.equal(
        response.status,
        status,
        'Request to accounts' + target + ' returned ' + JSON.stringify(data),
      )
      return data
    }
  }
  return {
    s,
    store,
    admin: await client('u1'),
    editor: await client('u2'),
    viewer: await client('u4'),
    anon: await client(),
  }
}

test('authenticated company edits require editor access and version, isolate aliases by workspace and leave reports intact', async (t) => {
  const { s, store, admin, editor, viewer, anon } = await fixture(t)
  const body = { ...input, ownerId: 'u1', sample: true, id: 'injected', custom: 'bad' }
  await anon(body, '', 401)
  await viewer(body, '', 403)
  await viewer({ rows: [body], expected: [null] }, 'import', 403)
  await editor({ ...body, ownerId: 'a' }, '', 400)
  const original = s.put('feedback', { id: 'report', company: 'Axon SA', text: 'Original' })
  const other = store.scope('other').put('account', { ...account, id: 'other-id' })
  await admin({ version: other.version }, other.id, 404)
  const created = await editor(body)
  assert.notEqual(created.id, 'injected')
  assert.equal(created.custom, undefined)
  assert.equal(created.sample, undefined)
  await admin({ name: 'axon hq' }, '', 409)
  await admin({ name: 'Other', aliases: ['aXon  systems'] }, '', 409)
  await editor({ name: 'Wrong' }, created.id, 409)
  await viewer({ version: created.version }, created.id, 403)
  const updated = await admin({ version: created.version, name: 'Axon Int.' }, created.id)
  await editor({ version: created.version, arr: 1 }, created.id, 409)
  assert.ok(updated.aliases.includes(created.name))
  assert.deepEqual(s.get('feedback', original.id), original)
  assert.equal(accountImpact(s.list('feedback'), s.list('account')).amount, 16000)
  assert.equal(store.scope('other').get('account', other.id).name, account.name)
  assert.equal(s.list('account').length, 1)
})

test('atomic batch import rechecks preview at save time, retries safely, and does not clear blank fields', async (t) => {
  const { s, admin, editor } = await fixture(t)
  const first = await editor({
    name: 'Aurora',
    aliases: ['Aurora Ltd'],
    arr: 7500,
    currency: 'USD',
    renewal: '2027-01-29',
  })
  const rows = [
    { name: 'Indigo', arr: 100, currency: 'INR', ownerEmail: 'ava@orbit.example' },
    { name: 'Aurora Ltd', arr: 10600 },
  ]
  await editor({ rows }, 'import', 400)
  const { expected } = planAccountImport(
    rows,
    [first],
    [{ id: 'u1', active: true, email: 'ava@orbit.example' }],
  )
  const fresh = await admin({ version: first.version, ownerId: 'u2' }, first.id)
  await editor({ rows, expected }, 'import', 409)
  assert.equal(s.list('account').length, 1)
  expected[1].version = fresh.version
  await editor({ rows: [rows[0], { ...rows[1], renewal: '2033-02-30' }], expected }, 'import', 400)
  assert.equal(s.list('account').length, 1)
  const result = await editor({ rows, expected }, 'import')
  assert.deepEqual(result, { created: 1, updated: 1, unchanged: 0 })
  assert.equal(s.get('account', first.id).ownerId, 'u2')
  assert.equal(s.get('account', first.id).renewal, first.renewal)
  assert.equal(s.get('account', first.id).arr, 10600)
  assert.equal(s.list('account').find((a) => a.name === 'Indigo').ownerId, 'u1')
  await editor({ rows, expected }, 'import', 409)
  const version = s.version()
  const replay = planAccountImport(rows, s.list('account'), [
    { id: 'u1', active: true, email: 'ava@orbit.example' },
  ])
  assert.deepEqual(await editor({ rows, expected: replay.expected }, 'import'), {
    created: 0,
    updated: 0,
    unchanged: 2,
  })
  assert.equal(s.version(), version)
})

test('sample accounts are created once only in demo for recognized fictional reports', () => {
  const store = openStore(':memory:')
  try {
    const s = store.scope('w1')
    const auth = createAuth(express(), store.db, { demo: true })
    s.put('feedback', { id: 'f', sample: true, company: 'Northstar Labs' })
    s.put('feedback', { id: 'f2', sample: true, company: 'Custom text' })
    s.put('feedback', { id: 'f3', company: 'Brightline' })
    accountRoutes(express(), store, auth, { demo: false })
    assert.deepEqual(s.list('account'), [])
    accountRoutes(express(), store, auth, { demo: true })
    assert.equal(s.list('account').length, 1)
    const [sample] = s.list('account')
    assert.equal(sample.name, 'Northstar Labs')
    assert.equal(sample.sample, true)
    assert.ok(sample.arr > 0)
    const updated = s.put('account', { ...sample, arr: 42 })
    accountRoutes(express(), store, auth, { demo: true })
    assert.deepEqual(s.list('account'), [updated])
  } finally {
    store.db.close()
  }
})
