import { fail, asObject, uid, now } from './store.js'
import { assessDraft, applyDraft } from './enrichment.js'
import { ingest } from './workflow.js'

const states = [
  'pending',
  'processing',
  'approval',
  'review',
  'applied',
  'failed',
  'skipped',
  'dismissed',
  'completed',
]
const unpack = (row) => row && { ...JSON.parse(row.data), version: row.version, status: row.status }
const system = (workspaceId) => ({ id: 'automation', role: 'admin', workspaceId })
const publicItem = (job) => {
  const { entry, output, requester, approvedBy, ...item } = job
  return item
}

export function createAiQueue(app, store, auth, analyst, { auto = true, demo = false } = {}) {
  const { db } = store
  const { policy } = analyst
  db.exec(`CREATE TABLE IF NOT EXISTS ai_jobs (
    space TEXT NOT NULL, id TEXT PRIMARY KEY, status TEXT NOT NULL, actor TEXT NOT NULL,
    background INTEGER NOT NULL, version INTEGER NOT NULL, data TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS ai_lookup ON ai_jobs(space,status,actor);
    CREATE INDEX IF NOT EXISTS ai_dispatch ON ai_jobs(status);
    UPDATE ai_activity SET status='interrupted',detail='Service restarted during analysis.' WHERE status='started';
    UPDATE ai_jobs SET status='failed',version=version+1,data=json_set(data,'$.reason','Interrupted. Check provider usage before retrying.')
      WHERE status='processing';`)
  const byId = db.prepare('SELECT data,status,version FROM ai_jobs WHERE space=? AND id=?')
  const oldest = db.prepare(
    "SELECT data,status,version FROM ai_jobs WHERE status='pending' ORDER BY rowid LIMIT 1",
  )
  const create = db.prepare('INSERT INTO ai_jobs VALUES(?,?,?,?,?,1,?)')
  const update = db.prepare(
    'UPDATE ai_jobs SET status=?,version=version+1,data=? WHERE id=? AND space=? AND version=?',
  )
  const owners = (space) =>
    new Set(
      auth
        .listMembers(space)
        .filter((m) => m.active)
        .map((m) => m.id),
    )
  let stopped = false,
    working = false,
    timer
  function insert(user, entry, source, status, reason) {
    const at = now()
    const job = {
      id: uid(),
      actor: user.id,
      background: entry.background,
      requester: { id: user.id, role: user.role, workspaceId: user.workspaceId },
      createdAt: at,
      updatedAt: at,
      reason,
      source,
      ids: entry.refs.map((ref) => ref.id),
      purpose: entry.purpose,
      provider: entry.provider.provider,
      model: entry.provider.model,
      confidence: null,
      entry,
    }
    create.run(user.workspaceId, job.id, status, user.id, Number(entry.background), JSON.stringify(job))
    return job.id
  }
  function change(job, status, reason, patch = {}) {
    const saved = { ...job, ...patch, updatedAt: now(), reason }
    // Once dispatched, keep the verified result, never a second copy of the prompt.
    if (['completed', 'applied', 'review', 'skipped', 'dismissed'].includes(status)) {
      delete saved.entry
      delete saved.approvedBy
    }
    if (status === 'dismissed') delete saved.output
    if (!update.run(status, JSON.stringify(saved), job.id, job.requester.workspaceId, job.version).changes)
      fail('This request changed. Refresh AI review.', 409)
    return { ...saved, status, version: job.version + 1 }
  }
  function schedule(delay = 150) {
    if (!auto || stopped || working || timer) return
    timer = setTimeout(async () => {
      timer = null
      try {
        await runOne()
      } catch {
        console.warn('AI queue paused this pass. Check local storage.')
      }
      if (!stopped && oldest.get()) schedule(500)
    }, delay)
    timer.unref()
  }
  // Called inside the same SQLite transaction as the ingest. No external call
  // or lookup of a customer-controlled source label occurs on that path.
  store.queueFeedback = (space, rows) => {
    const p = policy.read(space)
    if (!p.version || !p.autoTriage || p.mode === 'local') return
    let added = 0
    for (const row of rows) {
      if (
        row.archived ||
        row.scoreOnly ||
        row.reviewed ||
        !row.text?.trim() ||
        !p.sources.includes(policy.origin(space, row))
      )
        continue
      insert(
        system(space),
        {
          refs: [{ id: row.id, version: row.version }],
          purpose: 'triage',
          policyVersion: p.version,
          background: true,
          provider: { provider: p.provider, model: p.model },
        },
        row.source,
        'pending',
        'Waiting for automatic triage.',
      )
      added++
    }
    if (added) {
      policy.log(system(space), 'triage', 'queued', 'New written feedback from approved sources.', added)
      schedule()
    }
  }
  function requestEntry(job) {
    const { entry, requester } = job
    const p = policy.read(requester.workspaceId)
    if (
      p.version !== entry.policyVersion ||
      p.provider !== entry.provider.provider ||
      p.model !== entry.provider.model
    )
      fail('The policy changed. Start a new request.', 409)
    if (entry.background) {
      const prepared = analyst.prepare(requester, entry.refs, 'triage', null, true)
      if (entry.input && JSON.stringify(prepared.input) !== JSON.stringify(entry.input))
        fail('The masked input changed. Start a new request.', 409)
      return prepared
    }
    analyst.validate(requester, entry)
    return entry
  }
  function complete(job, output) {
    const { requester } = job
    const space = requester.workspaceId
    if (!output.draft) return change(job, 'completed', 'Analysis is ready.', { output })
    const scope = store.scope(space)
    const current = scope.requireRecord('feedback', output.draft.id, output.draft.version)
    const { eligible, confidence, reason } = assessDraft(current, output.draft)
    const p = policy.read(space)
    if (current.reviewed || current.archived)
      return change(job, 'completed', 'Draft available. Existing review preserved.', { output, confidence })
    if (!job.background || !eligible || confidence < p.threshold) {
      const why = !job.background
        ? 'Check the draft before applying it.'
        : !eligible
          ? reason
          : 'Agreement fell below the policy threshold.'
      change(job, 'review', why, { output, confidence })
      policy.log(requester, 'triage', 'review', 'Draft needs human review.', 1)
      return
    }
    const { fields } = applyDraft(scope, current, output.draft, 'Heard Often automation', true, owners(space))
    const message = fields.length ? 'Updated eligible fields.' : 'Verified. Existing values were kept.'
    policy.log(requester, 'triage', fields.length ? 'applied' : 'completed', message, 1)
    return change(job, fields.length ? 'applied' : 'completed', message, { output, confidence })
  }
  async function runOne() {
    if (working || stopped || analyst.busy()) return false
    let job = unpack(oldest.get())
    if (!job) return false
    working = true
    const user = job.requester
    try {
      const entry = requestEntry(job)
      if (entry.decision === 'approval' && !job.approvedBy) {
        change(job, 'approval', 'Review the masked request before it is sent.', { entry })
        policy.log(user, entry.purpose, 'approval', 'Sensitive content held for review.', job.ids.length)
        return true
      }
      if (
        job.approvedBy &&
        !auth
          .listMembers(user.workspaceId)
          .some((m) => m.id === job.approvedBy && m.active && m.role === 'admin')
      )
        fail('Approval is no longer valid.', 409)
      job = change(job, 'processing', 'Checking feedback.')
      const output = await analyst.execute(user, entry, { approved: !!job.approvedBy })
      if (stopped) return false
      store.transaction(() => complete(job, output))
    } catch (error) {
      if (stopped) return false
      const current = unpack(byId.get(user.workspaceId, job.id))
      if (current?.version === job.version) {
        const stale = error.status === 409 || error.status === 403
        const reason = stale
          ? 'Report, permission or policy changed. No result applied.'
          : error.status === 429
            ? 'Usage limit reached. Check the AI policy and budget before retrying.'
            : 'No verified result. Check provider access and usage before retrying.'
        change(job, stale ? 'skipped' : 'failed', reason, { approvedBy: null })
        policy.log(user, job.purpose, stale ? 'skipped' : 'failed', reason, job.ids.length)
      }
    } finally {
      working = false
    }
    return true
  }
  function lookup(req) {
    const job = unpack(byId.get(req.user.workspaceId, req.params.id))
    if (
      !job ||
      (req.user.role !== 'admin' &&
        job.actor !== req.user.id &&
        !(job.background && job.status !== 'approval'))
    )
      fail('Request unavailable.', 404)
    return job
  }
  function count(user) {
    if (user.role === 'viewer') return 0
    const statuses = user.role === 'admin' ? "'approval','review','failed'" : "'review'"
    return db
      .prepare(
        `SELECT count(*) AS n FROM ai_jobs WHERE space=? AND status IN (${statuses})
      AND (background=1 OR actor=? OR ?=1)`,
      )
      .get(user.workspaceId, user.id, Number(user.role === 'admin')).n
  }
  app.get('/api/ai/policy', auth.requireAdmin, (req, res) => res.json(policy.snapshot(req.user)))
  if (demo)
    app.post('/api/ai/examples', auth.requireAdmin, (req, res) => {
      const p = policy.read(req.user.workspaceId)
      if (
        p.provider !== 'simulator' ||
        !p.autoTriage ||
        !p.sources.includes('manual') ||
        req.body?.version !== p.version
      )
        fail('Enable simulated triage for manual entries and save your policy first.', 409)
      const samples = [
        { text: 'The mobile app crashes every time I open it.', person: 'Rae Demo' },
        {
          text: 'My payroll report is blank. Contact river@example.test to follow up.',
          person: 'River Demo',
        },
      ]
      res.json(
        ingest(store, req.user.workspaceId, samples, {
          manual: true,
          origin: 'manual:' + req.user.id,
          actor: req.user.name,
        }),
      )
    })
  app.put('/api/ai/policy', auth.requireAdmin, (req, res) => {
    const { policy: next, confirmed } = asObject(req.body)
    if (next?.mode !== 'local' && confirmed !== true) fail('Confirm the new AI policy before enabling it.')
    store.transaction(() => {
      policy.save(req.user, next)
      // Neither an already approved payload nor an old suggestion may cross a policy change.
      const result = db
        .prepare(
          `UPDATE ai_jobs SET status='skipped',version=version+1,
        data=json_remove(json_set(data,'$.reason','Superseded by a policy change.','$.updatedAt',?),'$.entry','$.output')
        WHERE space=? AND status IN ('pending','approval','processing','failed','review')`,
        )
        .run(now(), req.user.workspaceId)
      if (result.changes)
        policy.log(
          req.user,
          'policy',
          'skipped',
          'Outstanding requests closed by policy change.',
          result.changes,
        )
    })
    res.json(policy.snapshot(req.user))
  })
  app.post('/api/ai/request', auth.requireEditor, (req, res) => {
    const entry = analyst.submit(req.user, asObject(req.body))
    const { records } = analyst.validate(req.user, entry)
    const source = [...new Set(records.map((r) => r.source))].join(', ')
    const id = insert(req.user, entry, source, 'approval', 'Waiting for administrator approval.')
    policy.log(req.user, entry.purpose, 'approval', 'Approval requested.', entry.refs.length)
    res.json({ id })
  })
  app.get('/api/ai/review', auth.requireEditor, (req, res) => {
    const { workspaceId: space, id } = req.user,
      admin = req.user.role === 'admin'
    const where = admin ? 'space=?' : "space=? AND (actor=? OR (background=1 AND status!='approval'))"
    const args = admin ? [space] : [space, id]
    const counts = Object.fromEntries(states.map((state) => [state, 0]))
    for (const row of db
      .prepare('SELECT status,count(*) AS n FROM ai_jobs WHERE ' + where + ' GROUP BY status')
      .all(...args))
      counts[row.status] = row.n
    const selected = req.query.status
    if (selected && !states.includes(selected)) fail('Unknown AI status.')
    const offset = Number(req.query.offset ?? 0)
    if (!Number.isSafeInteger(offset) || offset < 0) fail('Choose a valid request offset.')
    const items = db
      .prepare(
        `SELECT data,status,version FROM ai_jobs WHERE ${where} ${selected ? 'AND status=?' : ''}
      ORDER BY CASE status WHEN 'approval' THEN 0 WHEN 'review' THEN 1 WHEN 'failed' THEN 2 WHEN 'processing' THEN 3
      WHEN 'pending' THEN 4 ELSE 5 END, rowid DESC LIMIT 25 OFFSET ?`,
      )
      .all(...args, ...(selected ? [selected] : []), offset)
      .map((row) => publicItem(unpack(row)))
    res.json({ admin, demo, mode: policy.read(space).mode, counts, items })
  })
  app.get('/api/ai/review/:id', auth.requireEditor, (req, res) => {
    const job = lookup(req)
    const preview =
      job.status === 'approval' && req.user.role === 'admin'
        ? { input: job.entry.input, reasons: job.entry.reasons }
        : {}
    res.json({ item: publicItem(job), ...preview, ...job.output })
  })
  app.post('/api/ai/review/:id', auth.requireEditor, (req, res) => {
    const { action, version, confirmed } = asObject(req.body)
    const job = lookup(req),
      user = req.user
    if (job.version !== version) fail('This request changed. Refresh AI review.', 409)
    if ((job.status === 'approval' || action === 'approve' || action === 'retry') && user.role !== 'admin')
      fail('Only an administrator can authorize this request.', 403)
    if (confirmed !== true) fail('Confirm this action before proceeding.')
    const saved = store.transaction(() => {
      let next
      if (action === 'approve' && job.status === 'approval') {
        requestEntry(job)
        next = change(job, 'pending', 'Approved. Waiting to send.', { approvedBy: user.id })
      } else if (action === 'apply' && job.status === 'review' && job.output?.draft) {
        const draft = job.output.draft,
          scope = store.scope(user.workspaceId)
        const record = scope.requireRecord('feedback', draft.id, draft.version)
        const { fields } = applyDraft(scope, record, draft, user.name, false, owners(user.workspaceId))
        next = change(
          job,
          fields.length ? 'applied' : 'completed',
          fields.length ? 'Accepted eligible fields.' : 'Existing values were kept.',
        )
      } else if (action === 'dismiss' && ['review', 'approval', 'pending', 'failed'].includes(job.status)) {
        next = change(job, 'dismissed', 'Dismissed by a teammate.')
      } else if (action === 'retry' && job.status === 'failed') {
        const entry = requestEntry(job)
        next = change(
          job,
          entry.decision === 'approval' ? 'approval' : 'pending',
          'Requested another attempt.',
          { approvedBy: null, entry },
        )
      } else fail('This request cannot be changed in its current state.', 409)
      policy.log(user, job.purpose, action, 'Review action recorded.', job.ids.length)
      return next
    })
    schedule()
    res.json({ item: publicItem(saved) })
  })
  schedule()
  return {
    runOne,
    count,
    stop() {
      stopped = true
      clearTimeout(timer)
      analyst.stop()
    },
  }
}
