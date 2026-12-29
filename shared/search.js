import { band, ratingLabel } from './ratings.js'

export function validPeriod(value) {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    value[0] <= value[1] &&
    value.every(
      (v) =>
        typeof v === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(v) &&
        Number.isFinite(Date.parse(v)) &&
        new Date(v).toISOString().slice(0, 10) === v,
    )
  )
}
const normalize = (value) =>
  String(value ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
const textOf = (...values) => values.filter(Boolean).map(normalize).join('\n')
const parts = {
  text: (f) => textOf(f.text, f.title, f.translation),
  source: (f) => normalize(f.source),
  company: (f) => normalize(f.company),
  customer: (f) => textOf(f.person, f.email),
  theme: (f, index) =>
    textOf(index[f.themeId]?.title, ...(f.otherThemes || []).map((id) => index[id]?.title)),
  tag: (f) => textOf(...(f.tags || [])),
  area: (f) => normalize(f.area),
  category: (f) => normalize(f.category),
  id: (f) => textOf(f.id, f.externalId),
  other: (f) =>
    textOf(f.segment, f.sentiment, f.urgency, f.rating && ratingLabel(f.rating), f.rating && band(f.rating)),
}
const keys = Object.keys(parts).filter((k) => k !== 'id')
// Only fixed syntax is interpreted. Values are literal substring tests. An
// uppercase OR starts a new alternative. Other terms in a branch all apply.
export function compileQuery(query, index = {}) {
  if (typeof query !== 'string' || !query.trim()) return null
  const branches = [[]]
  const raw = query.slice(0, 500).replace(/[“”]/g, '"')
  const tokens = raw.match(/(?:[^\s"]+|"[^"]*"?)+/g) || []
  for (const token of tokens) {
    if (token === 'OR') {
      if (branches.at(-1).length) branches.push([])
      continue
    }
    const exclude = token.length > 1 && token.startsWith('-')
    const value = exclude ? token.slice(1) : token
    const colon = value.indexOf(':')
    const prefix = colon > 0 && value.slice(0, colon).toLowerCase()
    const field = Object.hasOwn(parts, prefix) && prefix !== 'other' ? prefix : ''
    const term = normalize((field ? value.slice(colon + 1) : value).replaceAll('"', ''))
    if (term) branches.at(-1).push({ term, field, exclude })
  }
  const alternatives = branches.filter((b) => b.length)
  if (!alternatives.length) return null
  return (f) => {
    const cache = {}
    function get(field) {
      return (cache[field] ??= field ? parts[field](f, index) : keys.map(get).join('\n'))
    }
    return alternatives.some((branch) =>
      branch.every(({ field, term, exclude }) => get(field).includes(term) !== exclude),
    )
  }
}
