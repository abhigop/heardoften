import Papa from 'papaparse'
import { dayKey, keyText } from './model.js'

export const currencies = Intl.supportedValuesOf('currency')

const formats = new Map()
function formatter(currency, compact) {
  const key = currency + (compact ? 'short' : 'full')
  if (!formats.has(key)) {
    formats.set(
      key,
      new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency,
        ...(compact
          ? { notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 1 }
          : { currencyDisplay: 'code' }),
      }),
    )
  }
  return formats.get(key)
}
const decimals = new Map()
function places(currency) {
  if (!decimals.has(currency))
    decimals.set(currency, formatter(currency, false).resolvedOptions().maximumFractionDigits)
  return decimals.get(currency)
}

export function formatARR(amount, currency, compact = false) {
  if (amount == null) return '—'
  return formatter(currency, compact && (amount === 0 || amount >= 1)).format(amount)
}

// Renewal is a local calendar date, not a moment in the viewer's time zone.
export function renewalDays(renewal, today = dayKey(new Date())) {
  if (!renewal) return null
  const days = (Date.parse(renewal) - Date.parse(today)) / 86400000
  return Number.isInteger(days) ? days : null
}

export function accountKey(name) {
  return keyText(name).normalize('NFC')
}

export function accountIndex(accounts = []) {
  const byName = new Map()
  for (const account of accounts) {
    for (const name of [account.name, ...(account.aliases || [])]) {
      const key = accountKey(name)
      if (key) byName.set(key, account)
    }
  }
  return byName
}

// Group without rewriting any source report. Unmatched names are visible in coverage.
export function groupCompanies(rows, accountsOrIndex, includeEmpty = false) {
  const index = accountsOrIndex instanceof Map ? accountsOrIndex : accountIndex(accountsOrIndex)
  const groups = new Map()
  function group(name, profile) {
    const key = accountKey(profile?.name || name)
    if (!groups.has(key)) groups.set(key, { key, name: profile?.name || name, profile, items: [] })
    return groups.get(key)
  }
  if (includeEmpty) for (const account of new Set(index.values())) group(account.name, account)
  for (const f of rows) {
    if (f.archived) continue
    const key = accountKey(f.company)
    if (key) group(f.company, index.get(key)).items.push(f)
  }
  return [...groups.values()]
}

export function accountImpact(rows, accountsOrIndex) {
  const groups = groupCompanies(rows, accountsOrIndex)
  const sums = new Map()
  let matched = 0,
    valued = 0
  for (const { profile } of groups) {
    if (!profile) continue
    matched++
    if (profile.arr == null) continue
    valued++
    const { currency, arr } = profile
    // Sum minor units separately so floating point and exchange rates never affect grouping.
    const minor = BigInt(Math.round(arr * 10 ** places(currency)))
    sums.set(currency, (sums.get(currency) || 0n) + minor)
  }
  const units = [...sums.keys()].sort()
  const totals = Object.fromEntries(units.map((c) => [c, Number(sums.get(c)) / 10 ** places(c)]))
  const currency = units.length === 1 ? units[0] : null
  const label = units.map((c) => formatARR(totals[c], c, true)).join(' · ') || '—'
  const detail = [
    ...units.map((c) => formatARR(totals[c], c)),
    'ARR recorded for ' +
      valued +
      ' of ' +
      groups.length +
      ' ' +
      (groups.length === 1 ? 'company' : 'companies'),
  ].join(' · ')
  return {
    companies: groups.length,
    matched,
    valued,
    totals,
    currency,
    amount: currency ? totals[currency] : null,
    label,
    detail,
  }
}

// Shared by the browser preview and server writes. Save paths revalidate against live workspace data.
function invalid(message, status = 400) {
  throw Object.assign(new Error(message), { publicMessage: message, status })
}
function text(value, max, label) {
  if (typeof value !== 'string' || value.length > max || /[\x00-\x1f\x7f]/.test(value))
    invalid(label + ' must be plain text up to ' + max + ' characters.')
  return value.trim()
}
function company(value) {
  const name = text(value ?? '', 300, 'Company name')
  if (!name) invalid('Enter a company name.')
  return name
}
function amount(value, currency) {
  if (value === '' || value == null) return null
  if (
    !['string', 'number'].includes(typeof value) ||
    !/^\d+(?:\.\d+)?$/.test(String(value)) ||
    Number(value) > 1e12
  )
    invalid('Use a non-negative ARR up to 1 trillion without a currency symbol or separators.')
  const digits = places(currency)
  if (/[1-9]/.test((String(value).split('.')[1] || '').slice(digits)))
    invalid(currency + ' amounts allow up to ' + digits + ' decimal places.')
  return Number(value)
}

export function accountFields(input, previous, members) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) invalid('Provide company details.')
  const get = (key, fallback) => (Object.hasOwn(input, key) ? input[key] : (previous?.[key] ?? fallback))
  const name = company(get('name', ''))
  const raw = get('aliases', [])
  if (!Array.isArray(raw) || raw.length > 80) invalid('Provide up to 40 aliases.')
  const aliases = new Map()
  const names = [...raw]
  if (previous && !Object.hasOwn(input, 'aliases')) names.push(previous.name)
  for (const value of names) {
    const alias = company(value)
    const key = accountKey(alias)
    if (key !== accountKey(name) && !aliases.has(key)) aliases.set(key, alias)
  }
  if (aliases.size > 40) invalid('Use up to 40 distinct aliases.')
  const currency = text(get('currency', 'USD'), 3, 'Currency').toUpperCase()
  if (!currencies.includes(currency)) invalid('Choose a valid three-letter currency code.')
  const arr = amount(get('arr', null), currency)
  if (previous?.arr == null && arr != null && !input.currency) invalid('Include a currency code with ARR.')
  if (previous?.arr != null && previous.currency !== currency && !Object.hasOwn(input, 'arr'))
    invalid('Enter the ARR in the new currency. Heard Often does not convert amounts.')
  const renewal = text(get('renewal', ''), 10, 'Renewal date')
  if (
    renewal &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(renewal) ||
      !Number.isFinite(Date.parse(renewal)) ||
      new Date(renewal).toISOString().slice(0, 10) !== renewal)
  )
    invalid('Use a valid renewal date in YYYY-MM-DD format.')
  const assigned = get('ownerId', null)
  const ownerId = assigned === '' ? null : assigned
  if (ownerId != null && typeof ownerId !== 'string') invalid('Choose an active teammate as owner.')
  if (ownerId && ownerId !== previous?.ownerId && !members.some((m) => m.active && m.id === ownerId))
    invalid('Choose an active teammate as owner.')
  let crmUrl = text(get('crmUrl', ''), 2048, 'CRM link')
  if (crmUrl) {
    const url = /^https:\/\//i.test(crmUrl) && URL.canParse(crmUrl) ? new URL(crmUrl) : null
    if (!url || url.username || url.password || url.href.length > 2048)
      invalid('Provide a full HTTPS link to the company in your CRM without login details.')
    crmUrl = url.href
  }
  return { name, aliases: [...aliases.values()], arr, currency, renewal, ownerId, crmUrl }
}

// A name or alias can identify only one company, including within one upload.
export function reserveNames(index, fields, previous) {
  for (const name of [fields.name, ...fields.aliases]) {
    const key = accountKey(name)
    const existing = index.get(key)
    if (existing && existing !== previous)
      invalid(
        '“' +
          name +
          '” is already linked to ' +
          existing.name +
          '. Use a distinct name or edit that company.',
        409,
      )
    index.set(key, fields)
  }
}

const columnNames = {
  name: ['name', 'company', 'companyname', 'account', 'accountname'],
  aliases: ['aliases', 'alias', 'othernames'],
  arr: ['arr', 'annualrecurringrevenue'],
  currency: ['currency', 'currencycode', 'arrcurrency'],
  ownerEmail: ['owner', 'owneremail', 'accountowneremail'],
  renewal: ['renewal', 'renewaldate', 'nextrenewal'],
  crmUrl: ['crmurl', 'crmlink', 'accounturl'],
}
export function readAccountCsv(content) {
  const { data, errors } = Papa.parse(content, {
    skipEmptyLines: 'greedy',
    delimitersToGuess: [',', '\t', ';'],
  })
  if (errors.some((e) => e.code !== 'UndetectableDelimiter'))
    invalid('Check the CSV quotes and field separators.')
  const columns = data.shift() || []
  const keys = columns.map((header) => {
    const name = header.trim().toLowerCase().replace(/[ _-]/g, '')
    return Object.keys(columnNames).find((key) => columnNames[key].includes(name))
  })
  if (!keys.includes('name')) invalid('Add a company column to your CSV.')
  const known = keys.filter(Boolean)
  if (new Set(known).size !== known.length)
    invalid('Use one column per field. A header appears more than once.')
  const rows = data.map((cells, i) => {
    if (cells.length !== columns.length)
      invalid('Row ' + (i + 1) + ' has a different number of fields than the header.')
    const fields = {}
    keys.forEach((key, j) => {
      const value = cells[j].trim()
      if (!key || !value) return
      fields[key] =
        key === 'aliases'
          ? value
              .split('|')
              .map((s) => s.trim())
              .filter(Boolean)
          : value
    })
    return fields
  })
  return { rows, ignored: columns.filter((_, i) => !keys[i]) }
}

export function planAccountImport(rows, accounts, members, expected) {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 500)
    invalid('Choose between 1 and 500 companies.')
  if (expected !== undefined && (!Array.isArray(expected) || expected.length !== rows.length))
    invalid('Preview this file before importing.')
  const index = accountIndex(accounts)
  const reserved = new Map(index)
  const targets = new Set()
  const entries = rows.map((row, i) => {
    try {
      const name = company(row?.name)
      const before = index.get(accountKey(name))
      const prior = before ? { id: before.id, version: before.version } : null
      if (
        expected !== undefined &&
        (prior
          ? expected[i]?.id !== prior.id || expected[i]?.version !== prior.version
          : expected[i] !== null)
      )
        invalid('A company changed since the preview. Review this file again.', 409)
      const key = accountKey(before?.name || name)
      if (targets.has(key)) invalid('This company appears twice. Use one row per company.')
      targets.add(key)
      const input = { name: before?.name || name }
      for (const key of ['arr', 'currency', 'renewal', 'crmUrl']) {
        if (row[key] != null && row[key] !== '') input[key] = row[key]
      }
      if (row.ownerEmail) {
        const email = text(row.ownerEmail, 254, 'Owner email').toLowerCase()
        const owner = members.find((m) => m.active && m.email.toLowerCase() === email)
        if (!owner) invalid('Use the work email of an active teammate as owner.')
        input.ownerId = owner.id
      }
      if (row.aliases) {
        if (!Array.isArray(row.aliases)) invalid('Provide aliases as a list.')
        input.aliases = [...(before?.aliases || []), ...row.aliases]
      }
      const fields = accountFields(input, before, members)
      reserveNames(reserved, fields, before)
      const changes = Object.keys(fields).filter(
        (field) => JSON.stringify(fields[field]) !== JSON.stringify(before?.[field]),
      )
      const action = before ? (changes.length ? 'update' : 'keep') : 'create'
      return { action, before, fields, changes, prior }
    } catch (error) {
      if (!error.publicMessage) throw error
      invalid('Row ' + (i + 1) + ' · ' + error.publicMessage, error.status)
    }
  })
  return {
    entries,
    expected: entries.map((e) => e.prior),
    created: entries.filter((e) => e.action === 'create').length,
    updated: entries.filter((e) => e.action === 'update').length,
    unchanged: entries.filter((e) => e.action === 'keep').length,
  }
}
