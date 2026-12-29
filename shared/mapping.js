import { scales } from './ratings.js'
import { ConnectorError } from './connector-error.js'

export const mapFields = {
  externalId: 'Stable event ID',
  text: 'Feedback text',
  score: 'Rating value',
  title: 'Subject',
  person: 'Customer name',
  email: 'Email',
  company: 'Company',
  segment: 'Segment',
  url: 'Source URL',
  createdAt: 'Submitted at',
}
const validStep = (key) =>
  typeof key === 'string' &&
  !!key.trim() &&
  key.length <= 96 &&
  !['constructor', 'prototype', '__proto__'].includes(key) &&
  !/[\u0000-\u001f]/.test(key)
const invalid = (message) => {
  throw new ConnectorError('invalid_record', message)
}
export function validateMapping(raw) {
  if (
    !raw ||
    typeof raw !== 'object' ||
    Array.isArray(raw) ||
    !raw.paths ||
    typeof raw.paths !== 'object' ||
    Array.isArray(raw.paths)
  )
    invalid('Supply a field mapping.')
  const paths = {}
  for (const [k, path] of Object.entries(raw.paths)) {
    if (
      !Object.hasOwn(mapFields, k) ||
      !Array.isArray(path) ||
      !path.length ||
      path.length > 10 ||
      !path.every(validStep)
    )
      invalid('Choose a valid field path.')
    paths[k] = path
  }
  if (!paths.externalId || (!paths.text && !paths.score))
    invalid('Map a stable ID and either feedback text or a rating.')
  const rating = paths.score ? raw.rating : null
  if (paths.score && (typeof rating !== 'string' || !Object.hasOwn(scales, rating)))
    invalid('Choose a rating type.')
  return { paths, rating }
}
export function mappedItem(mapping, event) {
  if (!event || typeof event !== 'object' || Array.isArray(event)) invalid('Send an object for each event.')
  const out = {}
  for (const [k, path] of Object.entries(mapping.paths)) {
    let value = event
    for (const part of path) {
      value = value && typeof value === 'object' && Object.hasOwn(value, part) ? value[part] : undefined
    }
    if (value == null || value === '') continue
    if (typeof value === 'object' || typeof value === 'boolean')
      invalid('Check the mapping for ' + mapFields[k] + '.')
    if (k === 'score') {
      if (typeof value === 'string' && !/^[0-9]+(?:\.[0-9]+)?$/.test(value.trim()))
        invalid('The mapped score must be a number.')
      out.rating = { kind: mapping.rating, max: scales[mapping.rating], value: Number(value) }
    } else out[k] = value
  }
  if (out.externalId == null) invalid('The mapped event ID is missing.')
  if (!out.text && !out.rating) invalid('No feedback text or score at the mapped fields.')
  return out
}
export function mappingPaths(event) {
  const paths = []
  function visit(row, path) {
    if (path.length > 10 || paths.length >= 220) return
    if (row && typeof row === 'object') {
      for (const [key, val] of Object.entries(row)) {
        if (!validStep(key) || paths.length >= 220) continue
        visit(val, [...path, key])
      }
    } else if (path.length && typeof row !== 'boolean') paths.push(path)
  }
  visit(event, [])
  return paths
}
export const pathLabel = (path) =>
  path.map((k) => (k.includes('.') ? '[' + JSON.stringify(k) + ']' : k)).join('.')
const synonyms = {
  externalId: ['eventid', 'responseid', 'recordid', 'externalid', 'submissionid', 'ticketid', 'id'],
  text: ['feedback', 'comment', 'message', 'answer', 'text', 'body', 'description', 'review'],
  title: ['subject', 'title'],
  email: ['email', 'emailaddress'],
  person: ['customername', 'fullname', 'name'],
  company: ['company', 'organization', 'accountname'],
  segment: ['segment', 'plan'],
  url: ['url', 'link'],
  createdAt: ['submittedat', 'timestamp', 'createdat', 'created', 'date'],
}
export function guessMapping(paths) {
  const out = {}
  for (const [k, words] of Object.entries(synonyms)) {
    for (const word of words) {
      const match = paths.find(
        (p) =>
          p
            .at(-1)
            .toLowerCase()
            .replace(/[^a-z]/g, '') === word,
      )
      if (match) {
        out[k] = match
        break
      }
    }
  }
  return out
}
