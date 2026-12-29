import { parentPort } from 'node:worker_threads'
import { createHash } from 'node:crypto'
import { artifacts, readArtifact } from './artifacts.js'

async function loadEncoder() {
  // Only the worker overrides fetch. All code, WASM and model bytes are local.
  globalThis.fetch = () => {
    throw new Error('Network access is disabled during local inference.')
  }
  const ort = await import('onnxruntime-web')
  const { Tokenizer } = await import('@huggingface/tokenizers')
  const [spec, config, model] = await Promise.all(artifacts.map(readArtifact))
  const tokenizer = new Tokenizer(JSON.parse(spec), JSON.parse(config))
  ort.env.wasm.numThreads = 1
  ort.env.wasm.proxy = false
  const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] })

  return async function encode(text, maxTokens) {
    const { ids } = tokenizer.encode(text)
    // Keep the tokenizer's final separator after truncation. Single-sentence runs
    // need no padding, so every output token participates in mean pooling.
    if (ids.length > maxTokens) {
      ids[maxTokens - 1] = ids.at(-1)
      ids.length = maxTokens
    }
    const tensor = (data) => new ort.Tensor('int64', data, [1, ids.length])
    const outputs = await session.run({
      input_ids: tensor(BigInt64Array.from(ids, BigInt)),
      attention_mask: tensor(new BigInt64Array(ids.length).fill(1n)),
      token_type_ids: tensor(new BigInt64Array(ids.length)),
    })
    const hidden = outputs.last_hidden_state
    if (hidden.dims[2] !== 384) throw new Error('Unexpected sentence embedding dimensions.')
    const vector = new Float32Array(384)
    for (let i = 0; i < hidden.data.length; i++) vector[i % vector.length] += hidden.data[i]
    hidden.dispose()
    const norm = Math.hypot(...vector)
    if (!Number.isFinite(norm) || norm === 0) throw new Error('Invalid sentence embedding.')
    // Dividing the sum by its length is equivalent to normalising the token mean.
    for (let i = 0; i < vector.length; i++) vector[i] /= norm
    return vector
  }
}

const vectors = new Map()
let encode

// Cache candidate vectors, never the original text. Content digests invalidate
// entries when a PM edits a theme or replaces an example.
async function candidateVector(text, tokens) {
  const key = createHash('sha256')
    .update(tokens + '\n' + text)
    .digest('hex')
  const cached = vectors.get(key)
  if (cached) {
    vectors.delete(key)
    vectors.set(key, cached)
    return cached
  }
  const vector = await encode(text, tokens)
  if (vectors.size >= 384) vectors.delete(vectors.keys().next().value)
  vectors.set(key, vector)
  return vector
}

function cosine(a, b) {
  let total = 0
  for (let i = 0; i < a.length; i++) total += a[i] * b[i]
  return Math.max(-1, Math.min(1, total))
}

function direction(text) {
  const incoming = /\b(?:import|upload)(?:ed|s|ing)?\b/i.test(text)
  const outgoing = /\b(?:export|download)(?:ed|s|ing)?\b/i.test(text)
  return Number(incoming) - Number(outgoing)
}

async function rank({ text, candidates, limit }) {
  const query = await encode(text, 96)
  const mode = direction(text)
  const suggestions = []
  for (const { id, title, description, examples } of candidates) {
    if (mode * direction(title) < 0) continue
    const heading = cosine(query, await candidateVector(title, 32))
    const detail = [description, ...examples].filter(Boolean).join(' ')
    const context = detail ? cosine(query, await candidateVector(title + '. ' + detail, 80)) : heading
    const score = 0.8 * Math.max(heading, context) + 0.2 * Math.min(heading, context)
    if (score < 0.4) continue
    const reason =
      context > heading
        ? 'Similar meaning in the theme and its supporting text'
        : 'Similar meaning in the theme title'
    suggestions.push({ themeId: id, score: Math.round(score * 1000) / 1000, reasons: [reason] })
  }
  return suggestions.sort((a, b) => b.score - a.score).slice(0, limit)
}

// Embeddings often put opposites very close together. Use a veto only when the
// intended directions are unambiguous, leaving "enable or disable alerts" neutral.
const opposites = [
  [
    /\b(?:enable|turn on|switch on|unmute|opt in|subscribe)\b/i,
    /\b(?:disable|turn off|switch off|mute|silence|opt out|unsubscribe)\b/i,
  ],
  [/\b(?:add|create|restore)\b/i, /\b(?:delete|remove)\b/i],
  [/\b(?:increase|raise|higher|larger)\b/i, /\b(?:decrease|reduce|lower|smaller)\b/i],
  [
    /\b(?:(?:log|sign) ?in|account recovery|recover (?:my |our )?account|password reset)\b/i,
    /\b(?:log|sign) ?out\b/i,
  ],
  [/\b(?:too many|too frequent|noisy|spam)\b/i, /\b(?:missing|never arrive|not working|not receiving)\b/i],
]
function polarity(text) {
  return [direction(text), ...opposites.map(([a, b]) => Number(a.test(text)) - Number(b.test(text)))]
}

async function pairs(rows) {
  const candidates = []
  const result = []
  for (const { id, text } of rows) {
    const intent = polarity(text)
    const vector = await candidateVector(text, 96)
    for (const prior of candidates) {
      if (intent.some((sign, i) => sign * prior.intent[i] < 0)) continue
      const score = cosine(vector, prior.vector)
      if (score >= 0.54)
        result.push({ firstId: prior.id, secondId: id, score: Math.round(score * 1000) / 1000 })
    }
    candidates.push({ id, intent, vector })
  }
  return result.sort((a, b) => b.score - a.score)
}

parentPort?.on('message', async (message) => {
  try {
    if (message.init) {
      encode = await loadEncoder()
      parentPort.postMessage({ result: true })
    } else {
      parentPort.postMessage({ result: message.rows ? await pairs(message.rows) : await rank(message) })
    }
  } catch (error) {
    // Query text must never be echoed in error responses.
    parentPort.postMessage({
      error: message.init ? error.message : 'The local model could not rank these themes.',
    })
  }
})
