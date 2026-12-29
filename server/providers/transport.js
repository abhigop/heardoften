import { setTimeout as delay } from 'node:timers/promises'

const RESPONSE_LIMIT = 8 * 1024 * 1024

import { ConnectorError } from '../../shared/connector-error.js'
export { ConnectorError }

export function badResponse() {
  throw new ConnectorError(
    'invalid_response',
    'Unexpected response from the provider. The sync position was preserved.',
  )
}

function retrySeconds(headers) {
  const value = headers.get('retry-after')
  const reset = Number(headers.get('x-ratelimit-reset'))
  let wait
  if (value && /^\d+$/.test(value)) wait = Number(value)
  else if (value) wait = (Date.parse(value) - Date.now()) / 1000
  else if (reset > 0) wait = reset - Date.now() / 1000
  return wait > 0 && Number.isFinite(wait) ? Math.ceil(wait) : 60
}

function statusError({ status, headers }) {
  if (
    status === 429 ||
    (status === 403 && (headers.get('x-ratelimit-remaining') === '0' || headers.has('retry-after')))
  ) {
    const wait = retrySeconds(headers)
    return new ConnectorError('rate_limit', `Provider rate limit reached. Retry in ${wait} seconds.`, wait)
  }
  if (status === 401 || status === 403) {
    return new ConnectorError('access_denied', 'Access denied. Check the token, permissions and workspace.')
  }
  if (status === 404 || (status >= 300 && status < 400)) {
    return new ConnectorError(
      'source_unavailable',
      'Check the source name and access. Use its current location, as redirects are disabled.',
    )
  }
  if (status >= 500 || status === 408) {
    return new ConnectorError(
      'temporary',
      'The provider is temporarily unavailable.',
      headers.has('retry-after') ? retrySeconds(headers) : undefined,
    )
  }
  return new ConnectorError(
    'request_rejected',
    `The provider rejected the request (HTTP ${status}). Check the source settings.`,
  )
}

export async function readJson(response) {
  if (!response.body) badResponse()
  const chunks = []
  let size = 0
  // Measure decoded bytes. A compressed response can expand past its stated length.
  for await (const chunk of response.body) {
    size += chunk.byteLength
    if (size > RESPONSE_LIMIT) {
      throw new ConnectorError('too_large', 'The provider response exceeded the 8 MiB sync limit.')
    }
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks, size).toString('utf8'))
  } catch {
    badResponse()
  }
}

export async function request(fetch, url, { headers, body, form }) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url.toString(), {
        method: body || form ? 'POST' : 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': 'HeardOften-Feedback/2.2',
          ...(body && { 'Content-Type': 'application/json' }),
          ...(form && { 'Content-Type': 'application/x-www-form-urlencoded' }),
          ...headers,
        },
        body: form ? new URLSearchParams(form).toString() : body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(12000),
        redirect: 'manual',
      })
      if (!response.ok) {
        await response.body?.cancel().catch(() => {})
        const error = statusError(response)
        error.upstreamStatus = response.status
        throw error
      }
      return { data: await readJson(response), headers: response.headers }
    } catch (cause) {
      const error =
        cause instanceof ConnectorError
          ? cause
          : new ConnectorError(
              'temporary',
              'The provider did not respond. Check network access and try again.',
            )
      // Retry a single transient, read-only failure. Let the scheduler handle
      // long pauses, including Retry-After. Never hold a worker through a 429.
      if (attempt || error.code !== 'temporary' || error.retryAfter) throw error
      await delay(300)
    }
  }
}
