import { asObject, clean, fail, oneOf, uid, now } from './store.js'
import { briefDays, briefScope, rankings, calendar, briefSnapshot } from '../shared/brief.js'
import { dueDate } from './work.js'

export function briefRoutes(app, store, auth) {
  const { db } = store
  db.exec(`CREATE TABLE IF NOT EXISTS briefs(
   space TEXT NOT NULL,id TEXT NOT NULL,author TEXT NOT NULL,title TEXT NOT NULL,created TEXT NOT NULL,
   archived INTEGER NOT NULL DEFAULT 0,report TEXT NOT NULL,PRIMARY KEY(space,id))`)
  const item = db.prepare('SELECT * FROM briefs WHERE space=? AND id=?')
  const find = (req) => {
    const row = item.get(req.user.workspaceId, req.params.id)
    if (!row) fail('This brief could not be found.', 404)
    return row
  }
  app.get('/api/briefs', auth.requireUser, (req, res) => {
    const list = db.prepare(
      'SELECT id,title,author,created,archived FROM briefs WHERE space=? ORDER BY created DESC,rowid DESC',
    )
    res.json({ briefs: list.all(req.user.workspaceId) })
  })
  app.get('/api/briefs/:id', auth.requireUser, (req, res) => {
    const { space, report, ...meta } = find(req)
    res.json({ ...meta, ...JSON.parse(report) })
  })
  app.post('/api/briefs', auth.requireEditor, (req, res) => {
    const space = req.user.workspaceId
    const s = store.scope(space)
    const body = asObject(req.body)
    const title = clean(body.title, 120, true, 'Brief title')
    const note = clean(body.note, 1600, false, 'Decision')
    const days = oneOf(body.days, briefDays, 'time period')
    const end = dueDate(body.end)
    const rank = oneOf(body.rank, rankings, 'ranking')
    const zone = clean(body.zone, 80, true, 'Time zone')
    let today
    try {
      today = calendar(zone)(new Date())
    } catch {
      fail('Select a valid time zone.')
    }
    if (!end || end < '1900-01-01' || end >= today) fail('Choose an end date through yesterday.')
    const scope = Object.fromEntries(
      briefScope.map((k) => [k, clean(asObject(body.scope)[k], 180, false, k)]),
    )
    const quotes = asObject(body.quotes || {})
    if (Object.keys(quotes).length > 5) fail('Choose at most five quotes.')
    if (s.version() !== body.version)
      fail('The workspace changed. Review the updated figures and save again.', 409)
    const snapshot = briefSnapshot(
      {
        feedback: s.list('feedback'),
        themes: s.list('theme'),
        accounts: s.list('account'),
        members: auth.listMembers(space),
      },
      { days, end, rank, zone, scope },
      quotes,
    )
    if (!snapshot.ids.length) fail('Adjust the time period or filters to find reports.')
    for (const [id, quote] of Object.entries(quotes)) {
      if (!quote || !snapshot.top.some((t) => t.id === id && t.quote?.id === quote))
        fail('Check the selected quotes before saving.', 409)
    }
    const id = uid()
    db.prepare('INSERT INTO briefs(space,id,author,title,created,report) VALUES(?,?,?,?,?,?)').run(
      space,
      id,
      req.user.name,
      title,
      now(),
      JSON.stringify({ ...snapshot, note }),
    )
    res.status(201).json({ id })
  })
  app.post('/api/briefs/:id/archive', auth.requireEditor, (req, res) => {
    const row = find(req)
    const archived = oneOf(asObject(req.body).archived, [true, false], 'archive state')
    db.prepare('UPDATE briefs SET archived=? WHERE id=? AND space=?').run(Number(archived), row.id, row.space)
    res.json({ ok: true })
  })
}
