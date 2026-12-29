import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto'
import { fail } from './store.js'
export function seal(key, context, obj) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(context))
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(obj), 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64')
}
export function open(key, context, encoded) {
  try {
    const buf = Buffer.from(encoded, 'base64')
    const cipher = createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12))
    cipher.setAAD(Buffer.from(context))
    cipher.setAuthTag(buf.subarray(12, 28))
    return JSON.parse(Buffer.concat([cipher.update(buf.subarray(28)), cipher.final()]).toString())
  } catch {
    fail('Connection secrets cannot be read. Check the server encryption key.', 503)
  }
}
