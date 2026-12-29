import { ConnectorError } from './connector-error.js'
import { scales, ratingLabel } from './ratings.js'

function invalid(message) {
  throw new ConnectorError('invalid_record', message)
}

function string(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function identifier(value) {
  const id = Number.isSafeInteger(value) ? String(value) : string(value)
  if (!id || id.length > 300 || /[\x00-\x1f\x7f]/.test(id)) {
    invalid('Provide a stable externalId of 1 to 300 characters.')
  }
  return id
}

function clip(value, limit, strict, field) {
  const text = string(value).replace(/\x00/g, '')
  if (text.length <= limit) return text
  if (strict) invalid(field + ' exceeds ' + limit + ' characters.')
  return text.slice(0, limit - 1).replace(/[\ud800-\udbff]$/, '') + '…'
}

function isoDate(value) {
  let ms
  if (typeof value === 'number') {
    ms = value < 1e11 ? value * 1000 : value
  } else {
    const input = string(value)
    const date = input.slice(0, 10)
    // Date.parse alone quietly accepts impossible dates and locale-specific
    // formats. A missing time is midnight UTC. A time must include its zone.
    if (
      !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))?$/i.test(input) ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date
    ) {
      invalid('Provide an ISO 8601 date or timestamp with timezone in createdAt.')
    }
    ms = Date.parse(input)
  }
  if (!Number.isFinite(ms) || ms < 0 || ms > 253402300799999) invalid('Provide a valid date in createdAt.')
  return new Date(ms).toISOString()
}

function safeUrl(value) {
  const raw = string(value)
  if (raw.length > 2048 || !/^https?:\/\//i.test(raw) || !URL.canParse(raw)) {
    invalid('Provide an HTTP or HTTPS source link up to 2048 characters.')
  }
  const url = new URL(raw)
  if (url.username || url.password || url.href.length > 2048) {
    invalid('Provide a valid source link without embedded credentials.')
  }
  return url.href
}

export function validateRating(input) {
  const { value, max, kind } = input ?? {}
  if (typeof kind !== 'string' || !Object.hasOwn(scales, kind))
    invalid('Choose a rating kind of NPS, CSAT, Stars, CES or Score.')
  if (!Number.isInteger(max) || max < 1 || max > 100) invalid('Rating max must be an integer from 1 to 100.')
  if (!Number.isFinite(value) || value < 0 || value > max)
    invalid('Provide a numeric rating between 0 and max.')
  if (kind === 'NPS' && (max !== 10 || !Number.isInteger(value)))
    invalid('NPS requires a whole number from 0 to 10 and max 10.')
  if (kind === 'Stars' && (max !== 5 || value < 1 || !Number.isInteger(value)))
    invalid('Stars requires a whole number from 1 to 5 and max 5.')
  return { kind, value, max }
}

function feedback(raw, strict = false) {
  const rating = raw.rating == null ? null : validateRating(raw.rating)
  const scoreText = rating ? ratingLabel(rating) : ''
  if (strict && raw.text != null && typeof raw.text !== 'string') invalid('Feedback text must be a string.')
  const text = clip(raw.text, 20000, strict, 'text') || scoreText
  if (!text && !strict) return null // Skip attachment-only records.
  if (!text) invalid('Provide the feedback in text.')
  const item = { externalId: identifier(raw.externalId), text }
  if (rating) {
    item.rating = rating
    if (text === scoreText) item.scoreOnly = true
  }
  for (const [key, limit] of Object.entries({
    title: 300,
    person: 300,
    company: 300,
    segment: 100,
    category: 100,
    area: 100,
    sentiment: 100,
    urgency: 100,
  })) {
    if (strict && raw[key] != null && typeof raw[key] !== 'string') invalid(key + ' must be text.')
    const value = clip(raw[key], limit, strict, key)
    if (value) item[key] = value
  }
  if (raw.email) {
    const email = string(raw.email)
    if (email.length <= 300 && /^[^\s@]+@[^\s@]+$/.test(email)) item.email = email
    else if (strict) invalid('Provide a valid email address.')
  }
  if (raw.url) item.url = safeUrl(raw.url)
  if (raw.createdAt != null && raw.createdAt !== '') item.createdAt = isoDate(raw.createdAt)
  if (raw.tags != null) {
    if (
      !Array.isArray(raw.tags) ||
      (strict && (raw.tags.length > 20 || raw.tags.some((tag) => typeof tag !== 'string')))
    ) {
      invalid('Provide tags as a list of up to 20 strings.')
    }
    const tags = raw.tags.map((value) => clip(value, 60, strict, 'Tag')).filter(Boolean)
    if (tags.length) item.tags = [...new Set(tags)].slice(0, 20)
  }
  return item
}

export { invalid, string, identifier, feedback }
