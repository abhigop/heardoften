// A theme can have many independent voices. A repost must have the same words
// and provenance. Similarity of meaning by itself never suggests a duplicate.
import { keyText, personKey } from './model.js'

function cleanQuote(f) {
  return keyText(f.text)
    .normalize('NFC')
    .replace(/^["“]|["”]$/g, '')
    .trim()
}
export function repeatReason(a, b) {
  if (a.id === b.id || a.archived || b.archived || a.scoreOnly || b.scoreOnly) return ''
  const text = cleanQuote(a)
  if (text.length < 24 || text !== cleanQuote(b)) return ''
  const who = personKey(a),
    other = personKey(b)
  if (who && other && who !== other) return ''
  if (a.company && b.company && keyText(a.company) !== keyText(b.company) && (!a.email || !b.email)) return ''
  if (who && other) return 'Same customer and wording'
  if (a.url && a.url === b.url) return 'Same source link and wording'
  return ''
}
export function repeatGroups(rows) {
  const quotes = new Map()
  const result = []
  const ordered = [...rows].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
  for (const row of ordered) {
    if (row.archived || row.scoreOnly) continue
    const text = cleanQuote(row)
    if (text.length < 24) continue
    const who = personKey(row)
    const keys = []
    if (who) keys.push('person:' + who)
    if (row.url) keys.push('url:' + row.url)
    if (!keys.length) continue
    let found = false
    for (const key of keys) {
      const k = JSON.stringify([text, key])
      const prior = quotes.get(k)
      if (!prior) {
        quotes.set(k, row)
        continue
      }
      if (found || row.separateFrom?.includes(prior.id) || prior.separateFrom?.includes(row.id)) continue
      const reason = repeatReason(row, prior)
      if (reason) {
        result.push({ original: prior, repeat: row, reason })
        found = true
      }
    }
  }
  return result
}

export function canConsolidate(f) {
  return !(f.archived || f.rating || f.source === 'Customer portal' || f.followUp === 'Requested')
}
