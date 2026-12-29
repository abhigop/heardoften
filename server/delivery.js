import { asObject, clean, fail, oneOf, uid, now } from './store.js'
import { validateConfig } from './providers/catalog.js'
import { jiraCloudId, jiraHeaders } from './providers/service-accounts.js'
import { readJson } from './providers/transport.js'
import { seal, open } from './secrets.js'

// Delivery credentials are intentionally independent from all intake credentials.
function settings(provider, raw) {
  asObject(raw)
  const config = validateConfig(provider, provider === 'jira' ? { ...raw, jql: 'project = VALIDATION' } : raw)
  if (!config.token) fail('Enter a key with issue creation access.')
  if (provider === 'jira') {
    const project = clean(raw.project, 48, true, 'Project key').toUpperCase()
    const type = clean(raw.type, 16, true, 'Issue type ID')
    if (!/^[A-Z][A-Z0-9_]+$/.test(project) || !/^\d+$/.test(type))
      fail('Check the Jira project key and numeric issue type ID.')
    return {
      config: { subdomain: config.subdomain, clientId: config.clientId, token: config.token, project, type },
      label: 'Jira · ' + config.subdomain + '.atlassian.net / ' + project + ' · Type ' + type,
    }
  }
  if (provider === 'github')
    return {
      config: { repository: config.repository, token: config.token },
      label: 'GitHub · ' + config.repository,
    }
  return { config: { teamId: config.teamId, token: config.token }, label: 'Linear · ' + config.teamId }
}
async function prepare(fetch, type, c, title, description) {
  if (type === 'github')
    return {
      url: 'https://api.github.com/repos/' + c.repository + '/issues',
      headers: {
        Authorization: 'Bearer ' + c.token,
        'X-GitHub-Api-Version': '2026-03-10',
        Accept: 'application/vnd.github+json',
      },
      body: { title, body: description },
      link: (data) =>
        Number.isSafeInteger(data?.number) && data.number > 0
          ? 'https://github.com/' + c.repository + '/issues/' + data.number
          : null,
    }
  if (type === 'linear')
    return {
      url: 'https://api.linear.app/graphql',
      headers: { Authorization: c.token },
      body: {
        query:
          'mutation HeardOftenIssue($input: IssueCreateInput!) {issueCreate(input: $input) { success issue { id url } }}',
        variables: { input: { title, description, teamId: c.teamId } },
      },
      link: (data) => {
        const created = data?.data?.issueCreate
        const link = created?.issue?.url
        return !data?.errors?.length &&
          created?.success === true &&
          typeof link === 'string' &&
          /^https:\/\/linear\.app\/[a-z0-9_-]+\/issue\/[a-z0-9_-]+(?:\/[^\s]*)?$/i.test(link) &&
          link.length <= 2048
          ? link
          : null
      },
    }
  const cloud = await jiraCloudId(fetch, c.subdomain)
  const headers = await jiraHeaders(fetch, c)
  return {
    url: 'https://api.atlassian.com/ex/jira/' + cloud + '/rest/api/3/issue',
    headers,
    body: {
      fields: {
        project: { key: c.project },
        issuetype: { id: c.type },
        summary: title,
        description: {
          type: 'doc',
          version: 1,
          content: description
            .split(/\r?\n/)
            .map((line) => ({ type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] })),
        },
      },
    },
    link: (data) =>
      typeof data?.key === 'string' &&
      /^[A-Z][A-Z0-9_]*-\d+$/.test(data.key) &&
      data.key.startsWith(c.project + '-')
        ? 'https://' + c.subdomain + '.atlassian.net/browse/' + data.key
        : null,
  }
}

export function deliveryRoutes(app, store, auth, { key, demo, fetch = globalThis.fetch }) {
  const { db } = store
  db.exec(`CREATE TABLE IF NOT EXISTS delivery_targets(
   id TEXT PRIMARY KEY,space TEXT NOT NULL,provider TEXT NOT NULL,label TEXT NOT NULL,
   enabled INTEGER NOT NULL,editors INTEGER NOT NULL,secret TEXT NOT NULL,version INTEGER NOT NULL,
   UNIQUE(space,label));
  CREATE TABLE IF NOT EXISTS delivery_attempts(
   id TEXT PRIMARY KEY,space TEXT NOT NULL,theme TEXT NOT NULL,target TEXT NOT NULL,at TEXT NOT NULL,actor TEXT NOT NULL,
   state TEXT NOT NULL,url TEXT);
  CREATE UNIQUE INDEX IF NOT EXISTS one_delivery ON delivery_attempts(space,theme) WHERE state IN ('sending','uncertain','created');
  CREATE INDEX IF NOT EXISTS delivered_link ON delivery_attempts(space,url);`)
  const active = new Set()
  const lookup = db.prepare('SELECT * FROM delivery_targets WHERE space=? AND id=?')
  const find = db.prepare(
    "SELECT * FROM delivery_attempts WHERE space=? AND theme=? AND state IN ('sending','uncertain','created')",
  )
  const finish = db.prepare('UPDATE delivery_attempts SET state=?,url=? WHERE id=?')
  const ensureTeam = () => {
    if (demo) fail('Tracker delivery is disabled on the demo server.', 403)
  }
  const publicTarget = ({ secret, space, ...data }) => ({
    ...data,
    enabled: !!data.enabled,
    editors: !!data.editors,
  })
  const available = (user, target) =>
    target.enabled &&
    user.active !== false &&
    (user.role === 'admin' || (user.role === 'editor' && target.editors))
  const targets = (user) =>
    demo
      ? []
      : db
          .prepare('SELECT * FROM delivery_targets WHERE space=? ORDER BY label')
          .all(user.workspaceId)
          .filter((t) => user.role === 'admin' || available(user, t))
          .map(publicTarget)
  app.get('/api/delivery/targets', auth.requireEditor, (req, res) => res.json({ targets: targets(req.user) }))
  app.post('/api/delivery/targets', auth.requireAdmin, (req, res) => {
    ensureTeam()
    const { provider, config, editors, confirmed } = asObject(req.body)
    oneOf(provider, ['github', 'jira', 'linear'], 'tracker')
    oneOf(editors, [false, true], 'editor access')
    if (confirmed !== true) fail('Review the project and access before connecting.')
    const clean = settings(provider, config)
    const id = uid(),
      space = req.user.workspaceId
    if (db.prepare('SELECT 1 FROM delivery_targets WHERE space=? AND label=?').get(space, clean.label))
      fail('This destination already exists. Update its credentials instead.', 409)
    db.prepare('INSERT INTO delivery_targets VALUES(?,?,?,?,1,?,?,1)').run(
      id,
      space,
      provider,
      clean.label,
      +editors,
      seal(key, id, clean.config),
    )
    res.status(201).json({ id })
  })
  app.patch('/api/delivery/targets/:id', auth.requireAdmin, (req, res) => {
    ensureTeam()
    const { enabled, editors, config, version } = asObject(req.body)
    const row = lookup.get(req.user.workspaceId, req.params.id)
    if (!row || version !== row.version) fail('Refresh to see the latest destination.', 409)
    oneOf(enabled, [false, true], 'delivery status')
    oneOf(editors, [false, true], 'editor access')
    let secret = row.secret
    if (config) {
      const next = settings(row.provider, config)
      if (next.label !== row.label) fail('Add a new destination to change the project.')
      secret = seal(key, row.id, next.config)
    }
    db.prepare('UPDATE delivery_targets SET enabled=?,editors=?,secret=?,version=version+1 WHERE id=?').run(
      +enabled,
      +editors,
      secret,
      row.id,
    )
    res.json({ ok: true })
  })
  app.get('/api/delivery/themes/:id', auth.requireEditor, (req, res) => {
    const space = req.user.workspaceId
    store.scope(space).requireRecord('theme', req.params.id)
    const r = find.get(space, req.params.id)
    res.json({
      targets: targets(req.user).filter((t) => t.enabled),
      attempt: r
        ? {
            id: r.id,
            at: r.at,
            state: r.state === 'sending' && !active.has(r.id) ? 'uncertain' : r.state,
            url: r.url,
            destination: lookup.get(space, r.target)?.label,
          }
        : null,
    })
  })
  app.post('/api/delivery/themes/:id/clear', auth.requireAdmin, (req, res) => {
    ensureTeam()
    const space = req.user.workspaceId
    const { attempt, confirmed } = asObject(req.body)
    const r = find.get(space, req.params.id)
    if (confirmed !== true || !r || attempt !== r.id || active.has(r.id) || r.state === 'created')
      fail('This delivery cannot be cleared.', 409)
    store.transaction(() => {
      finish.run('cleared', null, r.id)
      store
        .scope(space)
        .log(
          req.params.id,
          req.user.name,
          'Confirmed no issue was created',
          lookup.get(space, r.target).label,
        )
    })
    res.json({ ok: true })
  })
  app.post('/api/delivery/themes/:id', auth.requireEditor, async (req, res) => {
    ensureTeam()
    const space = req.user.workspaceId,
      s = store.scope(space),
      id = req.params.id
    const body = asObject(req.body)
    if (body.confirmed !== true) fail('Confirm the destination and ticket text before creating an issue.')
    const title = clean(body.title, 180, true, 'Issue title')
    if (/[\r\n]/.test(title)) fail('Use a single line for the ticket title.')
    const text = clean(body.description, 12000, true, 'Issue description')
    const validate = () => {
      const t = s.requireRecord('theme', id, body.version)
      if (t.mergedInto || t.issueUrl || t.version !== body.version)
        fail('Choose an active theme without an issue link.', 409)
      const target = lookup.get(space, clean(body.target, 80, true, 'Destination'))
      const user = auth.listMembers(space).find((u) => u.id === req.user.id)
      if (!target || !user || !available(user, target))
        fail('This destination is unavailable to your account.', 403)
      if (target.version !== body.targetVersion) fail('The destination changed. Review it again.', 409)
      if (find.get(space, id)) fail('A ticket already exists or a previous attempt needs checking.', 409)
      return target
    }
    const row = validate()
    const config = open(key, row.id, row.secret)
    const task = await prepare(fetch, row.provider, config, title, text)
    validate()
    const attempt = uid()
    db.prepare("INSERT INTO delivery_attempts VALUES(?,?,?,?,?,?,'sending',NULL)").run(
      attempt,
      space,
      id,
      row.id,
      now(),
      req.user.id,
    )
    active.add(attempt)
    let link,
      rejected = false
    try {
      // Exactly one issue creation request. A timeout can follow a successful write.
      const response = await fetch(task.url, {
        method: 'POST',
        redirect: 'manual',
        headers: { 'User-Agent': 'HeardOften-Feedback/2.2', 'Content-Type': 'application/json', ...task.headers },
        body: JSON.stringify(task.body),
        signal: AbortSignal.timeout(20000),
      })
      if (response.ok) link = task.link(await readJson(response))
      else {
        rejected = [400, 401, 403, 404, 422, 429].includes(response.status)
        await response.body?.cancel().catch(() => {})
      }
    } catch {
    } finally {
      active.delete(attempt)
    }
    if (!link) {
      finish.run(rejected ? 'rejected' : 'uncertain', null, attempt)
      if (rejected)
        fail('The tracker rejected creation. Check project access, required fields and rate limits.', 422)
      s.log(id, req.user.name, 'Tracker response uncertain', row.label)
      fail('Delivery is uncertain. Check the tracker before attempting another issue.', 502)
    }
    const attached = store.transaction(() => {
      const current = s.requireRecord('theme', id)
      const attach = !current.mergedInto && !current.issueUrl
      if (attach) s.put('theme', { ...current, issueUrl: link, updatedAt: now() })
      finish.run('created', link, attempt)
      s.log(id, req.user.name, 'Created an issue in ' + row.label, link)
      return attach
    })
    res.status(201).json({ url: link, attached })
  })
}
