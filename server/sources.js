import { randomBytes } from 'node:crypto'
import { seal, open } from './secrets.js'
import { clean, asObject, fail, uid, now, oneOf, hash } from './store.js'
import { mappedItem, validateMapping } from '../shared/mapping.js'
import { ingest } from './workflow.js'
import { providers, pull, normalize, validateConfig } from './connectors.js'

const issueKey = () => 'voc_' + randomBytes(32).toString('base64url')
export function sources(app, store, auth, { key, fetch, autoSync = true }) {
  const { db } = store
  db.exec(`
    CREATE TABLE IF NOT EXISTS sources (
      id TEXT PRIMARY KEY, space TEXT NOT NULL, provider TEXT NOT NULL, name TEXT NOT NULL COLLATE NOCASE,
      enabled INTEGER DEFAULT 1, createdAt TEXT NOT NULL, lastAt TEXT, nextAt INTEGER,
      secret TEXT, keyHash TEXT UNIQUE, cursor TEXT, error TEXT, total INTEGER DEFAULT 0,
      failures INTEGER DEFAULT 0, UNIQUE(space,name));
    CREATE TABLE IF NOT EXISTS receipts (
      n INTEGER PRIMARY KEY, source TEXT, at TEXT, created INTEGER, duplicates INTEGER, error TEXT);
    CREATE INDEX IF NOT EXISTS recentSync ON receipts(source,n);
  `)
  const busy = new Set()
  const authorized = (req) => {
    const row = db
      .prepare('SELECT * FROM sources WHERE id=? AND space=?')
      .get(req.params.id, req.user.workspaceId)
    if (!row) fail('Connection not found.', 404)
    return row
  }
  const summary = ({ secret, keyHash, cursor, space, ...row }) => ({
    ...row,
    enabled: !!row.enabled,
    busy: busy.has(row.id),
    ...(row.provider === 'api' && secret ? { mapped: true } : {}),
  })
  function receipt(id, created, duplicates, error = null) {
    const at = now()
    db.prepare('INSERT INTO receipts(source,at,created,duplicates,error) VALUES(?,?,?,?,?)').run(
      id,
      at,
      created,
      duplicates,
      error,
    )
    db.prepare(
      'UPDATE sources SET lastAt=?,total=total+?,error=?,failures=CASE WHEN ? IS NULL THEN 0 ELSE failures+1 END WHERE id=?',
    ).run(at, created, error, error, id)
  }
  async function sync(row) {
    const { id, space, provider } = row
    if (!row.enabled) fail('Resume this source before syncing.')
    if (provider === 'api') fail('Push sources receive data through the ingestion API.')
    if (busy.has(id)) fail('This source is already syncing.', 409)
    busy.add(id)
    try {
      const config = open(key, id, row.secret)
      const response = await pull(provider, config, row.cursor && JSON.parse(row.cursor), { fetch })
      const current = db.prepare('SELECT enabled,secret FROM sources WHERE id=?').get(id)
      if (!current.enabled || current.secret !== row.secret)
        return { created: 0, duplicates: 0, skipped: true }
      return store.transaction(() => {
        const delivered = db.prepare('SELECT 1 FROM delivery_attempts WHERE space=? AND url=?')
        const items = ['jira', 'linear', 'github'].includes(provider)
          ? response.items.filter((item) => !item.url || !delivered.get(space, item.url))
          : response.items
        const result = items.length
          ? ingest(store, space, items, { origin: id, source: row.name })
          : { created: 0, duplicates: 0 }
        db.prepare('UPDATE sources SET cursor=?, nextAt=? WHERE id=?').run(
          JSON.stringify(response.cursor),
          Date.now() + (response.hasMore ? 65000 : 900000),
          id,
        )
        receipt(id, result.created, result.duplicates)
        return { created: result.created, duplicates: result.duplicates, hasMore: response.hasMore }
      })
    } catch (e) {
      const delay = Math.max(e.retryAfter || 0, Math.min(3600, 60 * 2 ** Math.min(row.failures, 6)))
      const message = e.publicMessage || 'Source unavailable. Check credentials and try again.'
      receipt(id, 0, 0, message)
      db.prepare('UPDATE sources SET nextAt=? WHERE id=?').run(Date.now() + delay * 1000, id)
      fail(message, 502)
    } finally {
      busy.delete(id)
    }
  }
  async function tick() {
    const rows = db
      .prepare(
        "SELECT * FROM sources WHERE provider!='api' AND enabled=1 AND nextAt<=? ORDER BY nextAt LIMIT 4",
      )
      .all(Date.now())
    await Promise.allSettled(rows.filter((row) => !busy.has(row.id)).map(sync))
  }
  const timer =
    autoSync && setInterval(() => tick().catch(() => console.error('Source scheduler unavailable')), 15000)
  if (timer) timer.unref()
  app.get('/api/sources', auth.requireUser, (req, res) => {
    const rows = db
      .prepare('SELECT * FROM sources WHERE space=? ORDER BY createdAt DESC')
      .all(req.user.workspaceId)
    res.json({ providers, connections: rows.map(summary) })
  })
  app.post('/api/sources', auth.requireAdmin, (req, res) => {
    const { provider, config } = asObject(req.body)
    const id = uid(),
      space = req.user.workspaceId
    oneOf(provider, ['api', ...providers.map((p) => p.id)], 'provider')
    const name = clean(req.body.name, 80, true, 'Source name')
    if (db.prepare('SELECT 1 FROM sources WHERE space=? AND name=?').get(space, name))
      fail('Choose a different source name.', 409)
    const token = provider === 'api' ? issueKey() : null
    const secret = token
      ? req.body.mapping == null
        ? null
        : seal(key, id, validateMapping(req.body.mapping))
      : seal(key, id, validateConfig(provider, config))
    db.prepare(
      'INSERT INTO sources (id,space,provider,name,secret,keyHash,createdAt,nextAt) VALUES (?,?,?,?,?,?,?,?)',
    ).run(
      id,
      space,
      provider,
      name,
      secret,
      token ? hash(token) : null,
      now(),
      token ? null : Date.now() + 30000,
    )
    res.status(201).json({ id, token })
  })
  app.get('/api/sources/:id/mapping', auth.requireAdmin, (req, res) => {
    const row = authorized(req)
    if (row.provider !== 'api' || !row.secret) fail('No field mapping for this source.', 404)
    res.json({ mapping: open(key, row.id, row.secret), version: hash(row.secret) })
  })
  app.post('/api/sources/:id/rotate', auth.requireAdmin, (req, res) => {
    const row = authorized(req)
    if (row.provider !== 'api') fail('Only API sources use an ingestion key.')
    const token = issueKey()
    db.prepare('UPDATE sources SET keyHash=? WHERE id=?').run(hash(token), row.id)
    res.json({ token })
  })
  app.patch('/api/sources/:id', auth.requireAdmin, (req, res) => {
    const row = authorized(req)
    const { enabled, config } = asObject(req.body)
    if (req.body.mapping != null) {
      if (row.provider !== 'api' || !row.secret) fail('No field mapping for this source.', 404)
      if (req.body.version !== hash(row.secret)) fail('The mapping changed. Reopen it before saving.', 409)
      const secret = seal(key, row.id, validateMapping(req.body.mapping))
      db.prepare('UPDATE sources SET secret=? WHERE id=?').run(secret, row.id)
    } else if (config) {
      if (row.provider === 'api') fail('Use the field mapper for webhook sources.')
      const next = validateConfig(row.provider, config)
      const prior = open(key, row.id, row.secret)
      for (const field of providers.find((p) => p.id === row.provider).fields) {
        if (
          !field.secret &&
          !['email', 'keyId', 'clientId'].includes(field.name) &&
          prior[field.name] !== next[field.name]
        )
          fail(
            'For a different source or filter, create a new connection to keep the import history separate.',
          )
      }
      const secret = seal(key, row.id, next)
      db.prepare('UPDATE sources SET secret=?,nextAt=?,error=NULL WHERE id=?').run(secret, Date.now(), row.id)
    } else {
      oneOf(enabled, [true, false], 'state')
      db.prepare('UPDATE sources SET enabled=?,nextAt=? WHERE id=?').run(+enabled, Date.now(), row.id)
    }
    res.json({ ok: true })
  })
  app.get('/api/sources/:id/history', auth.requireUser, (req, res) => {
    res.json(
      db.prepare('SELECT * FROM receipts WHERE source=? ORDER BY n DESC LIMIT 50').all(authorized(req).id),
    )
  })
  app.post('/api/sources/:id/sync', auth.requireAdmin, async (req, res) =>
    res.json(await sync(authorized(req))),
  )
  const usage = new Map()
  app.post('/api/v1/feedback', (req, res) => {
    const token = /^Bearer (voc_[\w-]{43})$/i.exec(req.get('Authorization') || '')?.[1]
    const row =
      token &&
      db.prepare("SELECT * FROM sources WHERE keyHash=? AND provider='api' AND enabled=1").get(hash(token))
    if (!row) fail('Provide an active source key in the Authorization header.', 401)
    let meter = usage.get(row.id)
    if (!meter || meter.reset < Date.now())
      usage.set(row.id, (meter = { reset: Date.now() + 60000, used: 0 }))
    const mapping = row.secret ? open(key, row.id, row.secret) : null
    const batch = Array.isArray(req.body) ? req.body : mapping ? [req.body] : req.body?.items || [req.body]
    if (!Array.isArray(batch) || batch.length > 100 || !batch.length) fail('Send 1 to 100 items per request.')
    meter.used += batch.length
    if (meter.used > 600) {
      res.setHeader('Retry-After', '60')
      fail('Rate limit reached. Retry in one minute.', 429)
    }
    try {
      const result = store.transaction(() => {
        const items = batch.map((x, i) => {
          try {
            return normalize('api', mapping ? mappedItem(mapping, x) : x)
          } catch (e) {
            if (e.publicMessage) fail('Row ' + (i + 1) + ' · ' + e.publicMessage)
            throw e
          }
        })
        const result = ingest(store, row.space, items, { origin: row.id, source: row.name })
        receipt(row.id, result.created, result.duplicates)
        return result
      })
      res.status(result.created ? 201 : 200).json(result)
    } catch (e) {
      receipt(row.id, 0, 0, e.publicMessage || 'Import failed')
      throw e
    }
  })
  return { stop: () => clearInterval(timer), tick }
}
