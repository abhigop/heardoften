import { clean, reply, signedJson, validChallengeToken } from './common.js'

const repository = 'abhigop/heardoften'
const ignored = () => reply(200, 'Ignored')
const ok = () => reply(200, 'OK')
const validId = (v) => Number.isSafeInteger(v) && v > 0

function bot(user) {
  return user?.type === 'Bot' || /\[bot\]$/i.test(user?.login || '')
}

function githubType(issue) {
  const labels = Array.isArray(issue.labels) ? issue.labels.map((x) => x?.name || x) : []
  const types = [issue.type?.name, ...labels]
  if (types.some((s) => /^bug$/i.test(s)) || /^\[bug\]/i.test(issue.title)) return 'bug'
  if (types.some((s) => /^(?:feature(?: request)?|enhancement|idea)$/i.test(s))) return 'idea'
  if (types.some((s) => /^(?:praise|compliment)$/i.test(s))) return 'praise'
  if (/^### (?:How can we reproduce it\?|Steps to reproduce\b)/im.test(issue.body)) return 'bug'
  if (/^### Who needs this and what are they trying to do\?/im.test(issue.body)) return 'idea'
  return 'other'
}

export async function github(request, env, save) {
  return signedJson(request, env.GITHUB_WEBHOOK_SECRET, async (payload) => {
    const event = request.headers.get('x-github-event')
    if (
      typeof payload.repository?.full_name !== 'string' ||
      payload.repository.full_name.toLowerCase() !== repository
    ) {
      return reply(403, 'Repository mismatch')
    }
    if (event === 'ping') return ok()
    const isComment = event === 'issue_comment' && payload.action === 'created'
    const isIssue = event === 'issues' && payload.action === 'opened'
    if (!isComment && !isIssue) return ignored()
    const { issue, sender } = payload
    if (!issue || issue.pull_request || bot(sender)) return ignored()
    const item = isComment ? payload.comment : issue
    if (bot(item?.user)) return ignored()
    const author = clean(item?.user?.login, 150)
    if (!author || !validId(issue.number) || (isComment && !validId(item?.id)))
      return reply(400, 'Invalid issue')
    const message = isComment
      ? clean(item.body)
      : clean([clean(issue.title), clean(issue.body)].filter(Boolean).join('\n\n'))
    if (!message) return ignored()
    // IDs use the source object, not the delivery ID, so manual redeliveries are idempotent.
    await save({
      channel: 'github',
      externalId: isComment ? 'comment:' + item.id : 'issue:' + issue.number,
      type: githubType(issue),
      message,
      author,
      contact: '@' + author,
      url:
        'https://github.com/' +
        repository +
        '/issues/' +
        issue.number +
        (isComment ? '#issuecomment-' + item.id : ''),
    })
    return ok()
  })
}

function whatsAppText(message) {
  switch (message.type) {
    case 'text':
      return clean(message.text?.body)
    case 'image':
    case 'video':
    case 'document':
      return clean(message[message.type]?.caption)
    case 'interactive':
      return clean(message.interactive?.button_reply?.title || message.interactive?.list_reply?.title)
    case 'button':
      return clean(message.button?.text)
    default:
      return ''
  }
}

export async function whatsapp(request, env, save) {
  if (request.method === 'GET') {
    const verify = env.WHATSAPP_VERIFY_TOKEN
    if (typeof verify !== 'string' || !verify.trim()) return reply(503, 'Channel disabled')
    const params = new URL(request.url).searchParams
    const challenge = params.get('hub.challenge')
    if (
      params.get('hub.mode') !== 'subscribe' ||
      !challenge ||
      challenge.length > 512 ||
      !(await validChallengeToken(verify, params.get('hub.verify_token')))
    ) {
      return reply(403, 'Verification failed')
    }
    return reply(200, challenge)
  }
  const phoneId = env.WHATSAPP_PHONE_NUMBER_ID
  if (typeof phoneId !== 'string' || !/^\d+$/.test(phoneId)) return reply(503, 'Channel disabled')
  return signedJson(request, env.WHATSAPP_APP_SECRET, async (payload) => {
    if (payload.object !== 'whatsapp_business_account' || !Array.isArray(payload.entry)) {
      return reply(400, 'Invalid event')
    }
    for (const entry of payload.entry) {
      if (!Array.isArray(entry?.changes)) continue
      for (const change of entry.changes) {
        const data = change?.value
        if (
          change?.field !== 'messages' ||
          data?.metadata?.phone_number_id !== phoneId ||
          data.messaging_product !== 'whatsapp' ||
          !Array.isArray(data.messages)
        )
          continue

        const contacts = new Map()
        if (Array.isArray(data.contacts)) {
          for (const person of data.contacts) contacts.set(person?.wa_id, clean(person?.profile?.name, 150))
        }
        for (const item of data.messages) {
          if (typeof item?.id !== 'string' || !/^[\x21-\x7e]{1,350}$/.test(item.id)) continue
          if (typeof item.from !== 'string' || !/^\d{5,20}$/.test(item.from)) continue
          const message = whatsAppText(item)
          if (!message) continue
          await save({
            channel: 'whatsapp',
            externalId: item.id,
            type: 'other',
            message,
            author: contacts.get(item.from) || '',
            contact: '+' + item.from,
            url: '',
          })
        }
      }
    }
    return ok()
  })
}

// Defer the MIME parser and the HTML fallback until an incoming message needs them.
export async function email(message, env, save) {
  const { receiveEmail } = await import('./mail.js')
  return receiveEmail(message, env, save)
}
