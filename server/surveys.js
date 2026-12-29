import { randomBytes } from 'node:crypto'
import { asObject, clean, fail, hash, now, oneOf, uid } from './store.js'
import { ingest } from './workflow.js'
import { scales, ratingLabel } from '../shared/ratings.js'

const token = () => randomBytes(32).toString('base64url')
const origin = (id) => 'survey:' + id

// Only these editor-authored fields ever cross the public boundary.
function questionnaire(input) {
  return {
    kind: oneOf(input.kind, ['NPS', 'CSAT', 'CES', 'Stars'], 'survey type'),
    displayName: clean(input.displayName, 60, false, 'Public name'),
    question: clean(input.question, 240, true, 'Question'),
    negativeQuestion:
      clean(input.negativeQuestion, 180, false, 'Low score question') || 'What could we do better?',
    neutralQuestion:
      clean(input.neutralQuestion, 180, false, 'Middle score question') ||
      'What would make this experience better?',
    positiveQuestion:
      clean(input.positiveQuestion, 180, false, 'High score question') || 'What worked well for you?',
    thanks:
      clean(input.thanks, 200, false, 'Thank-you message') ||
      'Your feedback helps us decide what to improve next.',
  }
}

function create(s, input, actor, samples) {
  const name = clean(input.name, 80, true, 'Internal name')
  if (s.list('survey').some((c) => c.name.toLowerCase() === name.toLowerCase()))
    fail('A survey already has that name. Choose a different name.', 409)
  const campaign = s.put('survey', {
    ...questionnaire(input),
    name,
    active: true,
    id: uid(),
    token: token(),
    createdAt: samples?.map((f) => f.createdAt).sort()[0] || now(),
    sampleIds: samples?.map((f) => f.id),
  })
  s.log(campaign.id, actor, 'Created survey', name)
  return campaign
}

// Fixed windows cap repeated reads and writes without storing IP addresses on feedback.
function limiter() {
  const counters = new Map()
  return (req, res, write) => {
    const key = (write ? 'write:' : 'read:') + req.ip
    const time = Date.now()
    let entry = counters.get(key)
    if (!entry || entry.end <= time) {
      if (counters.size >= 5000) counters.delete(counters.keys().next().value)
      entry = { end: time + 60000, count: 0 }
      counters.set(key, entry)
    }
    if (++entry.count > (write ? 30 : 120)) {
      res.set('Retry-After', String(Math.ceil((entry.end - time) / 1000)))
      fail('Too many requests. Please try again in a minute.', 429)
    }
  }
}

function response(body, campaign) {
  const { kind } = campaign
  const max = scales[kind]
  const value = body.value
  if (!Number.isInteger(value) || value < (kind === 'NPS' ? 0 : 1) || value > max)
    fail('Choose a score on this survey’s scale.')
  if (typeof body.nonce !== 'string' || !/^[a-f0-9]{32}$/.test(body.nonce))
    fail('Reload this survey and try again.')
  const text = clean(body.text, 4000, false, 'Comment')
  const contact = oneOf(
    body.followUp === undefined ? false : body.followUp,
    [true, false],
    'contact preference',
  )
  const email = clean(body.email, 254, contact, 'Email')
  if (!contact && email) fail('Please opt in to a reply before providing your email.')
  if (contact && !/^[^\s@<>]+@[^\s@<>.]+(?:\.[^\s@<>.]+)+$/u.test(email)) fail('Enter a valid email address.')
  const rating = { kind, value, max }
  return {
    externalId: hash(campaign.id + ':' + body.nonce),
    rating,
    text: text || ratingLabel(rating),
    scoreOnly: !text,
    ...(contact && { email, followUp: 'Requested' }),
  }
}

function seedDemo(store, space) {
  if (!space) return
  const s = store.scope(space)
  s.transaction(() => {
    if (s.get('meta', 'surveySample') || s.list('survey').length) return
    const seeded = s.get('meta', 'sampleVersion')
    if (!seeded) return
    const changed = store.db.prepare('SELECT 1 FROM history WHERE space=? AND subject=? LIMIT 1')
    const samples = s
      .list('feedback')
      .filter(
        (f) =>
          f.sample &&
          f.source === 'Survey' &&
          f.version < seeded.version &&
          !f.rating &&
          !f.archived &&
          !changed.get(space, f.id),
      )
    if (!samples.length) return
    const campaign = create(
      s,
      {
        name: 'Product experience',
        kind: 'NPS',
        question: 'How likely are you to recommend our product to a colleague?',
        negativeQuestion: 'What got in the way of a better experience?',
        neutralQuestion: 'What would make you more likely to recommend us?',
        positiveQuestion: 'What would you tell a colleague about our product?',
      },
      'Heard Often',
      samples,
    )
    for (const f of samples) {
      const choices = {
        Positive: [9, 10],
        Mixed: [4, 5, 6, 7, 8],
        Negative: [0, 1, 2, 3, 4, 5, 6],
        Neutral: [6, 7, 8, 9],
      }[f.sentiment] || [7, 8]
      const value = choices[parseInt(hash(f.id).slice(0, 6), 16) % choices.length]
      s.put('feedback', { ...f, rating: { kind: campaign.kind, value, max: 10 } })
    }
    s.put('meta', { id: 'surveySample', edition: 1 })
  })
}

export function surveyRoutes(app, store, auth, { demo = false } = {}) {
  store.db.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS survey_token ON records(json_extract(data,'$.token')) WHERE kind='survey'",
  )
  const lookup = store.db.prepare(
    "SELECT space,data FROM records WHERE kind='survey' AND json_extract(data,'$.token')=?",
  )
  const submissions = store.db.prepare(
    "SELECT id FROM records WHERE space=? AND kind='feedback' AND origin=?",
  )
  const limit = limiter()
  if (demo) seedDemo(store, auth.demoWorkspaceId)

  function find(token) {
    const row = typeof token === 'string' && /^[a-zA-Z0-9_-]{43}$/.test(token) && lookup.get(token)
    const campaign = row && JSON.parse(row.data)
    if (!campaign?.active) fail('This survey is unavailable. Ask the sender for a current link.', 404)
    return { space: row.space, campaign }
  }

  app.get('/api/surveys', auth.requireUser, (req, res) => {
    const { workspaceId, role } = req.user
    const campaigns = store
      .scope(workspaceId)
      .list('survey')
      .map((c) => ({
        ...questionnaire(c),
        id: c.id,
        name: c.name,
        version: c.version,
        active: c.active,
        createdAt: c.createdAt,
        ...(['admin', 'editor'].includes(role) && { token: c.token }),
        responses: [
          ...(c.sampleIds || []),
          ...submissions.all(workspaceId, origin(c.id)).map((row) => row.id),
        ],
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    res.json({ campaigns })
  })

  app.post('/api/surveys', auth.requireEditor, (req, res) => {
    const s = store.scope(req.user.workspaceId)
    const campaign = s.transaction(() => create(s, asObject(req.body), req.user.name))
    res.status(201).json({ id: campaign.id })
  })

  app.patch('/api/surveys/:id', auth.requireEditor, (req, res) => {
    const s = store.scope(req.user.workspaceId)
    const body = asObject(req.body)
    const campaign = s.transaction(() => {
      if (!Number.isInteger(body.version)) fail('Reopen this survey to see the latest version.', 409)
      const before = s.requireRecord('survey', req.params.id, body.version)
      if (body.rotate === true) {
        if (body.active !== undefined) fail('Change the link and survey status separately.')
        s.log(before.id, req.user.name, 'Replaced survey link')
        return s.put('survey', { ...before, token: token() })
      }
      const active = oneOf(body.active, [true, false], 'survey status')
      s.log(before.id, req.user.name, active ? 'Resumed survey' : 'Paused survey')
      return s.put('survey', { ...before, active })
    })
    res.json({ id: campaign.id })
  })

  // Keep bearer tokens in request bodies, out of server paths, query strings and referrers.
  app.post('/api/survey/read', (req, res) => {
    limit(req, res, false)
    const { campaign } = find(asObject(req.body).token)
    res.json({ ...questionnaire(campaign), receiptKey: hash('receipt:' + campaign.id).slice(0, 24) })
  })

  app.post('/api/survey/respond', (req, res) => {
    limit(req, res, true)
    const body = asObject(req.body)
    store.transaction(() => {
      const { campaign, space } = find(body.token)
      if (body.website) return // A hidden field catches simple autofill bots.
      const item = response(body, campaign)
      try {
        ingest(store, space, [item], {
          actor: 'Survey',
          origin: origin(campaign.id),
          source: 'Survey · ' + campaign.name,
          trusted: true,
        })
      } catch (error) {
        // An internal workflow validation error may mention a team rule or theme.
        if (error.publicMessage) fail('Could not save your feedback. Please try again.', 503)
        throw error
      }
    })
    // Never disclose row IDs, classification, duplicates or the existence of a prior response.
    res.json({ accepted: true })
  })
}
