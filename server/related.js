import { rankThemes } from './engine.js'
import { personKey } from '../shared/model.js'
import { maxSemanticThemes } from './semantic.js'
const clean = (f) => (f.translation || f.text || '').slice(0, 1400)
const title = (f) => (f.externalId?.startsWith('transcript:v1:') ? '' : f.title || '')
const words = (f) => new Set((title(f) + ' ' + clean(f)).toLowerCase().match(/[\p{L}\d]{3,}/gu) || [])
// First retrieve a small pool over the whole feed. Uncommon literal words,
// reviewed translations, area and recency all contribute to the shortlist.
function shortlist(input, candidates, limit) {
  if (candidates.length <= limit) return candidates
  const query = words(input)
  const weight = new Map()
  const indexed = candidates.map((row) => {
    const matched = [...words(row)].filter((w) => query.has(w))
    matched.forEach((w) => weight.set(w, (weight.get(w) || 0) + 1))
    return { row, matched }
  })
  const scores = indexed.map(({ row, matched }) => {
    const shared = matched.reduce((sum, w) => sum + Math.log((indexed.length + 1) / (1 + weight.get(w))), 0)
    return { row, score: shared + (input.area !== 'Other' && input.area === row.area ? 1 : 0) }
  })
  scores.sort((a, b) => b.score - a.score || b.row.createdAt.localeCompare(a.row.createdAt))
  const result = scores.slice(0, limit - 24).map((s) => s.row)
  const ids = new Set(result.map((f) => f.id))
  const recent = candidates
    .filter((f) => !ids.has(f.id) && f.area === input.area)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return [...result, ...recent.slice(0, 24)]
}

export async function relatedReports(item, all, semantic, { cross = false, unlinked = false } = {}) {
  const who = personKey(item)
  const candidates = all.filter(
    (f) =>
      f.id !== item.id &&
      !f.archived &&
      !f.scoreOnly &&
      (!who || personKey(f) !== who) &&
      (!cross || f.source !== item.source) &&
      (!unlinked || !f.themeId),
  )
  const pool = shortlist(item, candidates, 240)
  const search = { title: title(item), text: clean(item) }
  const examples = pool.map((f) => ({
    id: f.id,
    title: clean(f).slice(0, 400),
    description: title(f),
    area: f.area,
    examples: [clean(f)],
  }))
  const hits = new Map()
  for (const hit of rankThemes(search, examples, 60)) {
    if (hit.score < 0.32) continue
    hits.set(hit.themeId, {
      id: hit.themeId,
      score: hit.score,
      reason: hit.reasons[0].replace(/The (title|description|example) also mentions/, 'Shared terms ·'),
    })
  }
  let limited = false,
    meaning = 0
  if (semantic && examples.length) {
    try {
      const related = [...examples]
        .sort((a, b) => (hits.get(b.id)?.score || 0) - (hits.get(a.id)?.score || 0))
        .slice(0, maxSemanticThemes)
      const similar = await semantic.rank(search, related, 5)
      meaning = related.length
      for (const hit of similar) {
        const old = hits.get(hit.themeId)
        if (hit.score < 0.55) continue
        hits.set(hit.themeId, {
          id: hit.themeId,
          score: Math.max(hit.score, old?.score || 0) + (old ? 0.08 : 0),
          reason: old ? old.reason + ' · Similar meaning' : 'Similar meaning',
        })
      }
    } catch {
      limited = true
    }
  }
  const index = new Map(pool.map((f) => [f.id, f]))
  const matches = [...hits.values()]
    .filter((h) => index.has(h.id))
    .sort((a, b) => b.score - a.score)
    .slice(0, 30)
    .map(({ id, reason }) => ({ id, version: index.get(id).version, reason }))
  return {
    matches,
    eligible: candidates.length,
    checked: pool.length,
    meaning,
    limited,
    version: item.version,
  }
}
