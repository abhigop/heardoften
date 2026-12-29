import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { createApp } from '../server/app.js'

const script = fileURLToPath(new URL('../scripts/backup.js', import.meta.url))
const setupToken = 'test-only-bootstrap-token'
const account = { email: 'admin@unit.example', password: 'private test password' }
const sha = (filename) => createHash('sha256').update(readFileSync(filename)).digest('hex')
const dbPath = (root) => join(root, 'team', 'sonora.sqlite')

function temporary(t) {
  const root = mkdtempSync(join(resolve(tmpdir()), 'heardoften-backup-test-'))
  t.after(() => {
    assert.equal(dirname(root), resolve(tmpdir()))
    assert.ok(basename(root).startsWith('heardoften-backup-test-'))
    rmSync(root, { recursive: true, force: true, maxRetries: 3 })
  })
  mkdirSync(join(root, 'team'))
  return root
}

function cli(root, args, { key = '', error } = {}) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: root,
    windowsHide: true,
    encoding: 'utf8',
    timeout: 20_000,
    env: { ...process.env, DATA_DIR: root, SONORA_KEY: '', HEARDOFTEN_KEY: key },
  })
  if (result.error) throw result.error
  if (key) assert.ok(!(result.stdout + result.stderr).includes(key))
  if (error) {
    assert.equal(result.status, 1)
    assert.match(result.stderr, error)
    return
  }
  assert.equal(result.status, 0, result.stderr)
  return JSON.parse(result.stdout)
}

async function serve(root, key) {
  const workspace = createApp({
    database: dbPath(root),
    setupToken,
    key,
    autoSync: false,
    analystEnv: { SONORA_ANALYST: 'mini-codex' },
    autoAi: false,
    fetch: () => assert.fail('No provider calls are expected during backup or recovery.'),
  })
  const server = workspace.app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  return {
    db: workspace.store.db,
    async call(path, expected, body, cookie, method) {
      const response = await fetch(origin + '/api/' + path, {
        method: method || (body ? 'POST' : 'GET'),
        body: JSON.stringify(body),
        headers: { Origin: origin, 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) },
      })
      const data = await response.json()
      assert.equal(response.status, expected, path + ': ' + (data.error || response.status))
      return { data, cookie: response.headers.get('set-cookie')?.split(';')[0] }
    },
    async close() {
      await new Promise((done) => server.close(done))
      workspace.close()
    },
  }
}

test('live WAL backup captures committed work, verifies the key and restores a separate usable team', async (t) => {
  const root = temporary(t)
  const key = randomBytes(32)
  const live = await serve(root, key)
  const target = join(root, 'recovered team')
  const config = { repository: 'example/quality', token: 'a-synthetic-provider-token' }
  try {
    const { cookie } = await live.call('auth/setup', 200, { ...account, name: 'Kai', setupToken })
    const invite = await live.call(
      'auth/invites',
      200,
      { email: 'teammate@unit.example', role: 'editor' },
      cookie,
    )
    const source = await live.call('sources', 201, { name: 'Issues', provider: 'github', config }, cookie)
    const api = await live.call('sources', 201, { name: 'Surveys', provider: 'api' }, cookie)
    await live.call(
      'surveys',
      201,
      { name: 'Restoring customer access', kind: 'Stars', question: 'How did we do?' },
      cookie,
    )
    const beforePortal = (await live.call('portal', 200, undefined, cookie)).data.portal
    await live.call('portal', 200, { ...beforePortal, enabled: true, reviewed: true }, cookie, 'PATCH')
    const survey = (await live.call('surveys', 200, undefined, cookie)).data.campaigns[0]
    assert.equal(survey.active, true)
    live.db.exec('PRAGMA wal_autocheckpoint=0; PRAGMA wal_checkpoint(TRUNCATE)')
    const { policy } = (await live.call('ai/policy', 200, undefined, cookie)).data
    await live.call(
      'ai/policy',
      200,
      { confirmed: true, policy: { ...policy, mode: 'automatic', autoTriage: true, sources: ['manual'] } },
      cookie,
      'PUT',
    )
    const feedback = await live.call('feedback', 200, { text: 'Can we have weekly task summaries?' }, cookie)
    assert.equal((await live.call('ai/review', 200, undefined, cookie)).data.counts.pending, 1)
    assert.ok(statSync(dbPath(root) + '-wal').size > 0, 'Committed feedback is in WAL')

    // A separate connection should only see committed feedback during an open write.
    live.db.exec("BEGIN IMMEDIATE; UPDATE records SET data=json_set(data,'$.text','pending change')")
    let receipt
    try {
      receipt = cli(root, [])
    } finally {
      live.db.exec('ROLLBACK')
    }
    assert.equal(receipt.operation, 'backup')
    assert.equal(dirname(receipt.path), join(root, 'backups'))
    assert.equal(receipt.feedback, 1)
    assert.equal(receipt.members, 1)
    assert.equal(receipt.sources, 2)
    assert.equal(receipt.encryptedConnections, 1)
    assert.equal(receipt.sha256, sha(receipt.path))
    assert.equal(receipt.bytes, statSync(receipt.path).size)
    if (process.platform !== 'win32') assert.equal(statSync(receipt.path).mode & 0o777, 0o600)
    const snapshot = readFileSync(receipt.path)
    for (const secret of [
      key,
      key.toString('hex'),
      config.token,
      api.data.token,
      account.password,
      invite.data.token,
    ]) {
      assert.equal(snapshot.includes(secret), false)
    }
    const verify = cli(root, ['--verify', receipt.path, '--sha256', receipt.sha256])
    assert.deepEqual(verify, { ...receipt, operation: 'verify' })
    assert.deepEqual(readdirSync(dirname(receipt.path)), [basename(receipt.path)])
    cli(root, ['--verify', receipt.path, '--sha256', '0'.repeat(64)], { error: /checksum mismatch/ })

    const restore = ['--restore', receipt.path, '--to', target, '--sha256', receipt.sha256]
    cli(root, restore, { error: /original encryption.key/ })
    cli(root, restore, { key: randomBytes(32).toString('hex'), error: /could not verify/ })
    assert.equal(existsSync(dbPath(target)), false)
    const alternate = join(root, 'key from manager')
    const envRecovery = cli(root, ['--restore', receipt.path, '--to', alternate], {
      key: key.toString('hex'),
    })
    assert.equal(envRecovery.encryptedConnections, 1)
    assert.equal(existsSync(join(alternate, 'team', 'encryption.key')), false)
    writeFileSync(join(target, 'team', 'encryption.key'), key.toString('hex'), { mode: 0o600 })
    const recovery = cli(root, restore)
    assert.equal(recovery.path, dbPath(target))
    assert.equal(recovery.operation, 'restore')
    assert.equal(recovery.feedback, 1)
    assert.equal(recovery.sha256, sha(dbPath(target)))
    assert.equal(sha(receipt.path), receipt.sha256)
    cli(root, restore, { error: /Refusing to replace/ })
    assert.equal(sha(dbPath(target)), recovery.sha256)

    const recovered = await serve(target, key)
    try {
      await recovered.call('workspace', 401, undefined, cookie)
      await recovered.call('auth/invite-info', 410, { token: invite.data.token })
      const admin = await recovered.call('auth/login', 200, account)
      const workspace = await recovered.call('workspace', 200, undefined, admin.cookie)
      assert.equal(workspace.data.aiMode, 'local')
      assert.equal((await recovered.call('ai/review', 200, undefined, admin.cookie)).data.counts.skipped, 1)
      assert.equal((await live.call('ai/review', 200, undefined, cookie)).data.counts.pending, 1)
      assert.equal(workspace.data.feedback[0].text, feedback.data.text)
      const { data } = await recovered.call('sources', 200, undefined, admin.cookie)
      const oldLink = (await recovered.call('portal', 200, undefined, admin.cookie)).data.portal
      assert.equal(oldLink.enabled, false)
      const campaign = (await recovered.call('surveys', 200, undefined, admin.cookie)).data.campaigns[0]
      assert.equal(campaign.active, false)
      assert.ok(campaign.version > survey.version)
      assert.equal((await live.call('portal', 200, undefined, cookie)).data.portal.enabled, true)
      assert.equal((await live.call('surveys', 200, undefined, cookie)).data.campaigns[0].active, true)
      assert.equal(data.connections.length, 2)
      assert.ok(data.connections.every((row) => !row.enabled))
      // The normal application update path must be able to open the old envelope.
      await recovered.call('sources/' + source.data.id, 200, { config }, admin.cookie, 'PATCH')
      await recovered.call('feedback', 200, { text: 'Independent restored record' }, admin.cookie)
      assert.equal((await live.call('workspace', 200, undefined, cookie)).data.feedback.length, 1)
      assert.ok(
        (await live.call('sources', 200, undefined, cookie)).data.connections.every((row) => row.enabled),
      )
      await live.call('auth/invite-info', 200, { token: invite.data.token })
    } finally {
      await recovered.close()
    }
  } finally {
    await live.close()
  }
})

test('backup and restore refuse collisions and orphaned sidecars without modifying files', async (t) => {
  const root = temporary(t)
  const live = await serve(root, randomBytes(32))
  try {
    await live.call('auth/setup', 200, { ...account, name: 'Kai', setupToken })
    const path = join(root, 'snapshots', 'before update.sqlite')
    const receipt = cli(root, ['--out', path])
    assert.equal(receipt.path, path)
    cli(root, ['--out', path], { error: /Refusing to replace/ })
    cli(root, ['--out', dbPath(root)], { error: /Refusing to replace/ })
    cli(root, ['--restore', path, '--to', root], { error: /Refusing to replace/ })
    const target = join(root, 'another')
    mkdirSync(join(target, 'team'), { recursive: true })
    const sidecar = dbPath(target) + '-wal'
    writeFileSync(sidecar, 'unrelated')
    cli(root, ['--restore', path, '--to', target], { error: /Refusing to replace/ })
    assert.equal(existsSync(dbPath(target)), false)
    assert.equal(readFileSync(sidecar, 'utf8'), 'unrelated')
    assert.equal(sha(path), receipt.sha256)
    assert.equal(cli(root, ['--restore', path, '--to', join(root, 'blank')]).encryptedConnections, 0)
  } finally {
    await live.close()
  }
})

test('missing, demo and invalid inputs are rejected instead of publishing empty backups', (t) => {
  const root = temporary(t)
  cli(root, [], { error: /ENOENT/ })
  assert.equal(existsSync(dbPath(root)), false)
  const db = new DatabaseSync(dbPath(root))
  db.exec('CREATE TABLE auth_config (id INTEGER, demo INTEGER); INSERT INTO auth_config VALUES (1,1)')
  db.close()
  cli(root, [], { error: /Demo databases/ })
  const invalid = join(root, 'broken.sqlite')
  writeFileSync(invalid, 'damaged')
  cli(root, ['--verify', invalid], { error: /not a database/ })
  cli(root, ['--restore', invalid], { error: /NEW_DATA_DIR/ })
  cli(root, ['--restore', invalid, '--to', join(root, 'restored')], { error: /not a database/ })
  assert.equal(existsSync(join(root, 'backups')), false)
  assert.equal(existsSync(join(root, 'restored')), false)
})
