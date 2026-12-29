import { backup, DatabaseSync } from 'node:sqlite'
import { createDecipheriv, createHash, randomUUID } from 'node:crypto'
import {
  closeSync,
  createReadStream,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  statSync,
  unlinkSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { teamKey } from '../server/env.js'

const root = fileURLToPath(new URL('../', import.meta.url))
const usage = `Heard Often team database
  node scripts/backup.js [--out NEW.sqlite]
  node scripts/backup.js --verify SNAPSHOT.sqlite [--sha256 HEX]
  node scripts/backup.js --restore SNAPSHOT.sqlite --to NEW_DATA_DIR [--sha256 HEX]

Backups use DATA_DIR/team/sonora.sqlite and default to DATA_DIR/backups.
Keep the original team/encryption.key or HEARDOFTEN_KEY separately. For restores
with encrypted connections, provide it in NEW_DATA_DIR/team or HEARDOFTEN_KEY.
Restores expire sessions, close invites, stop queued AI requests and pause connections, portals and surveys.`

function assertUnused(path) {
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    if (lstatSync(path + suffix, { throwIfNoEntry: false })) {
      throw new Error('Refusing to replace an existing database or sidecar: ' + path + suffix)
    }
  }
}

function openSource(path) {
  if (!statSync(path).isFile()) throw new Error('Expected a SQLite file.')
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    db.exec('PRAGMA busy_timeout=5000; PRAGMA trusted_schema=OFF')
    if (db.prepare('SELECT demo FROM auth_config WHERE id=1').get()?.demo !== 0) {
      throw new Error('Expected a Heard Often team database. Demo databases are separate.')
    }
    if (!db.prepare('SELECT id FROM auth_workspace').get())
      throw new Error('Complete team setup before backing up.')
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

function inspect(db) {
  if (
    db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok' ||
    db.prepare('PRAGMA foreign_key_check').get()
  ) {
    throw new Error('Database integrity check failed.')
  }
  const counts = db
    .prepare(
      `
    SELECT (SELECT count(*) FROM records WHERE kind='feedback') AS feedback,
           (SELECT count(*) FROM records WHERE kind='theme') AS themes,
           (SELECT count(*) FROM auth_users) AS members,
           (SELECT count(*) FROM sources) AS sources,
           (SELECT count(*) FROM sources WHERE secret IS NOT NULL) AS encryptedConnections
  `,
    )
    .get()
  if (!db.prepare("SELECT id FROM auth_users WHERE active=1 AND role='admin'").get()) {
    throw new Error('No active administrator found. Check the snapshot.')
  }
  return counts
}

async function checksum(path) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

// Authenticate the stored connection envelopes using the same format as server/sources.js.
// Only the fresh recovery database is modified. The backup never contains the encryption key.
function prepareRecovery(db, destination) {
  const trackers = db
    .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='delivery_targets'")
    .get()
  const secrets =
    'SELECT id, secret FROM sources WHERE secret IS NOT NULL' +
    (trackers ? ' UNION ALL SELECT id,secret FROM delivery_targets' : '')
  if (db.prepare(secrets).get()) {
    let hex = teamKey()
    if (!hex) {
      const filename = join(dirname(destination), 'encryption.key')
      if (!lstatSync(filename, { throwIfNoEntry: false })) {
        throw new Error('Restore the original encryption.key in the new team directory or supply HEARDOFTEN_KEY.')
      }
      hex = readFileSync(filename, 'utf8').trim()
    }
    if (!/^[a-f0-9]{64}$/i.test(hex))
      throw new Error('The recovery key must contain 64 hexadecimal characters.')
    const key = Buffer.from(hex, 'hex')
    try {
      for (const { id, secret } of db.prepare(secrets).iterate()) {
        const bytes = Buffer.from(secret, 'base64')
        const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12))
        decipher.setAAD(Buffer.from(id))
        decipher.setAuthTag(bytes.subarray(12, 28))
        decipher.update(bytes.subarray(28)).fill(0)
        decipher.final().fill(0)
      }
    } catch {
      throw new Error(
        'The original encryption key could not verify every connection. Check the key and snapshot.',
      )
    } finally {
      key.fill(0)
    }
  }
  db.exec(`BEGIN IMMEDIATE;
    UPDATE auth_sessions SET expires_at=0;
    UPDATE auth_invites SET closed_at=unixepoch()*1000 WHERE closed_at IS NULL;
    UPDATE sources SET enabled=0;`)
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='auth_recovery'").get())
    db.exec('UPDATE auth_recovery SET closed_at=unixepoch()*1000 WHERE closed_at IS NULL')
  if (trackers) db.exec('UPDATE delivery_targets SET enabled=0,version=version+1')
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='ai_policy'").get())
    db.exec(`UPDATE ai_policy SET version=version+1,
      data=json_set(data,'$.mode','local','$.autoTriage',json('false'),'$.allowEditors',json('false'),'$.version',version+1)`)
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='ai_jobs'").get())
    db.exec(`UPDATE ai_jobs SET status='skipped',version=version+1,
      data=json_remove(json_set(data,'$.reason','Restore closed this request.'),'$.entry','$.output')
      WHERE status IN ('pending','approval','processing','failed','review')`)
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='voice_portals'").get())
    db.exec('UPDATE voice_portals SET enabled=0,version=version+1 WHERE enabled=1')
  const paused = db
    .prepare("SELECT space,id FROM records WHERE kind='survey' AND json_extract(data,'$.active')=1")
    .all()
  for (const row of paused) {
    const { n } = db.prepare('UPDATE revisions SET n=n+1 RETURNING n').get()
    db.prepare(
      "UPDATE records SET version=?,data=json_set(data,'$.active',json('false'),'$.version',?) WHERE space=? AND kind='survey' AND id=?",
    ).run(n, n, row.space, row.id)
  }
  db.exec('COMMIT')
}

async function copyDatabase(db, destination, restoring) {
  const folder = dirname(destination)
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  assertUnused(destination)
  // Use a private, exclusively created file. A failed or interrupted copy never
  // appears under the final name. Linking on the same filesystem cannot overwrite.
  const partial = join(folder, '.heardoften-' + randomUUID() + '.partial')
  closeSync(openSync(partial, 'wx', 0o600))
  try {
    await backup(db, partial, { rate: 128 })
    const copy = new DatabaseSync(partial)
    let counts
    try {
      // Publish a standalone database. The app re-enables WAL at startup.
      copy.exec('PRAGMA trusted_schema=OFF; PRAGMA journal_mode=DELETE')
      if (restoring) prepareRecovery(copy, destination)
      counts = inspect(copy)
    } finally {
      copy.close()
    }
    const sha256 = await checksum(partial)
    const bytes = statSync(partial).size
    assertUnused(destination)
    linkSync(partial, destination)
    return { path: destination, sha256, bytes, ...counts }
  } finally {
    unlinkSync(partial)
  }
}

async function main() {
  const string = { type: 'string' }
  const { values: args } = parseArgs({
    options: {
      out: string,
      verify: string,
      restore: string,
      to: string,
      sha256: string,
      help: { type: 'boolean', short: 'h' },
    },
  })
  if (args.help) return console.log(usage)
  if (
    Object.values(args).some((value) => !value.trim()) ||
    (args.verify && args.restore) ||
    (args.out && (args.verify || args.restore)) ||
    Boolean(args.restore) !== Boolean(args.to) ||
    (args.sha256 && (!(args.verify || args.restore) || !/^[a-f0-9]{64}$/i.test(args.sha256)))
  ) {
    throw new Error(usage)
  }
  const dataDir = resolve(process.env.DATA_DIR || join(root, 'data'))
  const input = resolve(args.verify || args.restore || join(dataDir, 'team', 'sonora.sqlite'))
  const operation = args.restore ? 'restore' : args.verify ? 'verify' : 'backup'
  if (operation !== 'backup') {
    for (const suffix of ['-wal', '-shm', '-journal']) {
      if (lstatSync(input + suffix, { throwIfNoEntry: false })) {
        throw new Error('Use a standalone snapshot. Run the online backup command for a live database.')
      }
    }
  }
  const db = openSource(input)
  try {
    const digest = operation === 'backup' ? null : await checksum(input)
    if (args.sha256 && args.sha256.toLowerCase() !== digest) throw new Error('Snapshot checksum mismatch.')
    if (args.verify) {
      console.log(
        JSON.stringify({
          operation,
          path: input,
          sha256: digest,
          bytes: statSync(input).size,
          ...inspect(db),
        }),
      )
      return
    }
    if (args.restore) inspect(db)
    const stamp = new Date().toISOString().replaceAll(':', '-')
    const destination = args.restore
      ? resolve(args.to, 'team', 'sonora.sqlite')
      : resolve(
          args.out ||
            join(dataDir, 'backups', 'heardoften-' + stamp + '-' + randomUUID().slice(0, 8) + '.sqlite'),
        )
    if (!destination.endsWith('.sqlite')) throw new Error('Choose a new output filename ending in .sqlite.')
    const result = await copyDatabase(db, destination, Boolean(args.restore))
    console.log(JSON.stringify({ operation, ...result }))
    if (args.restore) {
      console.error(
        'Recovery copy prepared. Review members and customer links, rotate credentials and resume sources, surveys and the portal selectively.',
      )
    } else {
      console.error('Store this snapshot securely and retain the original encryption key separately.')
    }
  } finally {
    db.close()
  }
}

main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
