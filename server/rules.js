import { clean, asObject, oneOf, fail, uid, now } from './store.js'
import { scales, bands } from '../shared/ratings.js'
import { vocab, matchesRule } from '../shared/routing.js'
import { keyText } from '../shared/model.js'
export const taxonomy = (s) =>
  s.get('policy', 'taxonomy') || { id: 'taxonomy', area: [], category: [], version: 0 }
export const rulesFor = (s) => s.list('rule').sort((a, b) => b.createdAt.localeCompare(a.createdAt))

function validate(s, body, members) {
  const name = clean(body.name, 80, true, 'Rule name')
  const input = asObject(body.when),
    action = asObject(body.then)
  const options = { ...vocab(taxonomy(s)), ratingKind: Object.keys(scales), ratingBand: bands }
  const when = {},
    then = {}
  if (input.phrases) {
    if (!Array.isArray(input.phrases) || input.phrases.length > 20) fail('Choose up to 20 phrases.')
    when.phrases = input.phrases.map((v) => clean(v, 100, true, 'Phrase'))
    if (!when.phrases.length) delete when.phrases
  }
  for (const key of [
    'area',
    'source',
    'category',
    'sentiment',
    'segment',
    'urgency',
    'ratingKind',
    'ratingBand',
  ]) {
    if (input[key])
      when[key] = options[key] ? oneOf(input[key], options[key], key) : clean(input[key], 100, true, key)
  }
  if (when.ratingKind && when.ratingBand) {
    const groups =
      when.ratingKind === 'NPS'
        ? bands.slice(0, 3)
        : when.ratingKind === 'Score'
          ? ['Unclassified']
          : bands.slice(3, 6)
    if (!groups.includes(when.ratingBand)) fail('Choose a rating group that belongs to the selected scale.')
  }
  if (!Object.keys(when).length) fail('Add at least one condition.')
  for (const key of ['area', 'category', 'urgency']) {
    if (action[key]) then[key] = oneOf(action[key], options[key], key)
  }
  if (action.tag) then.tag = clean(action.tag, 60, true, 'Tag')
  if (action.ownerId)
    then.ownerId = oneOf(
      action.ownerId,
      members.filter((m) => m.active).map((m) => m.id),
      'owner',
    )
  if (action.themeId) {
    const theme = s.requireRecord('theme', action.themeId)
    if (theme.mergedInto) fail('Select an active theme.')
    then.themeId = theme.id
  }
  if (!Object.keys(then).length) fail('Choose an action for matching feedback.')
  return { name, when, then }
}
function backfill(s, rule, team) {
  if (!rule.enabled) fail('Enable the rule before applying it to existing reports.', 409)
  const rules = rulesFor(s).filter((r) => r.enabled)
  const members = new Set(team.filter((m) => m.active).map((m) => m.id))
  const themes = new Map(
    s
      .list('theme')
      .filter((t) => !t.mergedInto)
      .map((t) => [t.id, t]),
  )
  return (f) => {
    if (f.archived || f.reviewed || rules.find((r) => matchesRule(r, f))?.id !== rule.id) return null
    const patch = {}
    for (const [key, value] of Object.entries(rule.then)) {
      if (!value || f[key] === value || f.supplied?.includes(key)) continue
      if (key === 'tag') {
        if (!f.tags.includes(value) && f.tags.length < 20) patch.tags = [...f.tags, value]
      } else if (key === 'themeId') {
        if (!f.themeId && !f.manualLink && !f.scoreOnly && themes.has(value)) patch.themeId = value
      } else if (key === 'ownerId') {
        if (!f.ownerId && !themes.get(f.themeId)?.ownerId && members.has(value)) patch.ownerId = value
      } else if (['urgency', 'area', 'category'].includes(key)) {
        // Older records have no field provenance. Never overwrite their labels.
        if (f.supplied && !f.routedBy) patch[key] = value
      }
    }
    return Object.keys(patch).length ? patch : null
  }
}
export function ruleRoutes(app, store, auth) {
  app.get('/api/rules/:id/preview', auth.requireAdmin, (req, res) => {
    const s = store.scope(req.user.workspaceId)
    const rule = s.requireRecord('rule', req.params.id)
    const suggest = backfill(s, rule, auth.listMembers(s.space))
    const proposals = []
    let total = 0
    for (const item of s.list('feedback')) {
      const patch = suggest(item)
      if (!patch) continue
      total++
      if (proposals.length < 250) proposals.push({ id: item.id, version: item.version, patch })
    }
    res.json({ version: rule.version, proposals, total })
  })
  app.post('/api/rules/:id/apply', auth.requireAdmin, (req, res) => {
    const s = store.scope(req.user.workspaceId)
    const { items, version } = asObject(req.body)
    if (!Number.isInteger(version) || !Array.isArray(items) || items.length < 1 || items.length > 250)
      fail('Preview a rule and choose 1 to 250 reports.')
    res.json(
      s.transaction(() => {
        const rule = s.requireRecord('rule', req.params.id, version)
        const suggest = backfill(s, rule, auth.listMembers(s.space))
        const seen = new Set()
        for (const ref of items) {
          if (!Number.isInteger(asObject(ref).version) || seen.has(ref.id))
            fail('Choose each previewed report once.')
          const f = s.requireRecord('feedback', ref.id, ref.version)
          const patch = suggest(f)
          if (!patch || JSON.stringify(patch) !== JSON.stringify(ref.patch))
            fail('The preview has changed. Preview again before applying.', 409)
          seen.add(f.id)
          s.put('feedback', {
            ...f,
            ...patch,
            routedBy: rule.name,
            ...(patch.themeId ? { matchScore: null, matchReasons: [] } : {}),
          })
          s.log(
            f.id,
            req.user.name,
            'Applied routing rule',
            rule.name + ' · ' + Object.keys(patch).join(', '),
          )
        }
        s.log(rule.id, req.user.name, 'Applied to existing reports', String(items.length))
        return { updated: items.length }
      }),
    )
  })
  app.post('/api/taxonomy', auth.requireAdmin, (req, res) => {
    const s = store.scope(req.user.workspaceId)
    const { key, value } = asObject(req.body)
    oneOf(key, ['category', 'area'], 'field')
    const item = clean(value, 60, true, 'Label')
    const current = taxonomy(s)
    if (vocab(current)[key].some((v) => keyText(v) === keyText(item))) fail('This label already exists.')
    if (current[key].length >= 200) fail('Use up to 200 custom labels per field.')
    res.json(
      s.transaction(() => {
        s.log('taxonomy', req.user.name, 'Added ' + key, item)
        return s.put('policy', { ...current, [key]: [...current[key], item] })
      }),
    )
  })
  app.post('/api/rules', auth.requireAdmin, (req, res) => {
    const s = store.scope(req.user.workspaceId)
    const rule = validate(s, asObject(req.body), auth.listMembers(s.space))
    if (s.list('rule').length >= 250) fail('Edit an existing rule. This workspace already has 250 rules.')
    res.json(
      s.transaction(() => {
        const data = s.put('rule', { ...rule, id: uid(), enabled: true, createdAt: now() })
        s.log(data.id, req.user.name, 'Created rule', data.name)
        return data
      }),
    )
  })
  app.patch('/api/rules/:id', auth.requireAdmin, (req, res) => {
    const s = store.scope(req.user.workspaceId)
    const body = asObject(req.body)
    const rule = s.requireRecord('rule', req.params.id, body.version)
    const patch = Object.hasOwn(body, 'enabled')
      ? { enabled: oneOf(body.enabled, [true, false], 'state') }
      : validate(s, body, auth.listMembers(s.space))
    res.json(
      s.transaction(() => {
        s.log(rule.id, req.user.name, 'Updated rule', rule.name)
        return s.put('rule', { ...rule, ...patch })
      }),
    )
  })
}
