import { createPrivateKey, sign } from 'node:crypto'
import { badResponse, ConnectorError, request } from './transport.js'

const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token'
const ATLASSIAN_TOKEN = 'https://auth.atlassian.com/oauth/token'
const PLAY_SCOPE = 'https://www.googleapis.com/auth/androidpublisher'

// Do not persist OAuth access tokens, credential metadata or response bodies.
// Every endpoint comes from a constant here. Never follow token_uri from a key.
async function exchange(fetch, endpoint, form) {
  const { data } = await request(fetch, endpoint, { form })
  if (
    typeof data?.access_token !== 'string' ||
    !/^[\x21-\x7e]{1,16384}$/.test(data.access_token) ||
    (data.token_type && !/^bearer$/i.test(data.token_type))
  )
    badResponse()
  return { Authorization: 'Bearer ' + data.access_token }
}

function invalidKey() {
  throw new ConnectorError(
    'invalid_config',
    'Paste a Google service account JSON key with its client email, key ID and private key.',
  )
}

export function googleServiceKey(input) {
  if (input.length > 16384) invalidKey()
  try {
    const { type, client_email, private_key, private_key_id, token_uri } = JSON.parse(input)
    if (
      type !== 'service_account' ||
      typeof client_email !== 'string' ||
      client_email.length > 255 ||
      !/^[a-z0-9_.-]+@(?:[a-z0-9-]+\.)+gserviceaccount\.com$/i.test(client_email) ||
      typeof private_key !== 'string' ||
      !private_key.startsWith('-----BEGIN PRIVATE KEY-----') ||
      typeof private_key_id !== 'string' ||
      !/^[a-z0-9_-]{1,128}$/i.test(private_key_id) ||
      (token_uri && token_uri !== GOOGLE_TOKEN)
    )
      invalidKey()
    const key = createPrivateKey(private_key)
    if (key.asymmetricKeyType !== 'rsa' || key.asymmetricKeyDetails?.modulusLength < 2048) invalidKey()
    return JSON.stringify({
      type,
      client_email,
      private_key_id,
      private_key: key.export({ type: 'pkcs8', format: 'pem' }),
    })
  } catch {
    invalidKey()
  }
}

function encode(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url')
}

export function googlePlayHeaders(fetch, token, now) {
  return googleHeaders(fetch, token, now, PLAY_SCOPE)
}
export function googleSheetsHeaders(fetch, token, now) {
  return googleHeaders(fetch, token, now, 'https://www.googleapis.com/auth/spreadsheets.readonly')
}
function googleHeaders(fetch, token, now, scope) {
  const { client_email, private_key_id, private_key } = JSON.parse(token)
  const header = encode({ alg: 'RS256', typ: 'JWT', kid: private_key_id })
  const claims = encode({ iss: client_email, aud: GOOGLE_TOKEN, scope, iat: now, exp: now + 300 })
  const input = header + '.' + claims
  const signature = sign('RSA-SHA256', Buffer.from(input), private_key)
  return exchange(fetch, GOOGLE_TOKEN, {
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion: input + '.' + signature.toString('base64url'),
  })
}

export function jiraHeaders(fetch, { clientId, token }) {
  return exchange(fetch, ATLASSIAN_TOKEN, {
    grant_type: 'client_credentials',
    client_id: clientId,
    client_secret: token,
  })
}

export async function jiraCloudId(fetch, subdomain, cached) {
  // This public lookup never receives credentials. Only the UUID is retained,
  // and the authenticated search always goes through api.atlassian.com.
  let id = cached
  if (!id) {
    const { data } = await request(fetch, 'https://' + subdomain + '.atlassian.net/_edge/tenant_info', {})
    id = data?.cloudId
  }
  if (typeof id !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) badResponse()
  return id
}
