import { mergedHighlights, selectedRange } from '../shared/highlights.js'
import { changeFeed } from './changes.js'
import { repeatRoutes } from './repeats.js'
import { workRoutes, workState, mergeWatches, dueDate } from './work.js'
import { analyze, createMatcher, rankThemes } from './engine.js'
import { taxonomy, rulesFor, ruleRoutes } from './rules.js'
import { vocab, routeItem } from '../shared/routing.js'
import { clean, asObject, fail, uid, now, oneOf, hash } from './store.js'
import { validPeriod } from '../shared/search.js'
import { fields, dayKey, dimensions, linked, keyText, personKey } from '../shared/model.js'
import { seedData } from './seed.js'
import { discoveryExamples } from './samples.js'
import { estimateProblem, rice } from '../shared/planning.js'
import { independent } from './grouping.js'
import { relatedReports } from './related.js'
import { discover } from './discovery.js'
import { validateRating } from './connectors.js'
import { ratingLabel, ratingSentiment } from '../shared/ratings.js'

const bool = (v, k) => oneOf(v, [true, false], k)
function link(v) {
  const url = clean(v, 2048, false, 'Link')
  if (!url) return ''
  let parsed
  try {
    parsed = new URL(url)
  } catch {}
  if (!parsed || !['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password)
    fail('Provide a full http or https link without login details.')
  return parsed.href
}
function tagList(v) {
  if (!Array.isArray(v) || v.length > 20) fail('Use up to 20 tags.')
  return [...new Set(v.map((x) => clean(x, 60, true, 'Tag')))]
}
function checkOwner(id, members) {
  if (!id) return null
  if (!members.some((m) => m.id === id && m.active)) fail('Choose an active teammate.')
  return id
}
function validTheme(s, id) {
  if (!id) return null
  const theme = s.requireRecord('theme', id)
  if (theme.mergedInto) fail('This theme has been merged. Choose the destination theme.', 409)
  return id
}
function changes(s, input, allowed, members, options = vocab(taxonomy(s))) {
  asObject(input)
  const out = {}
  for (const k of allowed) {
    if (!Object.hasOwn(input, k)) continue
    const v = input[k]
    if (Object.hasOwn(dimensions, k)) out[k] = oneOf(v, options[k], k)
    else
      switch (k) {
        case 'tags':
          out.tags = tagList(v)
          break
        case 'title':
          out.title = clean(v, 150, true, 'Title')
          break
        case 'outcomeGoal':
          out.outcomeGoal = clean(v, 1500, false, 'Expected outcome')
          break
        case 'releaseDate': {
          const release = dueDate(v)
          if (
            !release ||
            release > '9999-11-30' ||
            release < '1900-01-01' ||
            release > new Date(Date.now() + 14 * 3600000).toISOString().slice(0, 10)
          )
            fail('Choose a valid release date up to today.')
          out.releaseDate = release
          break
        }
        case 'description':
          out.description = clean(v, 5000, false, 'Description')
          break
        case 'ownerId':
          out.ownerId = checkOwner(v, members)
          break
        case 'themeId':
          out.themeId = validTheme(s, v)
          break
        case 'otherThemes': {
          if (!Array.isArray(v) || v.length > 8) fail('Choose up to 8 additional themes.')
          out.otherThemes = [...new Set(v.map((id) => validTheme(s, id)).filter(Boolean))]
          break
        }
        case 'reviewed':
        case 'archived':
          out[k] = bool(v, k)
          break
        case 'followUpDue':
          out.followUpDue = dueDate(v)
          break
        case 'followUp':
          out.followUp = oneOf(v, ['None', 'Requested', 'Done'], k)
          break
        case 'issueUrl':
        case 'url':
          out[k] = link(v)
          break
        case 'translation':
          out.translation = clean(v, 20000, false, 'Translation')
          break
        case 'segment':
          out.segment = clean(v, 100, false, k)
          break
        case 'email':
        case 'company':
        case 'person':
          out[k] = clean(v, 300, false, k)
          break
      }
  }
  return out
}
const themeFields = [
  'title',
  'description',
  'priority',
  'status',
  'area',
  'ownerId',
  'issueUrl',
  'releaseDate',
  'outcomeGoal',
]
const feedbackFields = [
  'category',
  'area',
  'sentiment',
  'urgency',
  'ownerId',
  'themeId',
  'otherThemes',
  'reviewed',
  'tags',
  'followUp',
  'followUpDue',
  'archived',
  'person',
  'company',
  'email',
  'url',
  'segment',
  'translation',
]

function recordTheme(s, input, actor, members = [], automatic = false) {
  const data = changes(s, input, themeFields, members)
  if (!data.title) fail('Enter a theme title.')
  if (data.status === 'Shipped' && !data.releaseDate) data.releaseDate = dayKey(new Date())
  if (s.list('theme').some((t) => !t.mergedInto && keyText(t.title) === keyText(data.title)))
    fail('A theme with this title already exists. Select it from the list.', 409)
  const theme = s.put('theme', {
    id: uid(),
    area: 'Other',
    status: 'New',
    ownerId: null,
    priority: 'Medium',
    description: '',
    issueUrl: '',
    createdAt: now(),
    updatedAt: now(),
    automatic,
    ...data,
  })
  s.log(theme.id, actor, automatic ? 'Grouped matching feedback' : 'Created theme', theme.title)
  return theme
}

export function seedWorkspace(store, space) {
  const s = store.scope(space)
  if (s.get('meta', 'sampleVersion')) return
  s.transaction(() => {
    if (!s.version()) {
      const data = seedData()
      for (const t of data.themes) s.put('theme', { createdAt: now(), updatedAt: now(), ...t })
      for (const item of data.feedback)
        s.put('feedback', { otherThemes: [], archived: false, followUp: 'None', sample: true, ...item })
    }
    for (const item of discoveryExamples()) {
      if (!s.get('feedback', item.id)) s.put('feedback', item)
    }
    s.put('meta', { id: 'sampleVersion', edition: 1 })
  })
}

function getCatalog(s) {
  const themes = s
    .list('theme')
    .filter((t) => !t.mergedInto)
    .map((t) => ({ ...t, examples: s.examples(t.id) }))
  const lookup = new Map(themes.map((t) => [t.id, t]))
  const unmatched = s.unmatched()
  return { themes, lookup, unmatched, matchTheme: createMatcher() }
}
const topicTitle = (item) => (item.externalId?.startsWith('transcript:v1:') ? '' : item.title)
function identify(s, item, analysis, catalog) {
  const { themes, lookup, unmatched, matchTheme } = catalog
  const input = { text: item.text.slice(0, 4000), title: topicTitle(item) }
  const match = matchTheme(input, themes)
  if (match.themeId && lookup.has(match.themeId)) return match
  // Uncertain cases stay in the review queue. Only start a new group when a second report supports it.
  const who = personKey(item)
  const candidates = unmatched.filter((f) => {
    if (who && who === personKey(f)) return false
    if (!who && !personKey(f) && f.source === item.source) return false
    return (item.category === 'Praise') === (f.category === 'Praise')
  })
  if (!candidates.length) return match
  const similar = matchTheme(
    input,
    candidates.map((f) => ({
      id: f.id,
      title: f.suggestedTitle || f.title || f.text.slice(0, 120),
      description: '',
      area: f.area,
      examples: [f.text.slice(0, 700)],
    })),
  )
  const prior = candidates.find((f) => f.id === similar.themeId)
  if (!prior) return match
  const title = (prior.suggestedTitle || analysis.title || prior.text).slice(0, 150).trim()
  if (!title || themes.some((t) => keyText(t.title) === keyText(title))) return match
  const t = recordTheme(
    s,
    { title, area: item.area, priority: item.urgency, description: '' },
    'Heard Often',
    [],
    true,
  )
  const indexed = { ...t, examples: [prior.text.slice(0, 700)] }
  themes.push(indexed)
  lookup.set(t.id, indexed)
  unmatched.splice(unmatched.indexOf(prior), 1)
  s.put('feedback', { ...prior, themeId: t.id, matchScore: similar.score, matchReasons: similar.reasons })
  s.log(prior.id, 'Heard Often', 'Grouped in ' + title)
  return { ...similar, themeId: t.id }
}

export function ingest(
  store,
  space,
  items,
  { actor = 'Heard Often', source, origin, manual = false, members = [], trusted = false } = {},
) {
  const s = store.scope(space)
  if (!Array.isArray(items) || !items.length || items.length > 500)
    fail('Send between 1 and 500 feedback items.')
  return s.transaction(() => {
    let catalog
    const options = vocab(taxonomy(s))
    const rules = rulesFor(s)
    const activeOwners = new Set(
      rules.length
        ? store.db
            .prepare('SELECT id FROM auth_users WHERE workspace_id=? AND active=1')
            .all(space)
            .map((r) => r.id)
        : [],
    )
    const results = []
    for (const [index, item] of items.entries()) {
      try {
        asObject(item)
        const externalId =
          clean(item.externalId, 300, false, 'External ID') ||
          (manual
            ? uid()
            : origin === 'csv'
              ? hash(
                  JSON.stringify(item, [...new Set([...Object.keys(item), 'max', 'value', 'kind'])].sort()),
                )
              : null)
        if (!externalId) fail('A stable externalId is required.')
        const before = s.duplicate(origin, externalId)
        if (before) {
          results.push({ id: before.id, duplicate: true, themeId: before.themeId })
          continue
        }
        const rating = item.rating == null ? null : validateRating(item.rating)
        const content = clean(item.text, 20000, !rating, 'Feedback')
        const text = content || ratingLabel(rating)
        const scoreOnly =
          !!rating && (!content || text === ratingLabel(rating) || (trusted && item.scoreOnly === true))
        const title = clean(item.title, 300, false, 'Subject')
        const classified = analyze({ text: text.slice(0, 4000), title: topicTitle({ title, externalId }) })
        const date = item.createdAt ? new Date(clean(item.createdAt, 100, true, 'Timestamp')) : new Date()
        if (isNaN(+date) || date.getTime() > Date.now() + 5 * 60 * 1000)
          fail('Choose a valid date up to today.')
        const overrides = changes(
          s,
          item,
          manual
            ? feedbackFields
            : [
                'category',
                'area',
                'urgency',
                'sentiment',
                'tags',
                'person',
                'email',
                'company',
                'url',
                'segment',
              ],
          members,
          options,
        )
        const f = {
          id: uid(),
          text,
          title,
          externalId,
          source: clean(source || item.source || 'Manual', 100, true, 'Source'),
          person: '',
          company: '',
          segment: '',
          email: '',
          url: '',
          tags: classified.tags,
          urgency: classified.urgency,
          category: classified.category,
          sentiment: scoreOnly ? ratingSentiment(rating) : classified.sentiment,
          ...(rating ? { rating, scoreOnly } : {}),
          area: classified.area,
          suggestedTitle: classified.title,
          createdAt: date.toISOString(),
          receivedAt: now(),
          ownerId: null,
          reviewed: false,
          archived: false,
          themeId: null,
          otherThemes: [],
          followUp: trusted && item.followUp === 'Requested' ? 'Requested' : 'None',
          ...overrides,
          supplied: Object.keys(overrides).filter((k) =>
            [
              'ownerId',
              'themeId',
              'area',
              'category',
              'urgency',
              'sentiment',
              'translation',
              'tags',
            ].includes(k),
          ),
        }
        catalog ??= getCatalog(s)
        routeItem(f, overrides, rules, activeOwners, catalog.lookup)
        if (Object.hasOwn(overrides, 'themeId')) f.manualLink = true
        else if (!f.themeId && !scoreOnly) {
          const match = identify(s, f, classified, catalog)
          f.themeId = match.themeId
          if (f.themeId) {
            f.matchScore = match.score
            f.matchReasons = match.reasons
          }
        }
        if (origin === 'portal') f.viaPortal = true
        f.receivedVersion = s.version() + 1
        const stored = s.put('feedback', f, origin, externalId)
        s.log(f.id, actor, 'Added from ' + f.source, f.routedBy ? 'Matched rule · ' + f.routedBy : '')
        if (f.themeId) {
          const t = catalog.lookup.get(f.themeId)
          if (t && !scoreOnly && t.examples.length < 5) t.examples.push(f.text.slice(0, 700))
        } else if (!scoreOnly && !f.reviewed && !f.manualLink) {
          catalog.unmatched.unshift(stored)
          if (catalog.unmatched.length > 180) catalog.unmatched.pop()
        }
        results.push({ id: f.id, duplicate: false, themeId: f.themeId })
      } catch (e) {
        if (e.publicMessage && items.length > 1)
          fail('Row ' + (index + 1) + ' · ' + e.publicMessage, e.status)
        throw e
      }
    }
    const created = results.filter((r) => !r.duplicate).length
    const added = []
    for (const r of results) {
      const current = s.get('feedback', r.id)
      r.themeId = current.themeId
      if (!r.duplicate) added.push(current)
    }
    if (added.length) store.queueFeedback?.(space, added)
    return { created, duplicates: results.length - created, results }
  })
}

function patchItem(s, before, patch, actor) {
  const item = { ...before, ...patch }
  if (!item.archived && item.duplicateOf) delete item.duplicateOf
  if (item.followUp !== 'Requested') item.followUpDue = ''
  if (before.supplied)
    item.supplied = [
      ...new Set([
        ...before.supplied,
        ...Object.keys(patch).filter((k) =>
          ['ownerId', 'themeId', 'area', 'category', 'urgency', 'sentiment', 'translation', 'tags'].includes(
            k,
          ),
        ),
      ]),
    ]
  if (Object.hasOwn(patch, 'themeId')) {
    item.manualLink = true
    item.matchScore = null
    item.matchReasons = []
  }
  item.otherThemes = (item.otherThemes || []).filter((id) => id !== item.themeId)
  if (!item.themeId && item.otherThemes.length) item.themeId = item.otherThemes.shift()
  const saved = s.put('feedback', item)
  const labels = Object.keys(patch).map((k) => {
    if (k === 'themeId')
      return item.themeId ? 'theme → ' + s.get('theme', item.themeId)?.title : 'removed theme'
    if (k === 'reviewed') return item.reviewed ? 'marked reviewed' : 'needs review'
    if (k === 'archived') return item.archived ? 'archived' : 'restored'
    if (Object.hasOwn(dimensions, k) || k === 'followUp') return k + ' → ' + patch[k]
    return k === 'ownerId' ? 'owner' : k
  })
  s.log(before.id, actor, 'Updated feedback', labels.join(', '))
  return saved
}
function validateRefs(s, refs) {
  if (!Array.isArray(refs) || !refs.length || refs.length > 500) fail('Select between 1 and 500 items.')
  return refs.map((ref) => {
    const { id, version } = asObject(ref)
    if (!Number.isSafeInteger(version)) fail('Refresh the report before updating it.', 409)
    return s.requireRecord('feedback', id, version)
  })
}

export function routes(app, store, auth, semantic = null, analyst = false) {
  ruleRoutes(app, store, auth)
  repeatRoutes(app, store, auth)
  workRoutes(app, store, auth)
  const { db } = store
  const changesSince = changeFeed(db)
  const { requireUser: read, requireEditor: write } = auth
  const context = (req) => [
    store.scope(req.user.workspaceId),
    req.user.name,
    auth.listMembers(req.user.workspaceId),
  ]
  app.get('/api/workspace', read, (req, res) => {
    const [s, , members] = context(req)
    const version = s.version()
    let since = Number(req.query.since)
    if (!Number.isSafeInteger(since) || since < 0 || since > version) since = 0
    const views = db
      .prepare('SELECT data FROM views WHERE space=? AND userId=? ORDER BY rowid')
      .all(s.space, req.user.id)
      .map((r) => JSON.parse(r.data))
    const take = Number(req.query.take)
    if (req.query.take != null && (!Number.isInteger(take) || take < 1 || take > 1000))
      fail('Use a page size from 1 to 1000.')
    const data = take
      ? changesSince(s.space, since, version, take)
      : {
          version,
          since,
          feedback: s.list('feedback', since),
          themes: s.list('theme', since),
          accounts: s.list('account'),
        }
    res.json({
      ...data,
      members,
      views,
      user: req.user,
      taxonomy: taxonomy(s),
      work: workState(db, req.user),
      rules: rulesFor(s),
      semantic: !!semantic,
      ...(typeof analyst === 'function'
        ? analyst(req.user)
        : { analyst: !!analyst && req.user.role === 'admin' }),
    })
  })
  app.post('/api/discovery/selection', write, async (req, res) => {
    const s = store.scope(req.user.workspaceId)
    const items = validateRefs(s, asObject(req.body).items)
    if (
      items.length < 2 ||
      items.length > 30 ||
      items.some((f) => f.scoreOnly || f.archived) ||
      new Set(items.map((f) => f.id)).size !== items.length
    )
      fail('Choose two to thirty different active reports with written feedback.')
    const result = await discover(
      items.map((f) => ({ ...f, themeId: null, manualLink: false })),
      semantic,
    )
    res.json(result)
  })
  app.get('/api/discovery', write, async (req, res) => {
    const s = store.scope(req.user.workspaceId)
    const { area, source, q } = req.query
    const offset = Number(req.query.offset || 0)
    if (!Number.isSafeInteger(offset) || offset < 0) fail('Invalid page.')
    const text = keyText(clean(q, 150))
    const rows = s
      .list('feedback')
      .filter(
        (f) =>
          (!area || f.area === area) &&
          (!source || f.source === source) &&
          (!text || keyText([f.text, f.translation, f.title, f.company].join(' ')).includes(text)),
      )
    res.json(await discover(rows, semantic, offset))
  })
  app.get('/api/feedback/:id/related', read, async (req, res) => {
    const s = store.scope(req.user.workspaceId)
    const item = s.requireRecord('feedback', req.params.id)
    if (item.archived || item.scoreOnly) fail('Choose an active report with written feedback.')
    res.json(
      await relatedReports(item, s.list('feedback'), semantic, {
        cross: req.query.cross === '1',
        unlinked: req.query.unlinked === '1',
      }),
    )
  })
  app.get('/api/feedback/:id/suggestions', read, async (req, res) => {
    const s = store.scope(req.user.workspaceId)
    const item = s.requireRecord('feedback', req.params.id)
    if (item.scoreOnly) return res.json({ suggested: [], limited: false })
    const { themes } = getCatalog(s)
    const remaining = themes.filter((t) => !linked(item, t.id))
    const input = { title: topicTitle(item), text: (item.translation || item.text).slice(0, 4000) }
    const suggested = rankThemes(input, remaining, 3).filter((hit) => hit.score >= 0.29)
    let limited = false
    if (semantic && remaining.length) {
      try {
        const rank = new Map(suggested.map((hit, i) => [hit.themeId, 10 - i]))
        const relevance = (t) => (rank.get(t.id) || 0) + (t.area === item.area && t.area !== 'Other' ? 1 : 0)
        const shortlist = remaining.sort((a, b) => relevance(b) - relevance(a) || b.version - a.version)
        const ranked = await semantic.rank(input, shortlist, 3)
        for (const hit of ranked) {
          const existing = suggested.find((s) => s.themeId === hit.themeId)
          if (existing) existing.reasons.push(...hit.reasons)
          else suggested.push({ ...hit, semantic: true })
        }
      } catch {
        limited = true
      }
    }
    res.json({ suggested: suggested.slice(0, 4), limited })
  })
  app.post('/api/views', read, (req, res) => {
    const { name, filters, color, alerts = false } = asObject(req.body)
    const data = {
      id: uid(),
      name: clean(name, 48, true, 'Name'),
      filters: asObject(filters),
      alerts: bool(alerts, 'alerts'),
      seenThrough: store.scope(req.user.workspaceId).version(),
      color: typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color : '#7360db',
    }
    if (JSON.stringify(filters).length > 6000) fail('Use fewer filters.')
    for (const [key, v] of Object.entries(filters)) {
      if (key === 'period' && !validPeriod(v)) fail('Check the start and end dates.')
      if (key === 'days') {
        oneOf(v, [0, 7, 14, 30, 60, 90, 180, 365], key)
        continue
      }
      if (key === 'sort') {
        oneOf(v, ['Newest', 'Oldest', 'Urgency'], 'sort order')
        continue
      }
      if (!Object.hasOwn(fields, key)) fail('Unsupported filter.')
      if (key === 'q') {
        clean(v, 500, false, key)
        continue
      }
      if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) fail('Invalid filter.')
    }
    db.prepare('INSERT INTO views VALUES(?,?,?,?)').run(
      req.user.workspaceId,
      req.user.id,
      data.id,
      JSON.stringify(data),
    )
    res.json(data)
  })
  app.post('/api/views/:id/alerts', read, (req, res) => {
    const { workspaceId: space, id: user } = req.user
    const { active, through } = asObject(req.body)
    const row = db
      .prepare('SELECT data FROM views WHERE space=? AND userId=? AND id=?')
      .get(space, user, req.params.id)
    if (!row) fail('Personal view not found.', 404)
    const current = JSON.parse(row.data)
    const version = store.scope(space).version()
    if (through != null && (!Number.isSafeInteger(through) || through < 0 || through > version))
      fail('Refresh before marking updates seen.')
    const next = {
      ...current,
      alerts: bool(active, 'alert state'),
      seenThrough: through == null ? version : Math.max(through, current.seenThrough || 0),
    }
    db.prepare('UPDATE views SET data=? WHERE space=? AND userId=? AND id=?').run(
      JSON.stringify(next),
      space,
      user,
      req.params.id,
    )
    res.json(next)
  })
  app.post('/api/views/:id/hide', read, (req, res) => {
    db.prepare("UPDATE views SET data=json_set(data,'$.hidden',1) WHERE space=? AND userId=? AND id=?").run(
      req.user.workspaceId,
      req.user.id,
      req.params.id,
    )
    res.json({ ok: true })
  })
  app.post('/api/feedback', write, (req, res) => {
    const [s, actor, members] = context(req)
    const item = asObject(req.body)
    const result = ingest(store, s.space, [item], {
      actor,
      origin: 'manual:' + req.user.id,
      manual: true,
      members,
    })
    res.json(s.get('feedback', result.results[0].id))
  })
  app.post('/api/import', write, (req, res) => {
    const [s, actor] = context(req)
    res.json(ingest(store, s.space, req.body?.items, { actor, origin: 'csv' }))
  })
  // Resolve ownership as part of the write. Two reviewers may have opened the
  // same queue. Skip stale rows and assignments inherited from primary themes.
  app.post('/api/feedback/claim', write, (req, res) => {
    const [s, actor] = context(req)
    const { items, limit } = asObject(req.body)
    if (![1, 5, 10].includes(limit) || !Array.isArray(items) || !items.length || items.length > 100)
      fail('Choose a valid batch of unassigned reports.')
    const ids = s.transaction(() => {
      const result = []
      for (const ref of items) {
        const { id, version } = asObject(ref)
        if (typeof id !== 'string' || !Number.isInteger(version)) fail('Refresh the review queue.')
        const f = s.get('feedback', id)
        if (
          !f ||
          f.version !== version ||
          f.archived ||
          f.reviewed ||
          f.ownerId ||
          (f.themeId && s.get('theme', f.themeId)?.ownerId)
        )
          continue
        patchItem(s, f, { ownerId: req.user.id }, actor)
        result.push(f.id)
        if (result.length === limit) break
      }
      if (!result.length)
        fail('These reports have already changed or been assigned. Check the refreshed queue.', 409)
      return result
    })
    res.json({ ids })
  })
  app.post('/api/feedback/bulk', write, (req, res) => {
    const [s, actor, members] = context(req)
    const { items, patch } = asObject(req.body)
    const edits = changes(s, patch, feedbackFields, members)
    if (!Object.keys(edits).length) fail('Choose a field to update.')
    const selected = validateRefs(s, items)
    s.transaction(() => selected.forEach((item) => patchItem(s, item, edits, actor)))
    res.json({ updated: selected.length })
  })
  app.post('/api/feedback/:id/highlights', write, (req, res) => {
    const [s, actor, members] = context(req)
    const { version, themeId, newTheme, start, end, full } = asObject(req.body)
    if (!Number.isInteger(version)) fail('Reload the report before highlighting.')
    res.json(
      s.transaction(() => {
        const item = s.requireRecord('feedback', req.params.id, version)
        if (item.archived || item.scoreOnly) fail('Choose an active written report.')
        let id = validTheme(s, themeId)
        if (!id && newTheme) {
          id = recordTheme(s, { title: newTheme, area: item.area, priority: item.urgency }, actor, members).id
        }
        if (!id) fail('Choose a theme for this quote.')
        const already = linked(item, id)
        const links = [...(item.otherThemes || [])]
        if (!already && item.themeId && links.length >= 8)
          fail('This report already has eight additional themes.')
        const existing = item.highlights || []
        const prev = existing.find((h) => h.themeId === id)
        let next
        if (full !== undefined) {
          if (!prev || !already) fail('Choose a linked quote first.')
          next = { ...prev, inactive: bool(full, 'full report') }
        } else {
          const range = selectedRange(item.text, start, end)
          if (!range) fail('Choose 3 to 2,000 characters in the original feedback.')
          next = { themeId: id, ...range, actor, at: now() }
        }
        const highlights = [...existing.filter((h) => h.themeId !== id), next]
        const patch = { highlights }
        if (!already) {
          if (item.themeId) patch.otherThemes = [...links, id]
          else patch.themeId = id
        }
        const updated = patchItem(s, item, patch, actor)
        s.log(
          id,
          actor,
          full ? 'Using full customer report' : 'Highlighted customer quote',
          item.source + ' · ' + item.id,
        )
        return { themeId: id, version: updated.version }
      }),
    )
  })
  function attach(s, theme, items, actor) {
    let added = 0
    const seen = new Set()
    for (const f of validateRefs(s, items)) {
      if (f.archived || f.scoreOnly) fail('Choose active written reports only.')
      if (linked(f, theme.id) || seen.has(f.id)) continue
      seen.add(f.id)
      if ((f.otherThemes || []).length >= 8) fail('A selected report already has eight additional themes.')
      patchItem(
        s,
        f,
        f.themeId ? { otherThemes: [...(f.otherThemes || []), theme.id] } : { themeId: theme.id },
        actor,
      )
      added++
    }
    return added
  }
  app.post('/api/themes/groups', write, (req, res) => {
    const [s, actor, members] = context(req)
    const { groups } = asObject(req.body)
    if (!Array.isArray(groups) || !groups.length || groups.length > 15) fail('Choose up to fifteen groups.')
    const used = new Set()
    const ids = s.transaction(() =>
      groups.map((g) => {
        const { title, description, items } = asObject(g)
        const reports = validateRefs(s, items)
        for (const r of reports) {
          if (used.has(r.id) || used.size >= 30) fail('Use up to thirty reports, each in one group.')
          used.add(r.id)
        }
        if (!independent(reports))
          fail('Choose reports from different customers or independent anonymous sources.')
        const t = recordTheme(s, { title, description, area: reports[0].area || 'Other' }, actor, members)
        attach(s, t, items, actor)
        s.log(t.id, actor, 'Approved a suggested group', reports.length + ' reports')
        return t.id
      }),
    )
    res.json({ ids })
  })
  app.post('/api/themes/:id/attach', write, (req, res) => {
    const [s, actor] = context(req)
    const { version, items } = asObject(req.body)
    const theme = s.requireRecord('theme', req.params.id, version)
    if (theme.mergedInto || theme.version !== version) fail('Refresh the destination theme.', 409)
    res.json({ added: s.transaction(() => attach(s, theme, items, actor)) })
  })
  app.post('/api/themes', write, (req, res) => {
    const [s, actor, members] = context(req)
    const { items } = asObject(req.body)
    res.json(
      s.transaction(() => {
        const theme = recordTheme(s, req.body, actor, members)
        if (items?.length && req.body.keepLinks === true) attach(s, theme, items, actor)
        else if (items?.length)
          for (const item of validateRefs(s, items)) patchItem(s, item, { themeId: theme.id }, actor)
        return theme
      }),
    )
  })
  app.post('/api/themes/:id/estimate', write, (req, res) => {
    const [s, actor] = context(req)
    const { version, estimate } = asObject(req.body)
    const t = s.requireRecord('theme', req.params.id, version)
    if (t.mergedInto || t.version !== version) fail('Reopen this theme before estimating.', 409)
    const problem = estimateProblem(estimate)
    if (problem) fail(problem)
    const { reach, impact, confidence, effort } = estimate
    const saved = {
      reach,
      impact,
      confidence,
      effort,
      assumptions: clean(estimate.assumptions, 1200, false, 'Assumptions'),
      by: actor,
      at: now(),
    }
    res.json(
      s.transaction(() => {
        const result = s.put('theme', { ...t, estimate: saved, updatedAt: saved.at })
        s.log(
          t.id,
          actor,
          'Estimated quarterly impact',
          'Reach ' +
            reach +
            ' · Impact ' +
            impact +
            ' · Confidence ' +
            confidence +
            '% · ' +
            effort +
            ' person-months · RICE ' +
            rice(saved).toFixed(1),
        )
        return result
      }),
    )
  })
  app.patch('/api/themes/:id', write, (req, res) => {
    const [s, actor, members] = context(req)
    const body = asObject(req.body)
    const t = s.requireRecord('theme', req.params.id, body.version)
    if (t.mergedInto) fail('This theme has been merged.', 409)
    if (body.version !== t.version) fail('Reopen the theme to see the current version.', 409)
    const patch = changes(s, body, themeFields, members)
    if (patch.status === 'Shipped' && t.status !== 'Shipped' && !patch.releaseDate)
      patch.releaseDate = dayKey(new Date())
    if (
      patch.title &&
      s
        .list('theme')
        .some(
          (other) => other.id !== t.id && !other.mergedInto && keyText(other.title) === keyText(patch.title),
        )
    )
      fail('Use a distinct title or merge with the other theme.', 409)
    res.json(
      s.transaction(() => {
        const updated = s.put('theme', { ...t, ...patch, updatedAt: now() })
        const diff = Object.entries(patch).filter(([k, v]) => v !== t[k])
        if (diff.length)
          s.log(
            t.id,
            actor,
            'Updated theme',
            diff
              .map(([k, v]) =>
                k === 'ownerId'
                  ? 'owner → ' + (members.find((m) => m.id === v)?.name || 'Unassigned')
                  : k === 'description' || k === 'issueUrl' || k === 'outcomeGoal'
                    ? k
                    : k + ' → ' + v,
              )
              .join(', '),
          )
        return updated
      }),
    )
  })
  app.post('/api/themes/:id/merge', write, (req, res) => {
    const [s, actor] = context(req)
    const { to, version } = asObject(req.body)
    const from = s.requireRecord('theme', req.params.id, version)
    const target = s.requireRecord('theme', to)
    if (from.mergedInto || target.mergedInto || to === from.id) fail('Select a different active theme.')
    if (version !== from.version) fail('Reopen the theme before merging.', 409)
    res.json(
      s.transaction(() => {
        const rows = s.list('feedback').filter((f) => linked(f, from.id))
        for (const f of rows)
          patchItem(
            s,
            f,
            {
              themeId: f.themeId === from.id ? to : f.themeId,
              ...(f.highlights?.length ? { highlights: mergedHighlights(f.highlights, from.id, to) } : {}),
              otherThemes: [...new Set((f.otherThemes || []).map((id) => (id === from.id ? to : id)))],
            },
            actor,
          )
        for (const rule of rulesFor(s)) {
          if (rule.then.themeId === from.id) s.put('rule', { ...rule, then: { ...rule.then, themeId: to } })
        }
        mergeWatches(db, s.space, from.id, to)
        s.put('theme', { ...from, mergedInto: to })
        s.put('theme', { ...target, updatedAt: now() })
        s.log(from.id, actor, 'Merged into ' + target.title)
        s.log(target.id, actor, 'Merged ' + from.title, rows.length + ' linked reports')
        return { moved: rows.length }
      }),
    )
  })
  app.get('/api/activity/:id', read, (req, res) => {
    const results = db
      .prepare('SELECT * FROM history WHERE space=? AND subject=? ORDER BY n DESC LIMIT 200')
      .all(req.user.workspaceId, req.params.id)
    res.json(results)
  })
}
