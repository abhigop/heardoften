import { createPrivateKey, sign } from 'node:crypto'
import { ConnectorError } from './transport.js'

function keyFromDer(bytes) {
  return createPrivateKey({ key: bytes, format: 'der', type: 'pkcs8' })
}

// Accept the original .p8 text and the compact form produced by a single-line
// password field. Never echo OpenSSL errors or any part of the submitted key.
export function appleKey(input) {
  const invalid = () => {
    throw new ConnectorError(
      'invalid_config',
      'Paste the App Store Connect .p8 private key or its base64 body.',
    )
  }
  if (input.length > 4096) invalid()
  const body = input
    .trim()
    .replace(/^-----BEGIN PRIVATE KEY-----/, '')
    .replace(/-----END PRIVATE KEY-----$/, '')
    .replace(/[\r\n\t ]/g, '')
  if (!/^[a-z0-9+/]+={0,2}$/i.test(body)) invalid()
  try {
    const key = keyFromDer(Buffer.from(body, 'base64'))
    if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') invalid()
    return key.export({ format: 'der', type: 'pkcs8' }).toString('base64')
  } catch {
    invalid()
  }
}

function encode(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url')
}

// Scope each short-lived token to one read operation on one app. Apple
// disregards limit, cursor and sort when matching the requested scope.
export function appleAuthorization({ token, keyId, issuerId }, path, now) {
  const header = encode({ alg: 'ES256', kid: keyId, typ: 'JWT' })
  const claims = encode({
    ...(issuerId ? { iss: issuerId } : { sub: 'user' }),
    aud: 'appstoreconnect-v1',
    iat: now,
    exp: now + 120,
    scope: ['GET ' + path],
  })
  const body = header + '.' + claims
  const signature = sign('sha256', Buffer.from(body), {
    key: keyFromDer(Buffer.from(token, 'base64')),
    dsaEncoding: 'ieee-p1363',
  })
  return 'Bearer ' + body + '.' + signature.toString('base64url')
}
