// Used by the product's paginated workspace change feed.
const encoder = new TextEncoder()
const byteLength = (text) => encoder.encode(text).byteLength
export { byteLength as 'Buffer.byteLength' }

// An extra boundary for any direct fetch added to the product. Only the
// fixed SQLite binary may be requested, with no cookies, body or redirects.
export function fetch(url) {
  if (url !== '/demo/sql-wasm-browser.wasm') throw Error('Network access is disabled in this demo.')
  return globalThis.fetch(url, { credentials: 'omit', redirect: 'error' })
}
