import { loadDatabase } from './database.js'
import { openStore } from '../../server/store.js'
import { routes, seedWorkspace } from '../../server/workflow.js'
import { demoDecisions } from '../../server/examples.js'
import { accountRoutes } from '../../server/accounts.js'
import { briefRoutes } from '../../server/briefs.js'
import { research } from '../../server/analyst.js'

const space = 'w1'
const members = [
  ['u1', 'Ava Patel', 'ava@orbit.example', 'admin'],
  ['u2', 'James Wilson', 'james@orbit.example', 'editor'],
  ['u3', 'Mia Chen', 'mia@orbit.example', 'editor'],
  ['u4', 'Noah Williams', 'noah@orbit.example', 'viewer'],
].map(([id, name, email, role]) => ({ id, name, email, role, workspaceId: space }))
const user = members[0]
const handlers = []

// Adapt only the selected local handlers. No HTTP, sessions, cookies, server
// credentials, connector implementations or fallback to the team API.
function register(method) {
  return (path, _guard, handle) => {
    const keys = []
    const pattern = path.replace(/^\/api/, '').replace(/:(\w+)/g, (_, key) => {
      keys.push(key)
      return '([^/]+)'
    })
    handlers.push({ method, keys, pattern: new RegExp('^' + pattern + '$'), handle })
  }
}

export async function initialize() {
  await loadDatabase()
  const store = openStore(':memory:')
  store.db.exec('CREATE TABLE auth_users (id TEXT, workspace_id TEXT, active INTEGER)')
  for (const member of members) store.db.prepare('INSERT INTO auth_users VALUES(?,?,1)').run(member.id, space)
  seedWorkspace(store, space)
  demoDecisions(store, space)
  const app = { get: register('GET'), post: register('POST'), patch: register('PATCH') }
  const auth = { demoWorkspaceId: space, listMembers: () => members }
  routes(app, store, auth)
  accountRoutes(app, store, auth, { demo: true })
  briefRoutes(app, store, auth)
  app.get('/api/auth/me', null, (_req, res) => {
    res.json({ user, workspace: { id: space, name: 'Orbit' }, demo: true, demoUsers: members })
  })
  app.get('/api/sources', null, (_req, res) => res.json({ connections: [] }))
  app.post('/api/analyst/research', null, async (req, res) => {
    res.json(await research(store.scope(space), user, req.body, null, Date.now()))
  })
}

export async function api(url, body, method) {
  const [path, search] = url.split('?')
  for (const route of handlers) {
    if (route.method !== method) continue
    const match = route.pattern.exec(path)
    if (!match) continue
    const params = Object.fromEntries(route.keys.map((key, i) => [key, decodeURIComponent(match[i + 1])]))
    const query = Object.fromEntries(new URLSearchParams(search))
    const req = {
      user,
      params,
      query,
      body: body === undefined ? undefined : JSON.parse(JSON.stringify(body)),
    }
    let data,
      status = 200
    await route.handle(req, {
      status(code) {
        status = code
        return this
      },
      json(value) {
        data = structuredClone(value)
      },
    })
    if (status >= 400)
      throw Object.assign(Error(data?.error || 'Could not complete that action.'), { status })
    return data
  }
  throw Error('This feature needs a team server. No data was sent.')
}
