import { DatabaseSync } from 'node:sqlite'
import { randomUUID, createHash } from 'node:crypto'
export const uid = () => randomUUID()
export const hash = (str) => createHash('sha256').update(str).digest('hex')
export const now = () => new Date().toISOString()
export function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status, publicMessage: message })
}
export function clean(value, limit, required = false, name = 'Value') {
  if (value == null) value = ''
  if (typeof value !== 'string' || value.length > limit)
    fail(name + ' must be text up to ' + limit + ' characters.')
  value = value.replace(/\u0000/g, '').trim()
  if (required && !value) fail(name + ' is required.')
  return value
}
export function oneOf(value, options, name) {
  if (!options.includes(value)) fail('Invalid ' + name + '. Choose ' + options.join(', ') + '.')
  return value
}
export function asObject(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail('Expected a JSON object.')
  return v
}
export function openStore(path) {
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA busy_timeout=5000;
    PRAGMA journal_mode=WAL;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS revisions (n INTEGER NOT NULL);
    INSERT INTO revisions SELECT 0 WHERE NOT EXISTS (SELECT 1 FROM revisions);
    CREATE TABLE IF NOT EXISTS records (
      space TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL,
      version INTEGER NOT NULL, origin TEXT, externalId TEXT,
      PRIMARY KEY(space,kind,id), UNIQUE(space,origin,externalId));
    CREATE INDEX IF NOT EXISTS updates ON records(space,kind,version);
    CREATE INDEX IF NOT EXISTS groupsByTheme ON records(space,kind,json_extract(data, '$.themeId'));
    CREATE TABLE IF NOT EXISTS history (
      n INTEGER PRIMARY KEY, space TEXT, subject TEXT, actor TEXT,
      action TEXT, at TEXT, detail TEXT);
    CREATE INDEX IF NOT EXISTS subjectEvents ON history(space,subject,n);
    CREATE TABLE IF NOT EXISTS views (
      space TEXT, userId TEXT, id TEXT, data TEXT, PRIMARY KEY(space,userId,id));
  `)
  const examples =
    db.prepare(`SELECT substr(coalesce(nullif(json_extract(data,'$.translation'),''),json_extract(data,'$.text')),1,700) AS quote FROM records
    WHERE space=? AND kind='feedback' AND json_extract(data,'$.themeId')=?
      AND coalesce(json_extract(data,'$.archived'),0)=0 AND coalesce(json_extract(data,'$.scoreOnly'),0)=0 ORDER BY version DESC LIMIT 5`)
  const unmatched = db.prepare(`SELECT data FROM records
    WHERE space=? AND kind='feedback' AND json_extract(data,'$.themeId') IS NULL
      AND coalesce(json_extract(data,'$.archived'),0)=0 AND coalesce(json_extract(data,'$.reviewed'),0)=0
      AND coalesce(json_extract(data,'$.manualLink'),0)=0 AND coalesce(json_extract(data,'$.scoreOnly'),0)=0 ORDER BY version DESC LIMIT 180`)
  const inc = db.prepare('UPDATE revisions SET n=n+1 RETURNING n')
  const ver = db.prepare('SELECT n FROM revisions')
  const row = db.prepare('SELECT data FROM records WHERE space=? AND kind=? AND id=?')
  const replay = db.prepare('SELECT data FROM records WHERE space=? AND origin=? AND externalId=?')
  const save = db.prepare(`INSERT INTO records VALUES(?,?,?,?,?,?,?)
    ON CONFLICT(space,kind,id) DO UPDATE SET data=excluded.data,version=excluded.version`)
  const page = db.prepare('SELECT data FROM records WHERE space=? AND kind=? AND version>? ORDER BY version')
  const log = db.prepare('INSERT INTO history(space,subject,actor,action,at,detail) VALUES(?,?,?,?,?,?)')
  const unpack = (r) => r && JSON.parse(r.data)
  function transaction(fn) {
    if (db.isTransaction) return fn()
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      db.exec('COMMIT')
      return result
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  function scope(space) {
    const get = (kind, id) => unpack(row.get(space, kind, id))
    function requireRecord(kind, id, version) {
      const item = typeof id === 'string' && get(kind, id)
      if (!item) fail('This ' + kind + ' could not be found.', 404)
      if (version !== undefined && version !== item.version)
        fail('Someone changed this item. Reopen it to see the latest version before saving.', 409)
      return item
    }
    return {
      space,
      get,
      requireRecord,
      duplicate: (origin, externalId) => unpack(replay.get(space, origin, externalId)),
      list: (kind, since = 0) => page.all(space, kind, since).map(unpack),
      examples: (id) => examples.all(space, id).map((r) => r.quote),
      unmatched: () => unmatched.all(space).map(unpack),
      put(kind, item, origin = null, externalId = null) {
        const saved = { ...item, version: inc.get().n }
        save.run(space, kind, item.id, JSON.stringify(saved), saved.version, origin, externalId)
        return saved
      },
      log: (subject, actor, action, detail = '') => log.run(space, subject, actor, action, now(), detail),
      version: () => ver.get().n,
      transaction,
    }
  }
  return { db, scope, transaction }
}
