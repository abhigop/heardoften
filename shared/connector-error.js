// Only fixed, local messages may cross into the sync history. Providers, proxies
// and fetch implementations can echo credentials or customer data in errors.
export class ConnectorError extends Error {
  constructor(code, message, retryAfter) {
    super(message)
    this.code = code
    this.publicMessage = message
    this.status = ['invalid_config', 'invalid_provider', 'invalid_record'].includes(code)
      ? 400
      : code === 'rate_limit'
        ? 429
        : 502
    if (retryAfter) this.retryAfter = retryAfter
  }
}
