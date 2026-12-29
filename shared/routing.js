import { band } from './ratings.js'
import { keyText, dimensions } from './model.js'
export function vocab(taxonomy) {
  return {
    ...dimensions,
    ...Object.fromEntries(
      ['category', 'area'].map((k) => [k, [...new Set([...dimensions[k], ...(taxonomy?.[k] || [])])]]),
    ),
  }
}
export function matchesRule(rule, item) {
  const { phrases = [], ...conditions } = rule.when
  for (const [key, value] of Object.entries(conditions)) {
    const actual =
      key === 'ratingKind'
        ? item.rating?.kind
        : key === 'ratingBand'
          ? item.rating
            ? band(item.rating)
            : ''
          : item[key]
    if (value && keyText(actual) !== keyText(value)) return false
  }
  if (!phrases.length) return true
  const text = keyText([item.title, item.text, ...(item.tags || [])].join(' '))
  return phrases.some((p) => text.includes(keyText(p)))
}
export function routeItem(item, overrides, rules, activeOwners, lookup) {
  const rule = rules.find((r) => r.enabled && matchesRule(r, item))
  if (!rule) return
  for (const [key, val] of Object.entries(rule.then)) {
    if (!val || Object.hasOwn(overrides, key)) continue
    if (key === 'ownerId' && !activeOwners.has(val)) continue
    if (key === 'themeId' && !lookup.has(val)) continue
    if (key === 'tag') {
      if (item.tags.length < 20 && !item.tags.includes(val)) item.tags = [...item.tags, val]
    } else item[key] = val
  }
  item.routedBy = rule.name
}
