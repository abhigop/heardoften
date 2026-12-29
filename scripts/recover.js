import { DatabaseSync } from 'node:sqlite'
import { existsSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { join, resolve } from 'node:path'
import { issueRecovery } from '../server/recovery.js'

const [email, mode] = process.argv.slice(2)
const usage = 'Run npm run recover -- member@example.com [--revoke] on the Heard Often server.'
let db
try {
  if (!email || !email.includes('@') || (mode && mode !== '--revoke')) throw Error(usage)
  const dir = resolve(process.env.DATA_DIR || fileURLToPath(new URL('../data/', import.meta.url)), 'team')
  const path = join(dir, 'sonora.sqlite')
  if (!existsSync(path)) throw Error('Start the team server and create a workspace first.')
  const origin = process.env.PUBLIC_ORIGIN || 'http://127.0.0.1:' + (process.env.PORT || 47839)
  if (
    new URL(origin).origin !== origin ||
    (!origin.startsWith('https://') && !/^http:\/\/127\.0\.0\.1:\d+$/.test(origin))
  )
    throw Error('Use the same exact PUBLIC_ORIGIN as the team service.')
  db = new DatabaseSync(path)
  db.exec('PRAGMA busy_timeout=5000;BEGIN IMMEDIATE')
  const { token, expiresAt } = issueRecovery(db, email.trim().toLowerCase(), mode === '--revoke')
  if (token) {
    const file = join(dir, 'reset-' + randomUUID() + '.txt')
    writeFileSync(file, origin + '/#/reset/' + token + '\n', { mode: 0o600, flag: 'wx' })
    db.exec('COMMIT')
    console.log('Verify the account owner before privately sharing the single-use link in ' + file)
    console.log(
      'Expires ' +
        new Date(expiresAt).toISOString() +
        '. It replaces any previous recovery link for the account.',
    )
  } else {
    db.exec('COMMIT')
    console.log('Any outstanding recovery link for this account has been revoked.')
  }
} catch (e) {
  if (db?.isTransaction) db.exec('ROLLBACK')
  console.error(e.message)
  process.exitCode = 1
} finally {
  db?.close()
}
