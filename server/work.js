import { asObject, clean, fail, now, oneOf } from './store.js'

export function dueDate(value) {
  const date = clean(value, 10, false, 'Follow-up date')
  if (
    date &&
    (!/^\d{4}-\d\d-\d\d$/.test(date) ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date)
  )
    fail('Choose a valid follow-up date.')
  return date
}

export function workRoutes(app, store, auth) {
  const { db } = store
  db.exec(`
    CREATE TABLE IF NOT EXISTS watches(
      space TEXT NOT NULL, userId TEXT NOT NULL, theme TEXT NOT NULL, active INTEGER NOT NULL, seen TEXT NOT NULL,
      PRIMARY KEY(space,userId,theme));
    CREATE INDEX IF NOT EXISTS watch_by_theme ON watches(space,theme,active);
    CREATE TABLE IF NOT EXISTS mentions(
      space TEXT NOT NULL, userId TEXT NOT NULL, entry INTEGER NOT NULL, seen INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(space,userId,entry));
  `)
  app.post('/api/feedback/:id/contact', auth.requireEditor, (req, res) => {
    const s = store.scope(req.user.workspaceId)
    const { channel, version, confirmed, again, date } = asObject(req.body)
    const f = s.requireRecord('feedback', req.params.id, version)
    if (f.version !== version) fail('Refresh the report before recording contact.', 409)
    if (f.archived || f.viaPortal || f.followUp !== 'Requested') fail('Choose an open external follow-up.')
    if (confirmed !== true || typeof again !== 'boolean') fail('Confirm that you contacted the customer.')
    const lastContactVia = oneOf(
      channel,
      ['Original channel', 'Email', 'Call', 'Meeting', 'Other'],
      'Contact method',
    )
    const followUpDue = again ? dueDate(date) : ''
    if (again && !followUpDue) fail('Choose the next check-in date.')
    const updated = s.transaction(() => {
      const report = s.put('feedback', {
        ...f,
        lastContactVia,
        lastContactAt: now(),
        followUpDue,
        followUp: again ? 'Requested' : 'Done',
      })
      s.log(
        f.id,
        req.user.name,
        'Recorded customer contact',
        lastContactVia + ' · ' + (again ? 'Next check-in ' + followUpDue : 'Follow-up complete'),
      )
      return report
    })
    res.json(updated)
  })
  app.post('/api/watches/:id', auth.requireUser, (req, res) => {
    const { workspaceId: space, id } = req.user
    const s = store.scope(space)
    const theme = s.requireRecord('theme', req.params.id)
    if (theme.mergedInto) fail('Open the destination theme to follow it.', 409)
    const active = oneOf(asObject(req.body).active, [true, false], 'watch state')
    db.prepare(
      `INSERT INTO watches VALUES(?,?,?,?,?) ON CONFLICT(space,userId,theme)
      DO UPDATE SET active=excluded.active, seen=excluded.seen`,
    ).run(space, id, theme.id, Number(active), now())
    res.json({ ok: true })
  })
  app.post('/api/mentions/:entry/read', auth.requireUser, (req, res) => {
    const { workspaceId: space, id } = req.user
    db.prepare('UPDATE mentions SET seen=1 WHERE space=? AND userId=? AND entry=?').run(
      space,
      id,
      req.params.entry,
    )
    res.json({ ok: true })
  })
  app.post('/api/activity/:id', auth.requireEditor, (req, res) => {
    const { workspaceId: space, name, id } = req.user
    const { text, notify } = asObject(req.body)
    const s = store.scope(space)
    const subject = req.params.id
    if (!s.get('theme', subject) && !s.get('feedback', subject)) fail('Item not found.', 404)
    const target = notify && auth.listMembers(space).find((m) => m.id === notify && m.id !== id && m.active)
    if (notify && !target) fail('Select another active teammate.')
    s.transaction(() => {
      const body = clean(text, 3000, true, 'Comment')
      const entry = s.log(subject, name, 'Commented', target ? '@' + target.name + ' ' + body : body)
      if (target)
        db.prepare('INSERT INTO mentions(space,userId,entry) VALUES(?,?,?)').run(
          space,
          target.id,
          entry.lastInsertRowid,
        )
    })
    res.json({ ok: true })
  })
}

export function workState(db, user) {
  const params = [user.workspaceId, user.id]
  const watches = db
    .prepare(
      `SELECT w.theme AS id,w.seen,
    (SELECT count(*) FROM history h WHERE h.space=w.space AND h.subject=w.theme AND h.action='Commented' AND h.at>w.seen) AS notes
    FROM watches w WHERE w.space=? AND w.userId=? AND w.active=1`,
    )
    .all(...params)
  const mentions = db
    .prepare(
      `SELECT h.n,h.subject,h.actor,h.at,substr(h.detail,1,400) AS detail
    FROM mentions m JOIN history h ON h.n=m.entry AND h.space=m.space
    WHERE m.space=? AND m.userId=? AND m.seen=0 ORDER BY m.entry DESC LIMIT 100`,
    )
    .all(...params)
  return { watches, mentions }
}
export function mergeWatches(db, space, from, to) {
  db.prepare(
    `INSERT INTO watches SELECT space,userId,?,1,seen FROM watches WHERE space=? AND theme=? AND active=1
    ON CONFLICT(space,userId,theme) DO UPDATE SET active=1, seen=min(watches.seen,excluded.seen)`,
  ).run(to, space, from)
  db.prepare('UPDATE watches SET active=0 WHERE space=? AND theme=?').run(space, from)
}
