import PostalMime from 'postal-mime'
import { clean, limit, readBytes, SizeError } from './common.js'

function address(value) {
  if (
    typeof value !== 'string' ||
    value.length > 254 ||
    !/^[^\s<>,;@\x00-\x1f]+@[^\s<>,;@\x00-\x1f]+$/.test(value)
  )
    return ''
  return value.toLowerCase()
}

// Mail headers can carry a different Return-Path or a misleading From/Reply-To.
// Keep the envelope as the contact, never an address extracted from the body.
function automated(from, headers) {
  const auto = headers.get('auto-submitted')
  return (
    /^(?:mailer-daemon|postmaster|no[-_.]?reply)(?:[+@])/i.test(from) ||
    !!(auto && !/^no(?:\s*;|$)/i.test(auto.trim())) ||
    /^(bulk|list|junk|auto_reply)\b/i.test(headers.get('precedence') || '') ||
    ['list-id', 'x-autoreply', 'x-autorespond', 'x-loop'].some((key) => headers.has(key)) ||
    /^multipart\/report\b/i.test(headers.get('content-type') || '')
  )
}

// No DOM, resource loads or HTML output. Links, scripts, tags and attributes
// are never copied into feedback. Prefer the plain-text part whenever present.
async function htmlText(html) {
  const { Parser } = await import('htmlparser2')
  let skip = 0
  let text = ''
  const parser = new Parser({
    onopentag(tag, attrs) {
      if (
        skip ||
        /^(?:head|style|script|template|noscript|svg|iframe|object)$/.test(tag) ||
        attrs.hidden != null ||
        attrs['aria-hidden'] === 'true'
      ) {
        skip++
      } else if (/^(?:br|p|div|h[1-6]|li|td|tr|hr)$/.test(tag)) {
        text += '\n'
      }
    },
    onclosetag(tag) {
      if (skip) skip--
      else if (/^(?:p|div|h[1-6]|li|td|tr)$/.test(tag)) text += '\n'
    },
    ontext(chunk) {
      if (!skip) text += chunk
    },
  })
  parser.end(html)
  return text
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
}

async function emailId(sender, id, message) {
  // Avoid retaining the raw sender or Message-ID in an extra database column.
  const value = JSON.stringify([sender, id ? 'id' : 'content', id || message])
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return 'mail:' + Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('')
}

export async function receiveEmail(incoming, env, save) {
  const target = address(env.FEEDBACK_EMAIL)
  if (!target || address(incoming.to) !== target) return incoming.setReject('Unknown feedback recipient')
  const sender = address(incoming.from)
  if (!sender) return incoming.setReject('A valid sender is required')
  if (target === sender || automated(sender, incoming.headers)) return

  const tooLarge = 'Please resend your feedback as text under 1 MiB, without attachments.'
  if (incoming.rawSize > limit) return incoming.setReject(tooLarge)
  let raw
  try {
    raw = await readBytes(incoming.raw)
  } catch (error) {
    if (error instanceof SizeError) return incoming.setReject(tooLarge)
    throw new Error('Could not read incoming mail')
  }

  let parsed
  try {
    parsed = await PostalMime.parse(raw, {
      forceRfc822Attachments: true,
      maxPartCount: 60,
      maxNestingDepth: 12,
      maxHeadersSize: 65536,
    })
  } catch {
    return incoming.setReject('Please resend a plain-text message with fewer MIME parts.')
  }
  const body = clean(parsed.text) || (parsed.html && clean(await htmlText(parsed.html)))
  if (!body) return incoming.setReject('A message body is required. Attachments are not processed.')
  const subject = clean(parsed.subject, 300)
  const message = clean([subject, body].filter(Boolean).join('\n\n'))
  const author = address(parsed.from?.address) === sender ? clean(parsed.from?.name, 150) : ''
  const externalId = await emailId(sender, clean(parsed.messageId, 1024), message)
  try {
    await save({ channel: 'email', externalId, type: 'other', message, contact: sender, author, url: '' })
  } catch {
    // An exception tells Email Routing to retry a temporary storage failure.
    throw new Error('Unable to store incoming mail')
  }
}
