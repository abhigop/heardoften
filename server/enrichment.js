import { analyze, matchTheme } from './engine.js'
import { rulesFor } from './rules.js'
import { fail } from './store.js'
import { dimensions, keyText } from '../shared/model.js'
import { routeItem } from '../shared/routing.js'

// Agreement points, not a provider probability or a measure of translation quality.
const weights = { category: 35, area: 30, urgency: 20, sentiment: 15 }
const labels = Object.keys(weights)
const urgent = (value) => value === 'Critical' || value === 'High'
const downgrade = (before, after) =>
  urgent(before) && dimensions.urgency.indexOf(after) > dimensions.urgency.indexOf(before)
const unavailable = (f) => f.archived || f.reviewed || f.scoreOnly || !f.text?.trim()
const privacyMarker = /\[(?:name|link|email|secret|handle|number|identifier|hidden)\]/gi

function check(record, draft) {
  if (unavailable(record)) return 'The report is no longer awaiting review.'
  if (!draft || record.id !== draft.id || record.version !== draft.version) return 'The report has changed.'
  if (typeof draft.quote !== 'string' || !draft.quote.trim() || !record.text.includes(draft.quote))
    return 'The supporting quote is missing from the original report.'
  if (labels.some((k) => !dimensions[k].includes(draft[k]))) return 'A suggested label is invalid.'
  return ''
}

function evidence(record, draft) {
  // Privacy placeholders such as [email] must not suggest a topic or trigger a rule.
  const text = (draft.translation || record.text).replace(privacyMarker, ' ').slice(0, 4000)
  return { text, local: analyze({ text }) }
}

export function assessDraft(record, draft) {
  const error = check(record, draft)
  if (error) return { confidence: 0, eligible: false, reason: error }
  const { local } = evidence(record, draft)
  const agrees = labels.filter((k) => draft[k] !== 'Other' && local[k] === draft[k])
  const confidence = agrees.reduce((score, k) => score + weights[k], 0)
  const hold = (reason) => ({ confidence, eligible: false, reason })
  if (downgrade(record.urgency, draft.urgency) || downgrade(local.urgency, draft.urgency))
    return hold('The draft would reduce an urgent report’s priority.')
  if (draft.urgency === 'Critical' && local.urgency !== 'Critical')
    return hold('The local classifier did not confirm critical urgency.')
  if (draft.category === 'Other' || !agrees.length) return hold('The report needs a clearer classification.')
  if (draft.translation && keyText(draft.language) === 'english')
    return hold('The model proposed rewriting an English report.')
  const opposite = (label) =>
    (label === 'Positive' && draft.sentiment === 'Negative') ||
    (label === 'Negative' && draft.sentiment === 'Positive')
  if (
    opposite(local.sentiment) ||
    opposite(record.sentiment) ||
    (local.category !== 'Other' && (draft.category === 'Praise') !== (local.category === 'Praise'))
  )
    return hold('The draft conflicts with existing labels or local evidence about praise or criticism.')
  if (record.translation && draft.translation && record.translation !== draft.translation)
    return hold('A team translation already exists.')
  return {
    confidence,
    eligible: true,
    reason: 'Local labels agree on ' + agrees.join(', ') + '.',
  }
}

function enrichTranslation(next, supplied, text, local) {
  if (text.trim() && local.title !== 'New feedback') next.suggestedTitle = local.title
  if (supplied.has('tags')) return
  const tags = next.tags || []
  const extra = local.tags.filter((tag) => !tags.includes(tag)).slice(0, Math.max(0, 20 - tags.length))
  if (extra.length) next.tags = [...tags, ...extra]
}

function route(scope, next, supplied, text, activeOwners) {
  const rules = rulesFor(scope)
  const skipLink = next.themeId || next.manualLink || next.otherThemes?.length || supplied.has('themeId')
  if (!rules.length && (skipLink || !next.translation)) return
  const themes = scope.list('theme').filter((t) => !t.mergedInto)
  const lookup = new Map(themes.map((t) => [t.id, t]))
  if (rules.length) {
    const protect = Object.fromEntries([...supplied].map((k) => [k, true]))
    if (skipLink) protect.themeId = true
    if (next.ownerId || lookup.get(next.themeId)?.ownerId) protect.ownerId = true
    if (supplied.has('tags')) protect.tag = true
    const before = { ...next, tags: next.tags || [] }
    const routed = { ...before, text: next.text + '\n' + text }
    routeItem(routed, protect, rules, activeOwners, lookup)
    if (routed.routedBy) {
      // Avoid attributing an effect to a rule when every action was protected.
      for (const key of ['ownerId', 'themeId', 'area', 'category', 'urgency', 'tags']) {
        if (routed[key] === before[key] || (key === 'urgency' && downgrade(next.urgency, routed.urgency)))
          continue
        next[key] = routed[key]
        next.routedBy = routed.routedBy
      }
    }
  }
  if (skipLink || next.themeId || !next.translation || next.category === 'Praise') return
  // Keep ambiguous pairs for discovery. Only attach to an existing, distinct match.
  const hit = matchTheme(
    { text },
    themes.map((t) => ({ ...t, examples: scope.examples(t.id) })),
  )
  if (!hit.themeId || hit.score < 0.8) return
  const area = lookup.get(hit.themeId).area
  if (area && next.area && area !== 'Other' && next.area !== 'Other' && area !== next.area) return
  next.themeId = hit.themeId
  next.matchScore = hit.score
  next.matchReasons = hit.reasons
}

// Input is the server-verified draft, never a patch supplied by the reviewer.
export function applyDraft(scope, record, draft, actor, automatic, activeOwners = new Set()) {
  return scope.transaction(() => {
    if (!Number.isInteger(record.version)) fail('Refresh the report before applying a draft.', 409)
    const current = scope.requireRecord('feedback', record.id, record.version)
    const error = check(current, draft)
    if (error) fail(error, 409)
    if (automatic) {
      const assessment = assessDraft(current, draft)
      if (!assessment.eligible) fail(assessment.reason, 409)
    }
    const next = { ...current }
    const supplied = new Set(current.supplied)
    const translated = draft.translation?.trim()
    const canTranslate =
      translated &&
      !current.translation &&
      !supplied.has('translation') &&
      keyText(translated) !== keyText(current.text)
    const known = Array.isArray(current.supplied)
    if (canTranslate) {
      next.translation = translated
      const { text, local } = evidence(current, draft)
      if (known) enrichTranslation(next, supplied, text, local)
    }
    // Older rows carry no per-field provenance. A previous rule only records its name.
    if (known && !current.routedBy) {
      for (const key of labels) {
        if (supplied.has(key) || draft[key] === 'Other') continue
        if (key === 'urgency' && downgrade(current.urgency, draft.urgency)) continue
        next[key] = draft[key]
      }
      if (canTranslate || labels.some((k) => next[k] !== current[k]))
        route(scope, next, supplied, (next.translation || '').replace(privacyMarker, ' '), activeOwners)
    }
    const fields = Object.keys(next).filter((k) => next[k] !== current[k])
    if (!fields.length) return { record: current, fields }
    if (!automatic && known) {
      const accepted = fields.filter((k) => labels.includes(k) || k === 'translation')
      if (accepted.length) next.supplied = [...new Set([...current.supplied, ...accepted])]
    }
    const saved = scope.put('feedback', next)
    scope.log(saved.id, actor, automatic ? 'Applied AI triage' : 'Accepted AI draft', fields.join(', '))
    return { record: saved, fields }
  })
}
