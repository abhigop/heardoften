import { rankThemes, analyze } from './engine.js'
import { personKey } from '../shared/model.js'

// Only a review aid. Do not use pairwise transitivity to infer that two issues are the same.
export async function discover(rows, semantic, offset = 0) {
  const candidates = rows
    .filter((f) => !f.scoreOnly && !f.archived && !f.themeId && !f.manualLink)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const items = candidates
    .slice(offset, offset + 80)
    .map((f) =>
      f.translation
        ? { ...f, text: f.translation, suggestedTitle: analyze({ text: f.translation }).title }
        : f,
    )
  const summaries = items.map((f) => ({
    id: f.id,
    title: f.title || f.text.slice(0, 200),
    examples: [f.text.slice(0, 500)],
    area: f.area,
  }))
  const pairs = new Map()
  const byId = new Map(items.map((f) => [f.id, f]))
  function add(a, b, score, method) {
    const left = byId.get(a),
      right = byId.get(b)
    if (!left || !right || a === b) return
    // Praise about an existing capability is rarely a request for a change.
    if ((left.category === 'Praise') !== (right.category === 'Praise')) return
    if (
      method === 'meaning' &&
      score < 0.68 &&
      left.area !== right.area &&
      !['Other', undefined].includes(left.area) &&
      !['Other', undefined].includes(right.area)
    )
      return
    if (
      method === 'meaning' &&
      score < 0.65 &&
      left.category !== right.category &&
      [left.category, right.category].includes('Bug')
    )
      return
    const who = personKey(left),
      other = personKey(right)
    if (who === other && who) return
    if (!who && !other && left.source === right.source) return
    const key = [a, b].sort().join('|')
    if (!pairs.has(key) || score > pairs.get(key).score) pairs.set(key, { a, b, score, method })
  }
  for (const [i, f] of items.entries()) {
    const input = { text: f.text.slice(0, 1000), title: f.title }
    const similar = rankThemes(input, summaries.slice(i + 1), 6)
    for (const hit of similar) if (hit.score >= 0.48) add(f.id, hit.themeId, hit.score, 'phrases')
  }
  let limited = false
  if (semantic && items.length > 1) {
    try {
      for (const { firstId, secondId, score } of await semantic.pairs(items)) {
        if (score >= 0.54) add(firstId, secondId, score, 'meaning')
      }
    } catch {
      limited = true
    }
  }
  const used = new Set(),
    groups = []
  const edges = [...pairs.values()].sort((a, b) => b.score - a.score)
  for (const { a, b, method } of edges) {
    if (used.has(a) || used.has(b)) continue
    const ids = [a, b]
    for (const { a: left, b: right } of edges) {
      if (ids.length === 10) break
      const other = left === a ? right : right === a ? left : null
      if (!other || used.has(other) || ids.includes(other)) continue
      if (pairs.has([b, other].sort().join('|'))) ids.push(other)
    }
    ids.forEach((id) => used.add(id))
    const representative = byId.get(a)
    const title =
      ids
        .map((id) => byId.get(id).suggestedTitle)
        .filter(Boolean)
        .sort((x, y) => x.length - y.length)[0] || analyze(representative).title
    groups.push({ ids, title, method })
  }
  groups.sort((a, b) => b.ids.length - a.ids.length)
  return { groups, checked: items.length, eligible: candidates.length, limited }
}
