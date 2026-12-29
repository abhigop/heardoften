import { ConnectorError } from './connector-error.js'
export const sheetFields = {
  externalId: 'Unique ID',
  text: 'Feedback',
  person: 'Name',
  email: 'Email',
  company: 'Company',
  segment: 'Segment',
  createdAt: 'ISO date',
  url: 'Source link',
  tags: 'Tags',
  score: 'Rating',
}
export function parseColumns(value) {
  const mapping = {}
  const fail = (message) => {
    throw new ConnectorError('invalid_config', message)
  }
  const used = new Set()
  for (const part of value.split(',')) {
    const [field, letter, ...extra] = part.split('=').map((s) => s.trim())
    if (
      !Object.hasOwn(sheetFields, field) ||
      Object.hasOwn(mapping, field) ||
      !letter ||
      extra.length ||
      !/^[a-z]{1,2}$/i.test(letter)
    )
      fail('Use column letters from A to ZZ.')
    const column = letter.toUpperCase()
    if (used.has(column)) fail('Choose a different column for each field.')
    mapping[field] = column
    used.add(column)
  }
  if (!mapping.externalId || (!mapping.text && !mapping.score))
    fail('Choose a unique ID column and at least one feedback or rating column.')
  return mapping
}
