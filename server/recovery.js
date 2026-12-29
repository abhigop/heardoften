import { randomBytes, createHash } from 'node:crypto'

// Only the local administrator command can issue recovery links. The HTTP
// service accepts a token once and exposes no named-user request endpoint.
export function issueRecovery(db, email, revoke = false) {
  if (db.prepare('SELECT demo FROM auth_config WHERE id=1').get()?.demo !== 0)
    throw Error('Use a configured team database.')
  const user = db
    .prepare('SELECT id FROM auth_users WHERE active=1 AND email=? AND password_hash IS NOT NULL')
    .get(email)
  if (!user) throw Error('No active team account with this email.')
  const now = Date.now()
  if (revoke) {
    db.prepare('UPDATE auth_recovery SET closed_at=? WHERE user_id=? AND closed_at IS NULL').run(now, user.id)
    return { revoked: true }
  }
  const token = randomBytes(32).toString('base64url')
  const expiresAt = now + 30 * 60000
  db.prepare(
    `INSERT INTO auth_recovery(user_id,hash,expires_at,closed_at) VALUES(?,?,?,NULL)
     ON CONFLICT(user_id) DO UPDATE SET hash=excluded.hash,expires_at=excluded.expires_at,closed_at=NULL`,
  ).run(user.id, createHash('sha256').update(token).digest(), expiresAt)
  return { token, expiresAt }
}
