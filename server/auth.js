import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const derive = promisify(scrypt)
const HOUR = 60 * 60 * 1000
const SESSION_AGE = 7 * 24 * HOUR
const IDLE_AGE = 24 * HOUR
const INVITE_AGE = 72 * HOUR
const ROLES = ['admin', 'editor', 'viewer']
const DEMO_MEMBERS = [
  ['u1', 'Ava Patel', 'ava@orbit.example', 'admin'],
  ['u2', 'James Wilson', 'james@orbit.example', 'editor'],
  ['u3', 'Mia Chen', 'mia@orbit.example', 'editor'],
  ['u4', 'Noah Williams', 'noah@orbit.example', 'viewer'],
]
const USER_COLUMNS = 'id, name, email, role, workspace_id AS workspaceId'
const newToken = () => randomBytes(32).toString('base64url')
const digest = (value) => createHash('sha256').update(value).digest()
const validToken = (value) => typeof value === 'string' && /^[a-zA-Z0-9_-]{43}$/.test(value)
const validRole = (role) => ROLES.includes(role)
const validPassword = (value) =>
  typeof value === 'string' &&
  value.length <= 512 &&
  value.trim() !== '' &&
  [...value].length >= 12 &&
  [...value].length <= 256
const validEmail = (value) => value.length <= 254 && /^[^\s@<>]+@[^\s@<>.]+(?:\.[^\s@<>.]+)+$/.test(value)
const clean = (value) =>
  typeof value === 'string' && !/[\u0000-\u001f\u007f]/.test(value) ? value.trim() : ''
const personName = (value) => (typeof value === 'string' && value.length <= 100 ? clean(value) : '')
const reject = (res, status, error) => res.status(status).json({ error })
const unavailableInvite = (res) => reject(res, 410, 'Invite invalid or expired. Ask an admin for a new link.')
const passwordGuide = 'Use a password between 12 and 256 characters.'

// The slow hash also runs for unknown email addresses and disabled accounts.
const dummySalt = randomBytes(16)
const kdf = (password, salt) => derive(password, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 48 * 1024 * 1024 })
async function passwordHash(password) {
  const salt = randomBytes(16)
  const key = await kdf(password, salt)
  return `scrypt-v1$${salt.toString('base64url')}$${key.toString('base64url')}`
}
async function matches(password, encoded) {
  const [version, salt, hash] = (encoded || '').split('$')
  const key = await kdf(password, salt ? Buffer.from(salt, 'base64url') : dummySalt)
  return version === 'scrypt-v1' && validToken(hash) && timingSafeEqual(key, Buffer.from(hash, 'base64url'))
}

function initialize(db, demo) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS auth_config (
      id INTEGER PRIMARY KEY CHECK(id=1), demo INTEGER NOT NULL, cookie_id TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS auth_workspace (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, singleton INTEGER UNIQUE NOT NULL DEFAULT 1 CHECK(singleton=1)
    );
    CREATE TABLE IF NOT EXISTS auth_users (
      id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES auth_workspace(id),
      name TEXT NOT NULL, email TEXT NOT NULL COLLATE NOCASE UNIQUE,
      role TEXT NOT NULL CHECK(role IN ('admin','editor','viewer')),
      password_hash TEXT, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1))
    );
    CREATE TABLE IF NOT EXISTS auth_sessions (
      hash BLOB PRIMARY KEY, user_id TEXT NOT NULL REFERENCES auth_users(id),
      touched_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS auth_sessions_by_user ON auth_sessions(user_id);
    CREATE TABLE IF NOT EXISTS auth_recovery(
      user_id TEXT PRIMARY KEY REFERENCES auth_users(id),hash BLOB NOT NULL UNIQUE,expires_at INTEGER NOT NULL,closed_at INTEGER);
    CREATE TABLE IF NOT EXISTS auth_invites (
      id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES auth_workspace(id),
      email TEXT NOT NULL COLLATE NOCASE, role TEXT NOT NULL CHECK(role IN ('admin','editor','viewer')),
      issuer TEXT NOT NULL REFERENCES auth_users(id), hash BLOB UNIQUE NOT NULL,
      expires_at INTEGER NOT NULL, closed_at INTEGER
    );
    CREATE UNIQUE INDEX IF NOT EXISTS auth_invites_by_email ON auth_invites(email) WHERE closed_at IS NULL;
  `)
  db.prepare('INSERT OR IGNORE INTO auth_config VALUES (1, ?, ?)').run(
    Number(demo),
    randomBytes(8).toString('hex'),
  )
  const cfg = db.prepare('SELECT * FROM auth_config').get()
  if (cfg.demo !== Number(demo)) throw new Error('Demo and team mode must use different databases.')
  if (demo && !db.prepare('SELECT id FROM auth_workspace').get()) {
    db.prepare('INSERT INTO auth_workspace (id, name) VALUES (?, ?)').run('w1', 'Orbit')
    const insert = db.prepare(
      "INSERT INTO auth_users (id, workspace_id, name, email, role) VALUES (?, 'w1', ?, ?, ?)",
    )
    for (const row of DEMO_MEMBERS) insert.run(...row)
  }
  return cfg.cookie_id
}

/** Register auth before protected routes. The host server must restrict origins and bind demo to loopback. */
export function createAuth(app, db, { demo = false, secureCookies = !demo, setupToken } = {}) {
  // Transactions are synchronous. Re-check authority after each asynchronous password hash.
  function atomic(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      db.exec('COMMIT')
      return result
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  }
  const cookieId = atomic(() => initialize(db, demo))
  const cookie = (secureCookies ? '__Host-' : '') + 'sonora_' + cookieId
  const options = {
    httpOnly: true,
    sameSite: 'strict',
    secure: secureCookies,
    path: '/',
    maxAge: SESSION_AGE,
  }
  const workspaceQuery = db.prepare('SELECT id, name FROM auth_workspace')
  const byIdQuery = db.prepare(`SELECT ${USER_COLUMNS} FROM auth_users WHERE id=? AND active=1`)
  const credentialQuery = db.prepare('SELECT id, active, password_hash FROM auth_users WHERE email=?')
  const memberQuery = db.prepare(`
    SELECT ${USER_COLUMNS}, active FROM auth_users WHERE workspace_id=? ORDER BY name COLLATE NOCASE
  `)
  const sessionQuery = db.prepare(`
    SELECT ${USER_COLUMNS}, touched_at FROM auth_sessions JOIN auth_users ON user_id=id
    WHERE hash=? AND expires_at>? AND touched_at>? AND active=1
  `)
  const touch = db.prepare('UPDATE auth_sessions SET touched_at=? WHERE hash=?')
  const workspace = () => workspaceQuery.get()
  const byId = (id) => byIdQuery.get(id)
  const credentials = (email) => credentialQuery.get(email)
  const listMembers = (workspaceId) =>
    memberQuery.all(workspaceId).map((row) => ({ ...row, active: !!row.active }))
  const cookieValue = (req) =>
    (req.headers.cookie || '')
      .split(/;\s*/)
      .find((pair) => pair.startsWith(cookie + '='))
      ?.slice(cookie.length + 1)
  function state(user) {
    const team = workspace()
    return {
      user: user || null,
      workspace: user || demo ? team : null,
      needsSetup: !team,
      demo,
      demoUsers: demo ? DEMO_MEMBERS.map(([id]) => byId(id)).filter(Boolean) : [],
    }
  }
  function currentUser(req) {
    const token = cookieValue(req)
    if (!validToken(token)) return null
    const hash = digest(token)
    const now = Date.now()
    const session = sessionQuery.get(hash, now, now - IDLE_AGE)
    if (!session) return null
    const { touched_at, ...user } = session
    if (now - touched_at > 5 * 60 * 1000) touch.run(now, hash)
    return user
  }
  function endSession(req) {
    const token = cookieValue(req)
    if (validToken(token)) db.prepare('DELETE FROM auth_sessions WHERE hash=?').run(digest(token))
  }
  function signIn(req, res, user) {
    const now = Date.now()
    const token = newToken()
    atomic(() => {
      endSession(req)
      db.prepare('DELETE FROM auth_sessions WHERE expires_at<=? OR touched_at<=?').run(now, now - IDLE_AGE)
      db.prepare('INSERT INTO auth_sessions VALUES (?,?,?,?)').run(
        digest(token),
        user.id,
        now,
        now + SESSION_AGE,
      )
    })
    res.cookie(cookie, token, options).json(state(user))
  }
  const guard = (roles) => (req, res, next) => {
    const user = currentUser(req)
    if (!user) return reject(res, 401, 'Sign in to continue.')
    if (!roles.includes(user.role)) return reject(res, 403, 'Your role does not allow this action.')
    req.user = user
    next()
  }
  const requireUser = guard(ROLES)
  const requireEditor = guard(['admin', 'editor'])
  const requireAdmin = guard(['admin'])

  // Bound the size of the in-memory limiter and the number of simultaneous scrypt jobs.
  const windows = new Map()
  function limited(res, key, max, ttl = 60_000) {
    const now = Date.now()
    if (windows.size >= 20_000) {
      for (const [k, v] of windows) if (v.until <= now) windows.delete(k)
      if (windows.size >= 20_000) windows.delete(windows.keys().next().value)
    }
    let counter = windows.get(key)
    if (!counter || now >= counter.until) {
      counter = { count: 0, until: now + ttl }
      windows.set(key, counter)
    }
    if (++counter.count <= max) return false
    res.set('Retry-After', String(Math.ceil((counter.until - now) / 1000)))
    reject(res, 429, 'Too many attempts. Try again later.')
    return true
  }
  let busy = 0
  const withHash = (fn) => async (req, res) => {
    if (limited(res, 'auth:' + req.ip, 40)) return
    if (busy >= 4) return reject(res.set('Retry-After', '2'), 429, 'Please try again in a few seconds.')
    busy++
    try {
      await fn(req, res)
    } finally {
      busy--
    }
  }

  app.use('/api/auth', (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (req.get('Sec-Fetch-Site') === 'cross-site') return reject(res, 403, 'Use the workspace origin.')
    if (req.body == null) req.body = {}
    next()
  })
  app.get('/api/auth/me', (req, res) => {
    const firstVisit = demo && cookieValue(req) === undefined && byId('u1')
    if (firstVisit) {
      if (limited(res, 'demo:' + req.ip, 60)) return
      return signIn(req, res, firstVisit)
    }
    res.json(state(currentUser(req)))
  })
  app.post('/api/auth/demo', (req, res) => {
    if (!demo) return reject(res, 404, 'Demo access is disabled.')
    if (limited(res, 'demo:' + req.ip, 60)) return
    const user = DEMO_MEMBERS.some(([id]) => id === req.body.id) && byId(req.body.id)
    if (!user) return reject(res, 403, 'That sample account is unavailable.')
    signIn(req, res, user)
  })
  app.post('/api/auth/logout', (req, res) => {
    endSession(req)
    // Retain a signed-out marker so loading /me after logout never promotes a sample viewer.
    if (demo) res.cookie(cookie, 'signed-out', options)
    else res.clearCookie(cookie, { ...options, maxAge: undefined })
    res.json(state(null))
  })
  app.post(
    '/api/auth/setup',
    withHash(async (req, res) => {
      if (workspace()) return reject(res, 409, 'This workspace is already configured.')
      if (typeof setupToken !== 'string' || setupToken.trim().length < 16) {
        return reject(res, 503, 'The server needs a setup token of at least 16 characters.')
      }
      if (limited(res, 'setup:' + req.ip, 8)) return
      const data = req.body
      if (
        typeof data.setupToken !== 'string' ||
        !timingSafeEqual(digest(data.setupToken), digest(setupToken))
      ) {
        return reject(res, 403, 'Invalid setup token.')
      }
      const email = clean(data.email).toLowerCase()
      const name = personName(data.name)
      const workspaceName = data.workspaceName == null ? 'My team' : personName(data.workspaceName)
      if (!name || !workspaceName || !validEmail(email))
        return reject(res, 400, 'Enter a name, valid email and workspace name.')
      if (!validPassword(data.password)) return reject(res, 400, passwordGuide)
      const hash = await passwordHash(data.password)
      const user = atomic(() => {
        if (workspace()) return null
        const id = randomUUID(),
          workspaceId = randomUUID()
        db.prepare('INSERT INTO auth_workspace (id, name) VALUES (?,?)').run(workspaceId, workspaceName)
        db.prepare(
          `INSERT INTO auth_users (id, workspace_id, name, email, role, password_hash) VALUES (?,?,?,?,'admin',?)`,
        ).run(id, workspaceId, name, email, hash)
        return byId(id)
      })
      if (!user) return reject(res, 409, 'This workspace is already configured.')
      signIn(req, res, user)
    }),
  )
  app.post(
    '/api/auth/login',
    withHash(async (req, res) => {
      const email = clean(req.body.email).toLowerCase()
      const { password } = req.body
      const invalid = () => reject(res, 401, 'Invalid email or password.')
      if (!validEmail(email) || typeof password !== 'string' || password.length > 512) return invalid()
      const key = 'login:' + digest(email).toString('hex')
      if (limited(res, key, 8, 10 * 60_000)) return
      const record = credentials(email)
      const match = await matches(password, record?.password_hash)
      if (!match || !record.active || credentials(email)?.password_hash !== record.password_hash)
        return invalid()
      const user = byId(record.id)
      if (!user) return invalid()
      windows.delete(key)
      signIn(req, res, user)
    }),
  )
  app.post(
    '/api/auth/password',
    requireUser,
    withHash(async (req, res) => {
      const { currentPassword, newPassword } = req.body
      const { id, email } = req.user
      const oldHash = credentials(email).password_hash
      if (!oldHash) return reject(res, 400, 'Sample accounts use demo access and have no password.')
      if (!validPassword(newPassword)) return reject(res, 400, passwordGuide)
      if (limited(res, 'change:' + id, 8, 10 * 60_000)) return
      if (
        typeof currentPassword !== 'string' ||
        currentPassword.length > 512 ||
        !(await matches(currentPassword, oldHash))
      ) {
        return reject(res, 400, 'Current password is incorrect.')
      }
      if (newPassword === currentPassword) return reject(res, 400, 'Choose a different password.')
      const hash = await passwordHash(newPassword)
      const user = atomic(() => {
        if (currentUser(req)?.id !== id || credentials(email).password_hash !== oldHash) return null
        db.prepare('UPDATE auth_users SET password_hash=? WHERE id=?').run(hash, id)
        db.prepare('UPDATE auth_recovery SET closed_at=? WHERE user_id=?').run(Date.now(), id)
        db.prepare('DELETE FROM auth_sessions WHERE user_id=?').run(id)
        return byId(id)
      })
      if (!user) return reject(res, 401, 'Your session has changed. Sign in again.')
      windows.delete('change:' + id)
      windows.delete('login:' + digest(email).toString('hex'))
      signIn(req, res, user)
    }),
  )

  const recovery =
    db.prepare(`SELECT u.id,u.email,u.password_hash FROM auth_users u JOIN auth_recovery r ON r.user_id=u.id
      WHERE u.active=1 AND r.hash=? AND r.expires_at>? AND r.closed_at IS NULL`)
  app.post(
    '/api/auth/reset',
    withHash(async (req, res) => {
      const { token, password } = req.body
      const invalid = () =>
        reject(res, 410, 'This link is invalid or expired. Ask your server administrator for a new one.')
      if (demo || !validToken(token)) return invalid()
      if (!validPassword(password)) return reject(res, 400, passwordGuide)
      const recover = () => recovery.get(digest(token), Date.now())
      const entry = recover()
      if (!entry) return invalid()
      if (limited(res, 'reset:' + entry.id, 6, 10 * 60000)) return
      if (await matches(password, entry.password_hash))
        return reject(res, 400, 'Choose a different password.')
      const hash = await passwordHash(password)
      const updated = atomic(() => {
        const latest = recover()
        if (!latest || entry.id !== latest.id || entry.password_hash !== latest.password_hash) return false
        db.prepare('UPDATE auth_users SET password_hash=? WHERE id=?').run(hash, entry.id)
        db.prepare('UPDATE auth_recovery SET closed_at=? WHERE user_id=?').run(Date.now(), entry.id)
        db.prepare('DELETE FROM auth_sessions WHERE user_id=?').run(entry.id)
        db.prepare('UPDATE auth_invites SET closed_at=? WHERE issuer=? AND closed_at IS NULL').run(
          Date.now(),
          entry.id,
        )
        return true
      })
      if (!updated) return invalid()
      windows.delete('login:' + digest(entry.email).toString('hex'))
      res.json({ ok: true })
    }),
  )

  const inviteSummary = ({ id, email, role, expires_at }) => ({
    id,
    email,
    role,
    expiresAt: new Date(expires_at).toISOString(),
  })
  const pending = (token) =>
    validToken(token) &&
    db
      .prepare(
        `
    SELECT * FROM auth_invites WHERE hash=? AND closed_at IS NULL AND expires_at>?
  `,
      )
      .get(digest(token), Date.now())
  app.get('/api/auth/members', requireUser, (req, res) => {
    const { role, workspaceId } = req.user
    const invites =
      role === 'admin'
        ? db
            .prepare(
              `
      SELECT * FROM auth_invites WHERE workspace_id=? AND closed_at IS NULL AND expires_at>? ORDER BY expires_at DESC
    `,
            )
            .all(workspaceId, Date.now())
            .map(inviteSummary)
        : []
    res.json({ members: listMembers(workspaceId), invites })
  })
  app.patch('/api/auth/members/:id', requireAdmin, (req, res) => {
    const { id } = req.params
    const { role, active } = req.body
    if (req.user.id === id) return reject(res, 400, 'You cannot change your own role or access.')
    if (
      (role === undefined && active === undefined) ||
      (role !== undefined && !validRole(role)) ||
      (active !== undefined && typeof active !== 'boolean')
    )
      return reject(res, 400, 'Choose a valid role or access setting.')
    const member = atomic(() => {
      const existing = db
        .prepare(`SELECT ${USER_COLUMNS}, active FROM auth_users WHERE id=? AND workspace_id=?`)
        .get(id, req.user.workspaceId)
      if (!existing) return null
      const updated = { ...existing, role: role ?? existing.role, active: active ?? !!existing.active }
      db.prepare('UPDATE auth_users SET role=?, active=? WHERE id=?').run(
        updated.role,
        Number(updated.active),
        id,
      )
      if (!updated.active || updated.role !== existing.role) {
        db.prepare('UPDATE auth_recovery SET closed_at=? WHERE user_id=?').run(Date.now(), id)
        db.prepare('DELETE FROM auth_sessions WHERE user_id=?').run(id)
        db.prepare('UPDATE auth_invites SET closed_at=? WHERE issuer=? AND closed_at IS NULL').run(
          Date.now(),
          id,
        )
      }
      return updated
    })
    if (!member) return reject(res, 404, 'Member not found.')
    res.json({ member })
  })
  app.post('/api/auth/invites', requireAdmin, (req, res) => {
    const email = clean(req.body.email).toLowerCase()
    const { role } = req.body
    if (!validEmail(email) || !validRole(role)) return reject(res, 400, 'Enter a valid email and role.')
    if (limited(res, 'issue:' + req.user.id, 30)) return
    if (credentials(email)) return reject(res, 409, 'This email already belongs to a member.')
    const token = newToken(),
      id = randomUUID(),
      expires = Date.now() + INVITE_AGE
    atomic(() => {
      db.prepare('UPDATE auth_invites SET closed_at=? WHERE email=? AND closed_at IS NULL').run(
        Date.now(),
        email,
      )
      db.prepare(
        `INSERT INTO auth_invites (id, workspace_id, email, role, issuer, hash, expires_at)
        VALUES (?,?,?,?,?,?,?)`,
      ).run(id, req.user.workspaceId, email, role, req.user.id, digest(token), expires)
    })
    res.json({
      invite: inviteSummary({ id, email, role, expires_at: expires }),
      token,
      path: '#/invite/' + token,
    })
  })
  app.post('/api/auth/invites/:id/revoke', requireAdmin, (req, res) => {
    const result = db
      .prepare(
        `
      UPDATE auth_invites SET closed_at=? WHERE id=? AND workspace_id=? AND closed_at IS NULL
    `,
      )
      .run(Date.now(), req.params.id, req.user.workspaceId)
    if (!result.changes) return reject(res, 404, 'Invite no longer active.')
    res.json({ ok: true })
  })
  app.post('/api/auth/invite-info', (req, res) => {
    if (limited(res, 'preview:' + req.ip, 60)) return
    const invite = pending(req.body.token)
    if (!invite) return unavailableInvite(res)
    res.json({ ...inviteSummary(invite), workspaceName: workspace().name })
  })
  app.post(
    '/api/auth/accept',
    withHash(async (req, res) => {
      const { token, password } = req.body
      const name = personName(req.body.name)
      if (!pending(token)) return unavailableInvite(res)
      if (!name) return reject(res, 400, 'Enter your name.')
      if (!validPassword(password)) return reject(res, 400, passwordGuide)
      const hash = await passwordHash(password)
      const user = atomic(() => {
        const invite = pending(token)
        if (!invite || credentials(invite.email)) return null
        const id = randomUUID()
        db.prepare('UPDATE auth_invites SET closed_at=? WHERE id=?').run(Date.now(), invite.id)
        db.prepare(
          `INSERT INTO auth_users (id, workspace_id, name, email, role, password_hash)
        VALUES (?,?,?,?,?,?)`,
        ).run(id, invite.workspace_id, name, invite.email, invite.role, hash)
        return byId(id)
      })
      if (!user) return unavailableInvite(res)
      signIn(req, res, user)
    }),
  )

  return { requireUser, requireAdmin, requireEditor, listMembers, demoWorkspaceId: 'w1' }
}
