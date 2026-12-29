export const bands = [
  'Promoter',
  'Passive',
  'Detractor',
  'Favorable',
  'Middle',
  'Unfavorable',
  'Unclassified',
]
export const scales = { NPS: 10, CSAT: 5, CES: 7, Stars: 5, Score: 10 }
export function band({ kind, value, max }) {
  if (kind === 'NPS') return value >= 9 ? 'Promoter' : value >= 7 ? 'Passive' : 'Detractor'
  if (kind === 'Score') return 'Unclassified'
  if (kind === 'CES' && max === 7) return value >= 6 ? 'Favorable' : value <= 3 ? 'Unfavorable' : 'Middle'
  return value / max >= 0.8 ? 'Favorable' : value / max <= 0.4 ? 'Unfavorable' : 'Middle'
}
export function ratingSentiment(rating) {
  const group = band(rating)
  return ['Promoter', 'Favorable'].includes(group)
    ? 'Positive'
    : ['Detractor', 'Unfavorable'].includes(group)
      ? 'Negative'
      : 'Neutral'
}
export function summarizeRatings(ratings, kind, max = scales[kind]) {
  const group = ratings.filter((r) => r && r.kind === kind && r.max === max)
  const count = group.length
  let sum = 0,
    positive = 0,
    neutral = 0,
    negative = 0
  const distribution = Object.fromEntries(Array.from({ length: max + 1 }, (_, i) => [i, 0]))
  for (const r of group) {
    distribution[r.value] = (distribution[r.value] || 0) + 1
    sum += r.value
    const s = ratingSentiment(r)
    if (s === 'Positive') positive++
    else if (s === 'Negative') negative++
    else neutral++
  }
  const mean = count ? Math.round((sum * 10) / count) / 10 : null
  const score = !count
    ? null
    : kind === 'NPS'
      ? Math.round((100 * (positive - negative)) / count) || 0
      : kind === 'CSAT'
        ? Math.round((100 * positive) / count)
        : mean
  return { count, score, positive, neutral, negative, mean, distribution }
}
export const ratingLabel = (r) => r.kind + ' ' + r.value + '/' + r.max
