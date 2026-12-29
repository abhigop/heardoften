import { linked } from './model.js'
export function highlightFor(item, id) {
  if (!id || !linked(item, id)) return
  return item.highlights?.find((h) => h.themeId === id && !h.inactive)
}
export function themeEvidence(item, id) {
  const hit = highlightFor(item, id)
  return hit ? item.text.slice(hit.start, hit.end) : item.text
}
export function splitEvidence(item) {
  const active = (item.highlights || []).filter((h) => !h.inactive && linked(item, h.themeId))
  const points = [...new Set([0, item.text.length, ...active.flatMap((h) => [h.start, h.end])])].sort(
    (a, b) => a - b,
  )
  return points.slice(1).map((end, i) => {
    const start = points[i]
    return {
      text: item.text.slice(start, end),
      ids: active.filter((h) => h.start < end && h.end > start).map((h) => h.themeId),
    }
  })
}
export function mergedHighlights(highlights = [], from, to) {
  const target = highlights.find((h) => h.themeId === to)
  return highlights
    .filter((h) => h.themeId !== from || !target)
    .map((h) => (h.themeId === from ? { ...h, themeId: to } : h))
}
export function selectedRange(text, start, end) {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > text.length || start >= end)
    return null
  const input = text.slice(start, end)
  const quote = input.trim()
  if (quote.length < 3 || quote.length > 2000 || !quote.isWellFormed()) return null
  start += input.length - input.trimStart().length
  return { start, end: start + quote.length }
}
