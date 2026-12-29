import { Worker } from 'node:worker_threads'
import { setting } from './env.js'

const maxPending = 5
export const maxSemanticThemes = 64
export const maxSemanticItems = 80

// Whitelist the exact fields crossing the worker boundary. In particular, skip user
// identities, contact fields, connector configuration and the rest of the workspace.
function passage(value, limit) {
  if (typeof value !== 'string') return ''
  return value
    .slice(0, limit)
    .replace(/(?:https?:\/\/|www\.)\S+|[^\s@]{1,128}@[^\s@]{1,128}/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function prepare(input, themes, limit) {
  const text = [passage(input?.title, 200), passage(input?.text, 1000)].filter(Boolean).join('. ')
  if (!text || !Array.isArray(themes)) return null
  const candidates = []
  const seen = new Set()
  for (const t of themes.slice(0, maxSemanticThemes)) {
    const title = passage(t?.title, 180)
    if (!title || !t.id || typeof t.id !== 'string' || t.id.length > 200 || seen.has(t.id)) continue
    seen.add(t.id)
    const description = passage(t.description, 260)
    const examples = Array.isArray(t.examples)
      ? t.examples
          .slice(0, 2)
          .map((s) => passage(s, 180))
          .filter(Boolean)
      : []
    candidates.push({ id: t.id, title, description, examples })
  }
  if (!candidates.length) return null
  return { text, candidates, limit: Number.isInteger(limit) ? Math.max(1, Math.min(5, limit)) : 3 }
}

// Repeated greetings and generic complaints can have very high cosine similarity.
// Require at least two distinct informative words before comparing a quote.
const generic = new Set(
  (
    'a an the on and or for of about with to at us i me my we our it its your you is are be do does did how why ' +
    'in can could should would will some more really very so much please hi hello team every all once again that this ' +
    'new need want like love hate thank thanks happy great awesome amazing helpful excellent good bad awful nice ' +
    'terrible worst best appreciate appreciated help support service product app application tool software platform ' +
    'bug bugs issue issues problem problems broken working work works something anything request feature feedback ' +
    'question comment comments day today there here just not what when still having have was has from been don ' +
    'applaud congratulate effort concern suggestions suggestion regards urgent update error errors disappointed ' +
    'frustrated frustrating customer customers highly recommend recommended experience useless wonderful poor'
  ).split(/\s+/),
)
function prepareItems(items) {
  if (!Array.isArray(items)) return []
  const seen = new Set(),
    rows = []
  for (const item of items.slice(0, maxSemanticItems)) {
    if (typeof item?.id !== 'string' || item.id.length > 200 || !item.id.trim() || seen.has(item.id)) continue
    const title = passage(item.title, 180),
      body = passage(item.text, 1000)
    const text = title && title !== body ? title + '. ' + body : body
    const words = text.toLowerCase().match(/\p{L}{2,}/gu) ?? []
    if (text.length < 10 || new Set(words.filter((w) => !generic.has(w))).size < 2) continue
    rows.push({ id: item.id, text })
    seen.add(item.id)
  }
  return rows
}

/** Optional, process-local suggestions. Nothing is read or started until explicitly enabled. */
export async function createSemantic() {
  if (setting('SEMANTIC') !== '1') return null
  const worker = new Worker(new URL('../semantic/worker.js', import.meta.url), {
    name: 'heardoften-semantic',
    env: {},
    execArgv: [],
    resourceLimits: { maxOldGenerationSizeMb: 128 },
  })
  const queue = []
  let timer, closing

  function close(error = new Error('Local semantic suggestions have stopped.')) {
    if (!closing) {
      clearTimeout(timer)
      closing = worker.terminate()
      for (const job of queue.splice(0)) job.reject(error)
    }
    return closing
  }

  // Only send the next message after inference completes. Limit both queue depth and
  // active inference time, keeping CPU-intensive work off the server event loop.
  function dispatch() {
    if (!queue.length) return worker.unref()
    worker.ref()
    timer = setTimeout(() => close(new Error('Local semantic suggestions timed out.')), 20000)
    worker.postMessage(queue[0].data)
  }

  function submit(data) {
    if (closing) return Promise.reject(new Error('Local semantic suggestions are unavailable.'))
    if (queue.length >= maxPending) return Promise.reject(new Error('Local semantic suggestions are busy.'))
    return new Promise((resolve, reject) => {
      queue.push({ data, resolve, reject })
      if (queue.length === 1) dispatch()
    })
  }

  worker.on('message', (msg) => {
    if (closing) return
    clearTimeout(timer)
    const job = queue.shift()
    if (msg.error) job.reject(new Error(msg.error))
    else job.resolve(msg.result)
    dispatch()
  })
  worker.on('error', (error) => close(error))
  worker.on('exit', () => close())

  try {
    await submit({ init: true })
  } catch (cause) {
    await close()
    throw new Error(
      'Cannot load the local semantic model. Install and provision the optional semantic package.',
      { cause },
    )
  }

  return {
    async rank(input, themes = [], limit = 3) {
      const data = prepare(input, themes, limit)
      return data ? submit(data) : []
    },
    async pairs(items = []) {
      const rows = prepareItems(items)
      return rows.length > 1 ? submit({ rows }) : []
    },
    close: () => close(),
  }
}
