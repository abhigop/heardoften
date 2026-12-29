import express from 'express'
import compression from 'compression'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { createAuth } from './auth.js'
import { openStore } from './store.js'
import { routes, seedWorkspace } from './workflow.js'
import { analystRoutes } from './analyst.js'
import { createAiQueue } from './ai-queue.js'
import { surveyRoutes } from './surveys.js'
import { portalRoutes } from './portal.js'
import { briefRoutes } from './briefs.js'
import { accountRoutes } from './accounts.js'
import { demoDecisions } from './examples.js'
import { deliveryRoutes } from './delivery.js'
import { sources } from './sources.js'

export function createApp({
  database = ':memory:',
  demo = false,
  publicOrigin,
  secureCookies = false,
  setupToken,
  key = randomBytes(32),
  fetch,
  autoSync = true,
  autoAi = true,
  semantic = null,
  analystEnv = process.env,
  loadMini,
} = {}) {
  const app = express()
  const store = openStore(database)
  app.disable('x-powered-by')
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy':
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY',
      'Cross-Origin-Resource-Policy':
        ['/heardoften-widget.js', '/sonora-widget.js'].includes(req.path) && req.method === 'GET'
          ? 'cross-origin'
          : 'same-origin',
      'Cache-Control': 'no-store',
    })
    const host = req.get('Host') || ''
    const origin = req.get('Origin')
    const allowed = publicOrigin
      ? new URL(publicOrigin).host === host
      : /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(host)
    if (!allowed) return res.status(403).json({ error: 'Use the configured workspace host.' })
    if (!['GET', 'HEAD'].includes(req.method)) {
      if (
        (origin && origin !== (publicOrigin || 'http://' + host)) ||
        req.get('Sec-Fetch-Site') === 'cross-site'
      )
        return res.status(403).json({ error: 'Use the workspace origin.' })
      if (!req.is('application/json'))
        return res.status(415).json({ error: 'Send JSON with Content-Type application/json.' })
    }
    next()
  })
  app.use(compression({ threshold: 1500 }))
  app.use(express.json({ limit: '3mb' }))
  // The app identifier is part of the monitoring contract for existing installations.
  app.get('/api/health', (_, res) => res.json({ ok: true, app: 'sonora', product: 'Heard Often', demo }))
  const auth = createAuth(app, store.db, { demo, secureCookies, setupToken })
  if (demo) {
    seedWorkspace(store, auth.demoWorkspaceId)
    demoDecisions(store, auth.demoWorkspaceId)
  }
  briefRoutes(app, store, auth)
  accountRoutes(app, store, auth, { demo })
  surveyRoutes(app, store, auth, { demo })
  portalRoutes(app, store, auth, { demo })
  const analyst = analystRoutes(app, store, auth, { semantic, demo, env: analystEnv, loadMini, fetch })
  const ai = createAiQueue(app, store, auth, analyst, { auto: autoAi, demo })
  routes(app, store, auth, semantic, (user) => ({ ...analyst.access(user), aiCount: ai.count(user) }))
  deliveryRoutes(app, store, auth, { key, demo, fetch })
  const sync = sources(app, store, auth, { key, fetch, autoSync })
  app.use('/api', (_, res) => res.status(404).json({ error: 'Endpoint not found.' }))
  // Existing customer embeds and cached pages must keep working after an upgrade.
  app.get(['/sonora-widget.js', '/sonora.svg'], (req, res, next) => {
    req.url = req.url.replace('/sonora', '/heardoften')
    next()
  })
  app.use(
    express.static(fileURLToPath(new URL('../dist/', import.meta.url)), {
      index: 'index.html',
      dotfiles: 'deny',
    }),
  )
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err)
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON.' })
    if (err.type === 'entity.too.large')
      return res.status(413).json({ error: 'Payload too large. Send less than 3 MB.' })
    if (err.publicMessage) return res.status(err.status || 400).json({ error: err.publicMessage })
    console.error('Request failed', err.name, err.code || '', err.stack?.split('\n')[1] || '')
    res.status(500).json({ error: 'Could not complete this request. Try again.' })
  })
  return {
    app,
    store,
    ai,
    close() {
      ai.stop()
      sync.stop()
      store.db.close()
    },
    sync,
  }
}
