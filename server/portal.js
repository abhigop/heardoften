import { randomBytes } from 'node:crypto'
import { asObject, clean, fail, hash, now, oneOf, uid } from './store.js'
import { ingest } from './workflow.js'
import { scales } from '../shared/ratings.js'

const stages = ['Gathering feedback', 'Planned', 'In progress', 'Released', 'Not planned']
const receiptStates = ['Received', 'Under review', 'More detail needed', 'Planned', 'Resolved', 'Closed']
const colors = ['Iris', 'Lagoon', 'Berry']
const surveys = ['Off', 'CSAT', 'NPS', 'CES']
const newSecret = () => randomBytes(32).toString('base64url')
const validSecret = (value) => typeof value === 'string' && /^[a-zA-Z0-9_-]{43}$/.test(value)
const bool = (value, label) => oneOf(value, [true, false], label)
function reviewed(input) {
  if (input.reviewed !== true) fail('Review the customer-facing text before sharing it.')
}
function sameVersion(input, row) {
  if (input.version !== row.version) fail('This changed while you were editing. Refresh and try again.', 409)
}
function init(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS voice_portals (
      space TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, enabled INTEGER NOT NULL,
      brand TEXT NOT NULL, title TEXT NOT NULL, welcome TEXT NOT NULL, accent TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1, survey TEXT NOT NULL DEFAULT 'Off'
    );
    CREATE TABLE IF NOT EXISTS voice_ideas (
      id TEXT PRIMARY KEY, space TEXT NOT NULL REFERENCES voice_portals(space),
      themeId TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL, stage TEXT NOT NULL,
      visible INTEGER NOT NULL, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1, sampleVotes INTEGER NOT NULL DEFAULT 0, UNIQUE(space,themeId)
    );
    CREATE TABLE IF NOT EXISTS voice_updates (
      n INTEGER PRIMARY KEY, ideaId TEXT NOT NULL REFERENCES voice_ideas(id),
      stage TEXT NOT NULL, body TEXT NOT NULL, at TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS voice_updates_by_idea ON voice_updates(ideaId,n);
    CREATE TABLE IF NOT EXISTS voice_votes (
      ideaId TEXT NOT NULL REFERENCES voice_ideas(id), visitor TEXT NOT NULL,
      voted INTEGER NOT NULL, PRIMARY KEY(ideaId,visitor)
    );
    CREATE TABLE IF NOT EXISTS voice_receipts (
      space TEXT NOT NULL REFERENCES voice_portals(space), keyHash TEXT NOT NULL,
      feedbackId TEXT NOT NULL UNIQUE, ideaId TEXT REFERENCES voice_ideas(id),
      fingerprint TEXT NOT NULL, status TEXT NOT NULL, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1, awaiting INTEGER NOT NULL DEFAULT 1,
      PRIMARY KEY(space,keyHash)
    );
    CREATE INDEX IF NOT EXISTS voice_receipts_by_date ON voice_receipts(space,updatedAt);
    CREATE TABLE IF NOT EXISTS voice_messages (
      n INTEGER PRIMARY KEY, feedbackId TEXT NOT NULL REFERENCES voice_receipts(feedbackId),
      side TEXT NOT NULL, status TEXT NOT NULL, body TEXT NOT NULL, at TEXT NOT NULL, nonce TEXT,
      UNIQUE(feedbackId,nonce)
    );
  `)
  if (
    !db
      .prepare('PRAGMA table_info(voice_receipts)')
      .all()
      .some((c) => c.name === 'outcome')
  )
    db.exec('ALTER TABLE voice_receipts ADD COLUMN outcome TEXT')
  if (
    !db
      .prepare('PRAGMA table_info(voice_updates)')
      .all()
      .some((c) => c.name === 'hidden')
  ) {
    db.exec('ALTER TABLE voice_updates ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0')
  }
}

// Written separately from the internal examples. Never use a workspace record to build public copy.
const examples = [
  [
    't6',
    'Repeat tasks on a schedule',
    'Repeat a checklist every week or month, from a set date or whenever you finish it.',
    'Planned',
    84,
    3,
    'Weekly and monthly schedules come first. How should we handle weekends?',
  ],
  [
    't2',
    'Export a filtered report to Excel',
    'Take a spreadsheet to your next client review with all the filters, columns and sorting you picked in Orbit.',
    'Gathering feedback',
    63,
    1,
    'We’re collecting examples of reports that need a little more work after export. What would you change first?',
  ],
  [
    't3',
    'Quiet hours for Slack',
    'Mute Slack notifications on a schedule and keep direct mentions on.',
    'In progress',
    52,
    7,
    'Quiet hours are in testing. You can set a different schedule for each workspace.',
  ],
  [
    't5',
    'Custom roles for contractors',
    'Choose exactly which projects and actions are available to a guest or contractor.',
    'Gathering feedback',
    39,
    12,
    '',
  ],
  [
    't7',
    'Keep calendar events in sync',
    'When a task moves, its calendar event updates in place. No more duplicates.',
    'Released',
    31,
    5,
    'Calendar sync is live. If sync was paused, reconnect your calendar in Settings.',
  ],
]
function configure(db, space, demo) {
  const find = db.prepare('SELECT * FROM voice_portals WHERE space=?')
  const found = find.get(space)
  if (found) return found
  db.prepare(
    `INSERT INTO voice_portals(space,token,enabled,brand,title,welcome,accent,survey) VALUES(?,?,?,?,?,?,?,?)`,
  ).run(
    space,
    newSecret(),
    Number(demo),
    demo ? 'Orbit' : 'Product team',
    'What should we build next?',
    'Vote for an idea, see what’s changing or tell us privately about something you need.',
    'Iris',
    demo ? 'CSAT' : 'Off',
  )
  if (demo) {
    for (const [themeId, title, description, stage, votes, days, update] of examples) {
      const id = uid()
      const at = new Date(Date.now() - days * 86400000).toISOString()
      db.prepare(
        `INSERT INTO voice_ideas(id,space,themeId,title,description,stage,visible,createdAt,updatedAt,sampleVotes) VALUES(?,?,?,?,?,?,1,?,?,?)`,
      ).run(
        id,
        space,
        themeId,
        title,
        description,
        stage,
        new Date(Date.now() - (days + 10) * 86400000).toISOString(),
        at,
        votes,
      )
      if (update) addUpdate(db, id, stage, update, at)
    }
  }
  return find.get(space)
}
function addUpdate(db, id, stage, body, at) {
  db.prepare('INSERT INTO voice_updates(ideaId,stage,body,at) VALUES(?,?,?,?)').run(id, stage, body, at)
}
function reviewHistory(db, id, selection) {
  if (selection === undefined) return
  const updates = db.prepare('SELECT n,hidden FROM voice_updates WHERE ideaId=?').all(id)
  const ids = new Set(updates.map((u) => u.n))
  if (!Array.isArray(selection) || selection.length > ids.size || selection.some((n) => !ids.has(n))) {
    fail('Choose updates belonging to this idea.')
  }
  const hidden = new Set(selection)
  const change = db.prepare('UPDATE voice_updates SET hidden=? WHERE n=? AND ideaId=?')
  for (const u of updates)
    if (Boolean(u.hidden) !== hidden.has(u.n)) change.run(Number(hidden.has(u.n)), u.n, id)
}
// A merge redirects new submissions without republishing the destination's name, text or status.
function target(s, id) {
  const seen = new Set()
  while (id && !seen.has(id)) {
    seen.add(id)
    const item = s.get('theme', id)
    if (!item) break
    if (!item.mergedInto) return item.id
    id = item.mergedInto
  }
  return null
}
function ideaList(db, s, visitor = null) {
  const internal = visitor === null
  const rows = db
    .prepare(
      `
    SELECT i.*, i.sampleVotes + COALESCE((SELECT SUM(voted) FROM voice_votes WHERE ideaId=i.id),0) AS votes,
      (SELECT voted FROM voice_votes WHERE ideaId=i.id AND visitor=?) AS voted
    FROM voice_ideas i WHERE space=? AND (visible=1 OR ?=1) ORDER BY updatedAt DESC
  `,
    )
    .all(visitor, s.space, Number(internal))
  const updates = db.prepare(
    internal
      ? 'SELECT n AS id,stage,body,at,hidden FROM voice_updates WHERE ideaId=? ORDER BY n DESC'
      : 'SELECT stage,body,at FROM voice_updates WHERE ideaId=? AND hidden=0 ORDER BY n DESC',
  )
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    description: row.description,
    stage: row.stage,
    votes: row.votes,
    updatedAt: row.updatedAt,
    createdAt: row.createdAt,
    updates: updates.all(row.id),
    ...(internal
      ? { themeId: target(s, row.themeId), visible: Boolean(row.visible), version: row.version }
      : { voted: Boolean(row.voted) }),
  }))
}
function receiptView(db, row) {
  if (!row) fail('We couldn’t find this receipt. Check the private link you saved.', 404)
  // Only show an idea that this visitor intentionally linked. Never reverse-map a
  // private theme assignment, even if it happens to have a public counterpart.
  const idea =
    row.ideaId &&
    db
      .prepare(
        `SELECT id,title,stage,updatedAt,
      (SELECT body FROM voice_updates WHERE ideaId=i.id AND hidden=0 AND stage=i.stage ORDER BY n DESC LIMIT 1) AS latest
      FROM voice_ideas i WHERE space=? AND id=? AND visible=1`,
      )
      .get(row.space, row.ideaId)
  return {
    status: row.status,
    ...(row.outcome ? { confirmation: { version: row.version, state: row.outcome } } : {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    ...(idea ? { idea } : {}),
    messages: db
      .prepare('SELECT side,status,body,at FROM voice_messages WHERE feedbackId=? ORDER BY n')
      .all(row.feedbackId),
  }
}
function appendMessage(db, row, side, status, body, nonce = null) {
  const at = now()
  db.prepare('INSERT INTO voice_messages(feedbackId,side,status,body,at,nonce) VALUES(?,?,?,?,?,?)').run(
    row.feedbackId,
    side,
    status,
    body,
    at,
    nonce,
  )
  db.prepare(
    'UPDATE voice_receipts SET status=?,updatedAt=?,version=version+1,awaiting=? WHERE feedbackId=?',
  ).run(status, at, Number(side === 'customer'), row.feedbackId)
}
function voteId(value, space) {
  if (!validSecret(value)) fail('Refresh the page and try again.')
  return hash('vote:' + space + ':' + value)
}
function feedbackInput(input, survey) {
  let rating
  if (input.rating != null) {
    const { kind, value } = asObject(input.rating)
    if (survey === 'Off' || kind !== survey)
      fail('This question has changed. Refresh the page to see the current one.', 409)
    const max = scales[survey]
    if (!Number.isInteger(value) || value < (kind === 'NPS' ? 0 : 1) || value > max)
      fail('Choose a rating on the scale.')
    rating = { kind, value, max }
  }
  const text = clean(input.text, 6000, !rating, 'Feedback')
  const person = clean(input.person, 100, false, 'Name')
  const email = clean(input.email, 254, false, 'Email')
  const company = clean(input.company, 120, false, 'Company')
  const ideaId = clean(input.ideaId, 100, false, 'Idea')
  if (email && !/^[^\s@<>]+@[^\s@<>.]+(?:\.[^\s@<>.]+)+$/.test(email)) fail('Enter a valid email address.')
  if (input.contact !== undefined) bool(input.contact, 'permission to contact you')
  if (input.contact && !email) fail('Please enter an email address so the team can contact you.')
  return {
    text,
    person,
    email,
    company,
    ideaId,
    followUp: input.contact ? 'Requested' : 'None',
    ...(rating ? { rating } : {}),
  }
}

// Keep a bounded, per-process window. Forwarded addresses are never parsed here.
function createLimiter() {
  const windows = new Map()
  return (res, key, limit) => {
    const current = Date.now()
    let bucket = windows.get(key)
    if (!bucket || current >= bucket.until) {
      if (windows.size >= 10000) windows.delete(windows.keys().next().value)
      bucket = { used: 0, until: current + 60000 }
      windows.set(key, bucket)
    }
    if (++bucket.used > limit) {
      res.set('Retry-After', String(Math.max(1, Math.ceil((bucket.until - current) / 1000))))
      fail('Please wait a minute before trying again.', 429)
    }
  }
}

export function portalRoutes(app, store, auth, { demo = false } = {}) {
  const db = store.db
  init(db)
  if (demo) store.transaction(() => configure(db, auth.demoWorkspaceId, true))
  const limiter = createLimiter()
  const privatePortal = (space) => configure(db, space, demo && space === auth.demoWorkspaceId)
  function workspace(req) {
    return store.scope(req.user.workspaceId)
  }
  const byFeedback = (space, id) => {
    const row = db.prepare('SELECT * FROM voice_receipts WHERE space=? AND feedbackId=?').get(space, id)
    if (!row) fail('This feedback has no portal receipt.', 404)
    return row
  }
  const summary = (s) => {
    const { token, enabled, brand, title, welcome, accent, version, survey } = privatePortal(s.space)
    return {
      portal: { token, enabled: !!enabled, brand, title, welcome, accent, version, survey },
      ideas: ideaList(db, s),
      submissions: db
        .prepare(
          `SELECT feedbackId,ideaId,status,createdAt,updatedAt,version,awaiting,outcome,
        (SELECT COUNT(*) FROM voice_messages m WHERE m.feedbackId=r.feedbackId) AS messages
        FROM voice_receipts r WHERE space=? ORDER BY updatedAt DESC`,
        )
        .all(s.space)
        .map((r) => ({ ...r, awaiting: !!r.awaiting })),
      stages,
      receiptStates,
      colors,
      surveys,
    }
  }
  app.get('/api/portal', auth.requireUser, (req, res) =>
    res.json(store.transaction(() => summary(workspace(req)))),
  )
  app.patch('/api/portal', auth.requireAdmin, (req, res) => {
    const s = workspace(req)
    const input = asObject(req.body)
    res.json(
      s.transaction(() => {
        const current = privatePortal(s.space)
        sameVersion(input, current)
        const enabled = bool(input.enabled, 'visibility')
        const brand = clean(input.brand, 60, true, 'Brand')
        const title = clean(input.title, 100, true, 'Headline')
        const welcome = clean(input.welcome, 400, true, 'Introduction')
        const accent = oneOf(input.accent, colors, 'color')
        const survey = oneOf(input.survey ?? current.survey, surveys, 'rating question')
        if (enabled) reviewed(input)
        db.prepare(
          'UPDATE voice_portals SET enabled=?,brand=?,title=?,welcome=?,accent=?,survey=?,version=version+1 WHERE space=?',
        ).run(Number(enabled), brand, title, welcome, accent, survey, s.space)
        s.log('portal', req.user.name, enabled ? 'Updated customer portal' : 'Paused customer portal')
        return summary(s)
      }),
    )
  })
  function publish(req, res) {
    const s = workspace(req)
    const input = asObject(req.body)
    res.json(
      s.transaction(() => {
        privatePortal(s.space)
        const at = now()
        const old =
          req.params.id &&
          db.prepare('SELECT * FROM voice_ideas WHERE space=? AND id=?').get(s.space, req.params.id)
        if (req.params.id && !old) fail('Idea unavailable.', 404)
        if (old) sameVersion(input, old)
        const id = old?.id || uid()
        const themeId = old?.themeId || clean(input.themeId, 100, true, 'Theme')
        if (!old) {
          const theme = s.requireRecord('theme', themeId)
          if (theme.mergedInto) fail('Choose an active theme.', 409)
          const linked = db.prepare('SELECT themeId FROM voice_ideas WHERE space=?').all(s.space)
          if (linked.some((row) => target(s, row.themeId) === themeId))
            fail('There is already an idea for this theme. Edit it instead.', 409)
        }
        const title = clean(input.title, 120, true, 'Public title')
        const description = clean(input.description, 1200, true, 'Public description')
        const stage = oneOf(input.stage, stages, 'milestone')
        const visible = bool(input.visible, 'visibility')
        const update = clean(input.update, 1600, false, 'Public update')
        if (visible) reviewed(input)
        if (old) {
          db.prepare(
            'UPDATE voice_ideas SET title=?,description=?,stage=?,visible=?,updatedAt=?,version=version+1 WHERE id=?',
          ).run(title, description, stage, Number(visible), at, id)
        } else {
          db.prepare(
            'INSERT INTO voice_ideas(id,space,themeId,title,description,stage,visible,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?,?,?)',
          ).run(id, s.space, themeId, title, description, stage, Number(visible), at, at)
        }
        reviewHistory(db, id, input.hiddenUpdates)
        if (update || (old && old.stage !== stage)) addUpdate(db, id, stage, update, at)
        s.log(
          target(s, themeId) || themeId,
          req.user.name,
          visible ? 'Published portal idea' : 'Saved private portal draft',
          title,
        )
        return summary(s)
      }),
    )
  }
  app.post('/api/portal/ideas', auth.requireEditor, publish)
  app.patch('/api/portal/ideas/:id', auth.requireEditor, publish)
  app.get('/api/portal/submissions/:id', auth.requireUser, (req, res) => {
    const row = byFeedback(req.user.workspaceId, req.params.id)
    res.json({ ...receiptView(db, row), version: row.version })
  })
  function resolution(s, row, state) {
    db.prepare('UPDATE voice_receipts SET outcome=? WHERE feedbackId=?').run(state, row.feedbackId)
    const report = s.get('feedback', row.feedbackId)
    if (report)
      s.put('feedback', {
        ...report,
        viaPortal: true,
        portalCheck: state,
        portalCheckedAt: state ? now() : null,
        ...(state === 'Still affected' && !report.archived ? { reviewed: false } : {}),
      })
  }
  app.post('/api/portal/submissions/:id/reply', auth.requireEditor, (req, res) => {
    const s = workspace(req)
    const input = asObject(req.body)
    res.json(
      s.transaction(() => {
        const row = byFeedback(s.space, req.params.id)
        sameVersion(input, row)
        const body = clean(input.body, 2000, true, 'Reply')
        const status = oneOf(input.status, receiptStates, 'receipt status')
        reviewed(input)
        appendMessage(db, row, 'team', status, body)
        if (status === 'Resolved') resolution(s, row, 'Awaiting confirmation')
        else if (row.outcome && row.outcome !== 'Still affected') resolution(s, row, null)
        s.log(row.feedbackId, req.user.name, 'Replied on the customer receipt', status)
        return summary(s)
      }),
    )
  })

  const publicRoute = (name, limit, handler) => {
    app.post('/api/portal/public/' + name, (req, res) => {
      res.set('Cache-Control', 'no-store')
      limiter(res, 'ip:' + req.ip, 240)
      const input = asObject(req.body)
      const portal =
        validSecret(input.token) &&
        db.prepare('SELECT * FROM voice_portals WHERE token=? AND enabled=1').get(input.token)
      if (!portal) fail('This portal is unavailable. Check your link or try again later.', 404)
      const s = store.scope(portal.space)
      limiter(res, [name, portal.space, req.ip].join(':'), limit)
      res.json(handler(s, input, portal))
    })
  }
  const findIdea = (s, id) => {
    const row = db
      .prepare('SELECT id,themeId,sampleVotes FROM voice_ideas WHERE space=? AND id=? AND visible=1')
      .get(s.space, id)
    if (!row) fail('This idea is no longer available. Refresh to see the latest ideas.', 404)
    return row
  }
  const receiptKey = (s, input) => {
    if (!validSecret(input.receipt)) fail('Invalid private link.', 404)
    return hash('receipt:' + s.space + ':' + input.receipt)
  }
  const findReceipt = (s, key) =>
    db.prepare('SELECT * FROM voice_receipts WHERE space=? AND keyHash=?').get(s.space, key)

  publicRoute('board', 120, (s, input, { brand, title, welcome, accent, survey }) => {
    const visitor = voteId(input.visitor, s.space)
    return { portal: { brand, title, welcome, accent, survey, demo }, ideas: ideaList(db, s, visitor) }
  })
  publicRoute('vote', 60, (s, input) =>
    s.transaction(() => {
      const visitor = voteId(input.visitor, s.space)
      const voted = bool(input.voted, 'vote')
      const idea = findIdea(s, clean(input.ideaId, 100, true, 'Idea'))
      // Replays are idempotent. Invalid "unvote" attempts never create new rows.
      if (voted) {
        db.prepare(
          `INSERT INTO voice_votes(ideaId,visitor,voted) VALUES(?,?,1)
        ON CONFLICT(ideaId,visitor) DO UPDATE SET voted=1`,
        ).run(idea.id, visitor)
      } else db.prepare('UPDATE voice_votes SET voted=0 WHERE ideaId=? AND visitor=?').run(idea.id, visitor)
      const total = db
        .prepare('SELECT COALESCE(SUM(voted),0) AS n FROM voice_votes WHERE ideaId=?')
        .get(idea.id).n
      return { voted, votes: total + idea.sampleVotes }
    }),
  )
  publicRoute('submit', 10, (s, input, portal) =>
    s.transaction(() => {
      const key = receiptKey(s, input)
      const { ideaId, ...item } = feedbackInput(input, portal.survey)
      const fingerprint = hash(JSON.stringify({ ideaId, ...item }))
      const existing = findReceipt(s, key)
      if (existing) {
        if (existing.fingerprint !== fingerprint)
          fail('This request was already sent. Open your receipt to add details.', 409)
        return { received: true }
      }
      if (ideaId) {
        const theme = target(s, findIdea(s, ideaId).themeId)
        if (!theme) fail('This idea is no longer available. Share feedback without linking it.', 409)
        item.themeId = theme
      }
      let result
      try {
        result = ingest(store, s.space, [{ ...item, externalId: key }], {
          actor: 'Customer portal',
          source: 'Customer portal',
          origin: 'portal',
          trusted: true,
          manual: !!ideaId,
        }).results[0]
      } catch (error) {
        if (error.publicMessage) fail('We couldn’t save this feedback. Please try again.', 409)
        throw error
      }
      const at = now()
      db.prepare(
        `INSERT INTO voice_receipts(space,keyHash,feedbackId,ideaId,fingerprint,status,createdAt,updatedAt)
      VALUES(?,?,?,?,?,'Received',?,?)`,
      ).run(s.space, key, result.id, ideaId || null, fingerprint, at, at)
      return { received: true }
    }),
  )
  publicRoute('receipt', 90, (s, input) => receiptView(db, findReceipt(s, receiptKey(s, input))))
  publicRoute('confirmation', 15, (s, input) =>
    s.transaction(() => {
      const row = findReceipt(s, receiptKey(s, input))
      if (!row) fail('Check your private receipt link.', 404)
      const answer = oneOf(input.answer, ['Confirmed fixed', 'Still affected'], 'answer')
      if (input.version === row.version - 1 && row.outcome === answer) return receiptView(db, row)
      if (
        input.version !== row.version ||
        row.status !== 'Resolved' ||
        row.outcome !== 'Awaiting confirmation'
      )
        fail('This conversation changed. Refresh before answering.', 409)
      const fixed = answer === 'Confirmed fixed'
      appendMessage(
        db,
        row,
        'customer',
        fixed ? 'Resolved' : 'Under review',
        fixed ? 'This fixed my issue.' : 'I’m still affected by this issue.',
      )
      if (fixed) db.prepare('UPDATE voice_receipts SET awaiting=0 WHERE feedbackId=?').run(row.feedbackId)
      resolution(s, row, answer)
      s.log(row.feedbackId, 'Customer portal', answer)
      return receiptView(db, findReceipt(s, row.keyHash))
    }),
  )
  publicRoute('reply', 15, (s, input) =>
    s.transaction(() => {
      const row = findReceipt(s, receiptKey(s, input))
      if (!row) fail('Check your private receipt link.', 404)
      const body = clean(input.body, 2000, true, 'Message')
      if (!validSecret(input.nonce)) fail('Please refresh the page and try again.')
      const duplicate = db
        .prepare('SELECT body FROM voice_messages WHERE feedbackId=? AND nonce=?')
        .get(row.feedbackId, input.nonce)
      if (duplicate && duplicate.body !== body)
        fail('That message was already received. Refresh to add more details.', 409)
      if (!duplicate) {
        appendMessage(
          db,
          row,
          'customer',
          row.status === 'Resolved' ? 'Under review' : row.status,
          body,
          input.nonce,
        )
        if (row.outcome && row.outcome !== 'Still affected') resolution(s, row, null)
        const report = s.get('feedback', row.feedbackId)
        if (report?.reviewed && !report.archived) s.put('feedback', { ...report, reviewed: false })
        s.log(row.feedbackId, 'Customer portal', 'Added a private follow-up')
      }
      return receiptView(db, findReceipt(s, row.keyHash))
    }),
  )
}
