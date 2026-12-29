import { asObject, fail, oneOf, uid } from './store.js'

const defaultLimits = { monthlyLimit: 500, monthlyBudgetCents: 2500, reserveCents: 5, threshold: 85 }

function number(value, min, max, name) {
  if (!Number.isSafeInteger(value) || value < min || value > max)
    fail(name + ' must be a whole number from ' + min + ' to ' + max + '.')
  return value
}

function literals(entries) {
  if (!Array.isArray(entries) || entries.length > 50) fail('Enter up to 50 phrases to mask.')
  const values = new Map()
  for (const item of entries) {
    if (typeof item !== 'string' || !item.trim() || item.length > 160 || /[\0\r\n]/.test(item))
      fail('Each masked phrase must contain 1 to 160 characters on one line.')
    values.set(item.trim().toLowerCase(), item.trim())
  }
  return [...values.values()]
}

// Mask before excerpt selection. A match can straddle the clipping point. Merge
// overlapping literal matches so overlapping secrets never leave a visible tail.
export function maskLiterals(text, masks = []) {
  if (!masks.length || !text) return text
  const terms = [...masks]
    .sort((a, b) => b.length - a.length)
    .map((s) => s.replace(/[.*+?^$()|[\]\\]/g, '\\$&'))
  const pattern = new RegExp('(?=(' + terms.join('|') + '))', 'giu')
  let out = '',
    end = 0
  for (const match of text.matchAll(pattern)) {
    if (match.index >= end) out += text.slice(end, match.index) + '[hidden]'
    end = Math.max(end, match.index + match[1].length)
  }
  return end ? out + text.slice(end) : text
}

function inspectText(input, records, masks) {
  // Copy only the model payload fields. Metadata, names and account IDs must
  // never hitch a ride on a prompt. The caller already applies built-in masks.
  const result = {
    question: maskLiterals(input.question, masks),
    excerpts: input.excerpts.map(({ id, text }) => ({ id, text: maskLiterals(text, masks) })),
  }
  const text = [result.question, ...result.excerpts.map((e) => e.text)].join('\n')
  const fullText = [text, ...records.map((r) => r.text)].join('\n')
  const reasons = []
  if (/\[(?:name|link|email|handle|number|identifier)\]/i.test(text))
    reasons.push('Personal or identifying information')
  if (/\[hidden\]/i.test(text) || maskLiterals(fullText, masks) !== fullText) reasons.push('Masked phrase')
  if (
    /\[secret\]|\b(?:password|passcode|api[ _-]?key|bearer|token|secret|credentials?|private key)\b/i.test(
      fullText,
    )
  )
    reasons.push('Possible credential')
  if (
    /\b(?:ssn|social security|passport|aadhaar|pan card|iban|bank account|card number|credit card|debit card|cvv|routing number|salary|salaries|payroll|medical|diagnosis|health records?|patient|confidential|under nda)\b/i.test(
      fullText,
    )
  )
    reasons.push('Potentially sensitive information')
  if (
    /[^\s@]@[^\s@]|(?:\+?\d[\d(). -]{5,}\d)/.test(fullText) &&
    !reasons.includes('Personal or identifying information')
  )
    reasons.push('Personal or identifying information')
  return { input: result, sensitive: reasons.length > 0, reasons }
}

// Only pass constant event descriptions here, never provider messages,
// feedback, prompts, source labels, or user-supplied text.
function metadata(value) {
  if (
    typeof value !== 'string' ||
    value.length > 200 ||
    /[\u0000-\u001f@]|https?:|[\w-]{32,}|\d{7,}/i.test(value)
  )
    return ''
  return value
}

export function createPolicy(store, { providers = [], demo = false, clock = () => Date.now() } = {}) {
  const { db } = store
  const configs = providers
    .filter(
      (c) =>
        c &&
        (demo
          ? c.provider === 'simulator'
          : ['mini-codex', 'mini-claude', 'openrouter'].includes(c.provider)),
    )
    .filter((c) => typeof c.model === 'string' && c.model)
    .map(({ provider, model }) => ({ provider, model }))
  db.exec(
    'CREATE TABLE IF NOT EXISTS ai_policy(space TEXT PRIMARY KEY, version INTEGER NOT NULL, data TEXT NOT NULL)',
  )
  db.exec(
    'CREATE TABLE IF NOT EXISTS ai_activity (' +
      'id TEXT PRIMARY KEY, space TEXT NOT NULL, at TEXT NOT NULL, actor TEXT NOT NULL, purpose TEXT NOT NULL, ' +
      'provider TEXT NOT NULL, status TEXT NOT NULL, detail TEXT NOT NULL, count INTEGER NOT NULL, cents INTEGER NOT NULL);' +
      'CREATE INDEX IF NOT EXISTS ai_recent ON ai_activity(space, at DESC);' +
      'CREATE INDEX IF NOT EXISTS ai_spending ON ai_activity(space, at, cents) WHERE cents>0;',
  )
  const hasTable = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?")
  const savedPolicy = db.prepare('SELECT version,data FROM ai_policy WHERE space=?')
  const feedback = db.prepare("SELECT origin FROM records WHERE space=? AND kind='feedback' AND id=?")
  const insert = db.prepare(
    'INSERT INTO ai_activity(id,space,at,actor,purpose,provider,status,detail,count,cents) VALUES (?,?,?,?,?,?,?,?,?,?)',
  )
  const totals = db.prepare(
    'SELECT count(*) AS calls, coalesce(sum(cents),0) AS spentCents FROM ai_activity WHERE space=? AND at>=? AND at<? AND cents>0',
  )
  const now = () => new Date(clock()).toISOString()
  const selected = (policy) => configs.find((c) => policy.provider === c.provider && policy.model === c.model)

  function read(space) {
    const stored = savedPolicy.get(space)
    if (stored) return { ...JSON.parse(stored.data), version: stored.version }
    // Before an admin explicitly adopts a policy, preserve the original
    // admin-only manual flow. Version zero never allows automatic processing.
    return {
      version: 0,
      mode: !demo && configs.length ? 'restricted' : 'local',
      provider: configs[0]?.provider || '',
      model: configs[0]?.model || '',
      allowEditors: false,
      autoTriage: false,
      masks: [],
      sources: [],
      ...defaultLimits,
    }
  }

  function sources(space) {
    const choices = [
      { id: 'manual', label: 'Manual entries' },
      { id: 'csv', label: 'CSV and transcript imports' },
      { id: 'portal', label: 'Customer portal' },
    ]
    if (demo) choices.push({ id: 'sample', label: 'Fictional sample reports' })
    const campaigns = db
      .prepare(
        "SELECT id,json_extract(data,'$.name') AS name FROM records WHERE space=? AND kind='survey' ORDER BY name",
      )
      .all(space)
    for (const survey of campaigns)
      choices.push({ id: 'survey:' + survey.id, label: 'Survey · ' + survey.name })
    // Connector rows are created by server/sources.js after route registration.
    if (hasTable.get('sources')) {
      for (const row of db
        .prepare('SELECT id,name,provider FROM sources WHERE space=? ORDER BY name')
        .all(space))
        choices.push({ id: row.id, label: 'Connection · ' + row.name + ' (' + row.provider + ')' })
    }
    return choices
  }

  function origin(space, record) {
    if (!record || typeof record.id !== 'string') return null
    const row = feedback.get(space, record.id)
    if (!row) return null
    if (row.origin?.startsWith('manual:')) return 'manual'
    return row.origin || (demo ? 'sample' : null)
  }

  function authorize(user, adminOnly = false) {
    if (!user?.workspaceId || !user.id || (user.role !== 'admin' && (adminOnly || user.role !== 'editor')))
      fail('You do not have permission to use this AI feature.', 403)
    if (user.id === 'automation') {
      if (adminOnly || user.role !== 'admin') fail('A workspace administrator is required.', 403)
      return
    }
    // Re-check permission when dispatching queued work, not just at login.
    if (
      hasTable.get('auth_users') &&
      !db
        .prepare('SELECT 1 FROM auth_users WHERE id=? AND workspace_id=? AND active=1 AND role=?')
        .get(user.id, user.workspaceId, user.role)
    )
      fail('Your role changed. Reload the workspace.', 403)
  }

  function recordEvent(user, policy, purpose, status, detail, count, cents = 0, at = now()) {
    const id = uid()
    insert.run(
      id,
      user.workspaceId,
      at,
      user.id,
      metadata(purpose),
      policy.mode === 'local' ? 'local' : policy.provider,
      metadata(status),
      metadata(detail),
      number(count, 0, 1000000, 'Report count'),
      cents,
    )
    return id
  }
  function log(user, purpose, status, detail = '', count = 0) {
    return recordEvent(user, read(user.workspaceId), purpose, status, detail, count)
  }

  function save(user, input) {
    return store.transaction(() => {
      authorize(user, true)
      const space = user.workspaceId
      const old = read(space)
      const draft = asObject(input)
      if (draft.version !== old.version) fail('The AI policy changed. Reload it before saving.', 409)
      const mode = oneOf(draft.mode, ['local', 'automatic', 'restricted'], 'AI mode')
      const local = mode === 'local'
      const data = { ...old, ...draft }
      const config = selected(data)
      if (!local && (!config || !draft.provider || !draft.model))
        fail('Choose a provider and model configured on this server.')
      if (!local && (!Array.isArray(draft.sources) || !draft.sources.length))
        fail('Choose at least one approved source.')
      if (!Array.isArray(data.sources)) fail('Choose the approved sources from this workspace.')
      const available = new Set(sources(space).map((s) => s.id))
      const approved = [...new Set(data.sources)]
      if (approved.some((key) => !available.has(key) && !(local && old.sources.includes(key))))
        fail('Choose the approved sources from this workspace.')
      const budget = number(data.monthlyBudgetCents, 1, 10000000, 'Monthly budget in cents')
      const policy = {
        version: old.version + 1,
        mode,
        provider: config?.provider ?? old.provider,
        model: config?.model ?? old.model,
        allowEditors: !local && oneOf(data.allowEditors, [true, false], 'editor access'),
        autoTriage: !local && oneOf(data.autoTriage, [true, false], 'automatic triage'),
        sources: approved,
        masks: literals(data.masks),
        monthlyLimit: number(data.monthlyLimit, 1, 100000, 'Monthly call limit'),
        monthlyBudgetCents: budget,
        reserveCents: number(data.reserveCents, 1, budget, 'Per-call reserve in cents'),
        threshold: number(data.threshold, 0, 100, 'Confidence threshold'),
      }
      db.prepare(
        'INSERT INTO ai_policy(space,version,data) VALUES (?,?,?) ON CONFLICT(space) DO UPDATE SET version=excluded.version,data=excluded.data',
      ).run(space, policy.version, JSON.stringify(policy))
      recordEvent(user, policy, 'policy', 'saved', 'Policy saved in ' + mode + ' mode.', 0)
      return policy
    })
  }

  function usage(space, policy, at) {
    const month = at.slice(0, 7)
    const first = new Date(month + '-01T00:00:00Z')
    const next = new Date(first)
    next.setUTCMonth(next.getUTCMonth() + 1)
    return {
      month,
      ...totals.get(space, first.toISOString(), next.toISOString()),
      limit: policy.monthlyLimit,
      budgetCents: policy.monthlyBudgetCents,
    }
  }
  function snapshot(user) {
    authorize(user, true)
    const space = user.workspaceId
    const policy = read(space)
    return {
      policy,
      providers: configs.map((c) => ({ ...c })),
      sources: sources(space),
      usage: usage(space, policy, now()),
      activity: db
        .prepare(
          'SELECT id,at,actor,purpose,provider,status,detail,count,cents FROM ai_activity WHERE space=? ORDER BY at DESC,rowid DESC LIMIT 100',
        )
        .all(space),
    }
  }

  function ensure(user, policy, background) {
    authorize(user)
    if (policy.mode === 'local') fail('The workspace AI policy is local only.', 403)
    if (user.role === 'editor' && !policy.allowEditors)
      fail('The workspace AI policy does not allow editors to use a provider.', 403)
    if ((background || user.id === 'automation') && (!policy.version || !policy.autoTriage))
      fail('Automatic AI triage is disabled.', 403)
    const config = selected(policy)
    if (!config) fail('The approved provider or model is unavailable. Check the AI policy.', 403)
    return config
  }
  function inspect(user, records, input, purpose, background = false) {
    const policy = read(user.workspaceId)
    try {
      const config = ensure(user, policy, background)
      if (!Array.isArray(records) || !records.length || records.length !== input?.excerpts?.length)
        fail('Choose the reports to analyze.')
      if (policy.version && records.some((r) => !policy.sources.includes(origin(user.workspaceId, r))))
        fail('The AI policy does not allow one or more selected sources.', 403)
      return { ...inspectText(input, records, policy.masks), policy, config: { ...config } }
    } catch (error) {
      if (error.status === 403)
        recordEvent(user, policy, purpose, 'blocked', error.publicMessage, records?.length || 0)
      throw error
    }
  }

  function begin(user, expected, purpose, count) {
    // All callers share one ledger, even after switching providers. Reserve
    // before releasing the database lock and never retry or refund on failure.
    const result = store.transaction(() => {
      const policy = read(user.workspaceId)
      if (
        policy.version !== expected?.version ||
        expected.provider !== policy.provider ||
        expected.model !== policy.model
      )
        fail('The AI policy changed. Try again with the current settings.', 409)
      ensure(user, policy, user.id === 'automation')
      const at = now()
      const totals = usage(user.workspaceId, policy, at)
      const denial =
        totals.calls >= totals.limit
          ? 'Monthly AI call limit reached.'
          : totals.spentCents + policy.reserveCents > totals.budgetCents
            ? 'Monthly AI budget reached.'
            : ''
      if (denial) {
        recordEvent(user, policy, purpose, 'blocked', denial, count, 0, at)
        return { denial }
      }
      return { id: recordEvent(user, policy, purpose, 'started', '', count, policy.reserveCents, at) }
    })
    // Commit the denial before returning a 429 to the route.
    if (result.denial) fail(result.denial, 429)
    return result.id
  }
  function finish(id, status, detail = '') {
    db.prepare("UPDATE ai_activity SET status=?,detail=? WHERE id=? AND status='started' AND cents>0").run(
      metadata(status),
      metadata(detail),
      id,
    )
  }
  return { read, save, snapshot, origin, inspect, begin, finish, log }
}
