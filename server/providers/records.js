import { ConnectorError } from '../../shared/connector-error.js'
import { invalid, string, identifier, feedback } from '../../shared/record.js'
export { validateRating } from '../../shared/record.js'

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
function decode(text) {
  return text.replace(/&(amp|lt|gt|quot|apos|nbsp|#\d{1,7}|#x[\da-f]{1,6});/gi, (original, key) => {
    if (key[0] !== '#') return entities[key.toLowerCase()]
    const code = Number(key.slice(1).replace(/^x/i, '0x'))
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : original
  })
}

// Plain text for display as text nodes only. Do not interpret this output as HTML.
function plain(html) {
  return decode(
    string(html)
      .replace(/<(?:br\b|\/(?:p|div|li|h[1-6])\b)[^<>]*>/gi, '\n')
      .replace(/<\/?[a-z][^<>]*>/gi, ''),
  )
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function slackTimestamp(value) {
  if (!/^\d{1,12}\.\d{1,6}$/.test(string(value))) invalid('Missing or invalid Slack message timestamp.')
  return value
}

function slack(raw, context) {
  const m = raw.event ?? raw
  if (
    m.bot_id ||
    m.bot_profile ||
    m.hidden ||
    (m.type && m.type !== 'message') ||
    (m.subtype && !['file_share', 'me_message'].includes(m.subtype)) ||
    (m.thread_ts && m.thread_ts !== m.ts) ||
    !string(m.text)
  )
    return null
  const channel = context.channel || string(m.channel)
  if (!/^[CG][A-Z0-9]{2,63}$/.test(channel)) invalid('Provide the Slack channel ID.')
  const ts = slackTimestamp(m.ts)
  const [seconds, fraction] = ts.split('.')
  const url = context.workspace
    ? 'https://' +
      context.workspace +
      '.slack.com/archives/' +
      channel +
      '/p' +
      seconds +
      fraction.padEnd(6, '0')
    : m.permalink
  return feedback({
    externalId: channel + ':' + ts,
    text: decode(m.text.replace(/<(?:https?:\/\/|mailto:)[^<>|]+\|([^<>]+)>/gi, '$1')),
    createdAt: new Date(Number(seconds) * 1000 + Number(fraction.padEnd(6, '0').slice(0, 3))).toISOString(),
    person: m.user_profile?.display_name || m.user_profile?.real_name || m.username || m.user,
    url,
  })
}

function zendesk(raw, context) {
  const ticket = raw.ticket ?? raw
  if (ticket.status === 'deleted') return null
  const id = identifier(ticket.id)
  const requester = context.users?.get(ticket.requester_id) || ticket.requester
  const company =
    context.organizations?.get(ticket.organization_id ?? requester?.organization_id) || ticket.organization
  return feedback({
    externalId: id,
    text: string(ticket.description) || ticket.subject,
    title: ticket.subject,
    createdAt: ticket.created_at,
    person: requester?.name || (ticket.requester_id && 'Zendesk ' + ticket.requester_id),
    email: requester?.email,
    company: company?.name,
    tags: ticket.tags,
    urgency: { urgent: 'Critical', high: 'High', normal: 'Medium', low: 'Low' }[ticket.priority],
    url: context.subdomain
      ? 'https://' + context.subdomain + '.zendesk.com/agent/tickets/' + encodeURIComponent(id)
      : ticket.url,
  })
}

function intercom(raw, context) {
  const conversation = raw.data?.item ?? raw
  const source = conversation.source
  if (
    !source ||
    source.redacted ||
    ['admin', 'bot', 'team'].includes(source.author?.type) ||
    source.delivered_as === 'outbound'
  )
    return null
  const id = identifier(conversation.id)
  const author = source.author
  const title = plain(source.subject) || plain(conversation.title)
  const appId = context.appId || string(raw.app_id)
  const region = ['eu', 'au'].includes(context.region) ? context.region + '.' : ''
  return feedback({
    externalId: id,
    text: plain(source.body) || title,
    title,
    createdAt: conversation.created_at,
    person: author?.name || (author?.id && 'Intercom ' + author.id),
    email: author?.email,
    company: conversation.company?.name,
    tags: Array.isArray(conversation.tags?.tags) ? conversation.tags.tags.map((tag) => tag?.name) : undefined,
    url: appId
      ? 'https://app.' +
        region +
        'intercom.com/a/inbox/' +
        encodeURIComponent(appId) +
        '/inbox/shared/all/conversation/' +
        encodeURIComponent(id)
      : undefined,
  })
}

function github(raw, context) {
  const issue = raw.issue ?? raw
  if (!issue || typeof issue !== 'object' || Array.isArray(issue)) invalid('Expected a GitHub issue.')
  if ('pull_request' in issue || issue.user?.type === 'Bot' || issue.performed_via_github_app) return null
  const labels = Array.isArray(issue.labels)
    ? issue.labels.map((label) => (typeof label === 'string' ? label : label?.name))
    : []
  const category = labels?.some((label) => /^bug$/i.test(label))
    ? 'Bug'
    : labels?.some((label) => /^(?:enhancement|feature request)$/i.test(label))
      ? 'Feature request'
      : undefined
  return feedback({
    externalId: issue.id,
    text: string(issue.body_text) || string(issue.body) || issue.title,
    title: issue.title,
    createdAt: issue.created_at,
    person: issue.user?.login,
    tags: labels,
    category,
    url:
      context.repository && Number.isSafeInteger(issue.number)
        ? 'https://github.com/' + context.repository + '/issues/' + issue.number
        : issue.html_url,
  })
}

function freshdesk(raw, context) {
  const ticket = raw.ticket ?? raw
  if (ticket.deleted || ticket.spam) return null
  const id = identifier(ticket.id)
  return feedback({
    externalId: id,
    text: string(ticket.description_text) || plain(ticket.description) || ticket.subject,
    title: ticket.subject,
    person: ticket.requester?.name || (ticket.requester_id && 'Freshdesk ' + ticket.requester_id),
    email: ticket.requester?.email,
    company: ticket.company?.name,
    createdAt: ticket.created_at,
    urgency: { 1: 'Low', 2: 'Medium', 3: 'High', 4: 'Critical' }[ticket.priority],
    tags: ticket.tags,
    url: context.subdomain
      ? 'https://' + context.subdomain + '.freshdesk.com/a/tickets/' + encodeURIComponent(id)
      : undefined,
  })
}

function hubspot(raw, context) {
  if (raw.archived) return null
  const props = raw.properties
  if (!props || typeof props !== 'object') invalid('Expected a HubSpot survey submission.')
  const id = identifier(raw.id ?? props.hs_object_id)
  const type = string(props.hs_survey_type).toUpperCase()
  const kind = type === 'CUSTOM' ? string(props.hs_industry_standard_question_type).toUpperCase() : type
  const max = { NPS: 10, CSAT: 2, CES: 7 }[kind]
  const supplied = props.hs_value != null && String(props.hs_value).trim() !== ''
  const value =
    typeof props.hs_value === 'number'
      ? props.hs_value
      : /^\d+(\.0+)?$/.test(string(props.hs_value))
        ? Number(props.hs_value)
        : NaN
  if (max && supplied && (!Number.isInteger(value) || value < (kind === 'CES' ? 1 : 0) || value > max)) {
    invalid('HubSpot returned a survey score outside its standard scale.')
  }
  const sentiment = {
    DETRACTOR: 'Negative',
    UNHAPPY: 'Negative',
    DIFFICULT: 'Negative',
    PASSIVE: 'Neutral',
    NEUTRAL: 'Neutral',
    PROMOTER: 'Positive',
    HAPPY: 'Positive',
    EASY: 'Positive',
  }[string(props.hs_sentiment).toUpperCase()]
  const submitted = props.hs_submission_timestamp || props.hs_createdate || raw.createdAt
  const contactId = String(props.hs_contact_id || '')
  const contact = context.contacts?.get(contactId)
  const name = [string(contact?.firstname), string(contact?.lastname)].filter(Boolean).join(' ')
  return feedback({
    externalId: id,
    text: props.hs_content,
    createdAt: /^\d{10,13}$/.test(submitted) ? Number(submitted) : submitted,
    person: name || (/^[1-9]\d*$/.test(contactId) && 'HubSpot ' + contactId),
    email: contact?.email,
    company: contact?.company,
    tags: [props.hs_survey_name, props.hs_survey_channel, kind, props.hs_sentiment],
    rating: max && supplied ? { kind, max, value } : undefined,
    // HubSpot derives its sentiment from the score. Analyze the actual words
    // separately so contradictory comments remain visible to reviewers.
    sentiment: string(props.hs_content) ? undefined : sentiment,
    url: context.portalId
      ? 'https://app.hubspot.com/contacts/' + context.portalId + '/record/0-19/' + encodeURIComponent(id)
      : undefined,
  })
}

function writtenAnswer(answer) {
  if (!answer) return ''
  if (typeof answer.text === 'string') return string(answer.text)
  if (answer.choice) return string(answer.choice.label) || string(answer.choice.other)
  if (answer.choices) {
    const labels = Array.isArray(answer.choices.labels) ? answer.choices.labels : []
    return [...labels, answer.choices.other].map(string).filter(Boolean).join(', ')
  }
  invalid('Choose a text or choice question as the Typeform feedback field.')
}

function typeform(raw, context) {
  const response = raw.form_response ?? raw
  if ((response.response_type && response.response_type !== 'completed') || response.completed === false)
    return null
  const id = identifier(response.response_id || response.token)
  const formId = context.formId ?? response.form_id
  const answers = Array.isArray(response.answers) ? response.answers.filter((answer) => answer?.field) : []
  const byField = (key) => answers.find((answer) => answer.field.id === key || answer.field.ref === key)
  // Never concatenate all answers. Short text and numeric questions often
  // contain names, staff counts or other details unrelated to feedback.
  const comments = context.textField
    ? [byField(context.textField)]
    : answers.filter((a) => a.field.type === 'long_text')
  const text = comments.map(writtenAnswer).filter(Boolean).join('\n\n')
  const score = context.ratingField
    ? byField(context.ratingField)
    : answers.find((a) => a.field.type === 'nps')
  if (score && !Number.isFinite(score.number))
    invalid('Choose a numeric Typeform question as the score field.')
  const rating = score
    ? {
        value: score.number,
        kind: context.ratingField ? context.ratingKind : 'NPS',
        max: context.ratingField ? Number(context.ratingMax) : 10,
      }
    : undefined
  const field = (ref) => string(response.hidden?.[ref]) || string(byField(ref)?.text)
  const name =
    field('name') || field('full_name') || [field('first_name'), field('last_name')].filter(Boolean).join(' ')
  const host = context.region === 'eu2' ? 'admin.typeform.eu' : 'admin.typeform.com'
  return feedback({
    externalId: id,
    text,
    rating,
    createdAt: response.submitted_at,
    person: name,
    email: string(response.hidden?.email) || answers.find((a) => a.type === 'email')?.email,
    company: field('company') || field('company_name'),
    segment: field('segment'),
    url: formId
      ? 'https://' +
        host +
        '/form/' +
        encodeURIComponent(formId) +
        '/results?responseId=' +
        encodeURIComponent(id) +
        '#responses'
      : undefined,
  })
}

function appstore(raw, context) {
  const attrs = raw.attributes
  if (!attrs || (raw.type && raw.type !== 'customerReviews')) invalid('Expected an App Store review.')
  return feedback({
    externalId: raw.id,
    text: string(attrs.body) || attrs.title,
    title: attrs.title,
    person: attrs.reviewerNickname,
    createdAt: attrs.createdDate,
    rating: { value: attrs.rating, max: 5, kind: 'Stars' },
    tags: [attrs.territory || attrs.reviewTerritory || raw.relationships?.reviewTerritory?.data?.id],
    url: context.appId ? 'https://appstoreconnect.apple.com/apps/' + context.appId : undefined,
  })
}

function playTime(stamp) {
  const seconds = Number(stamp?.seconds)
  const nanos = Number(stamp?.nanos ?? 0)
  if (
    !Number.isSafeInteger(seconds) ||
    seconds < 1 ||
    seconds > 253402300799 ||
    !Number.isInteger(nanos) ||
    nanos < 0 ||
    nanos >= 1000000000
  ) {
    invalid('Missing or invalid Google Play review timestamp.')
  }
  return seconds * 1000 + Math.floor(nanos / 1000000)
}

function googleplay(review, context) {
  if (!Array.isArray(review.comments)) invalid('Expected Google Play review comments.')
  let user
  let time = 0
  for (const comment of review.comments) {
    if (!comment?.userComment) continue
    const ms = playTime(comment.userComment.lastModified)
    if (ms >= time) {
      time = ms
      user = comment.userComment
    }
  }
  if (!user) return null // No customer text, for example a developer-only reply.
  const text = string(user.originalText) || string(user.text)
  if (!text) return null
  const id = identifier(review.reviewId)
  const split = text.indexOf('\t')
  const params = new URLSearchParams({ id: context.packageName, reviewId: id })
  return feedback({
    externalId: id,
    title: split >= 0 ? text.slice(0, split) : undefined,
    text: split >= 0 ? text.slice(split + 1) : text,
    person: review.authorName,
    createdAt: new Date(time).toISOString(),
    rating: user.starRating == null ? undefined : { kind: 'Stars', max: 5, value: user.starRating },
    tags: [
      'Android',
      user.appVersionName && 'Version ' + user.appVersionName,
      user.reviewerLanguage && 'Locale ' + user.reviewerLanguage,
    ],
    url: context.packageName ? 'https://play.google.com/store/apps/details?' + params : undefined,
  })
}

// Jira v3 descriptions are Atlassian Document Format trees. Keep inline text
// spans together, separate block nodes and never dereference media or cards.
function jiraText(node, depth = 0) {
  if (depth > 64) invalid('The Jira description is too deeply nested.')
  if (typeof node === 'string') return node
  if (!node || typeof node !== 'object') return ''
  if (node.type === 'text') return typeof node.text === 'string' ? node.text : ''
  if (node.type === 'hardBreak') return '\n'
  if (['mention', 'status', 'emoji'].includes(node.type))
    return string(node.attrs?.text) || string(node.attrs?.shortName)
  if (!Array.isArray(node.content)) return ''
  const inline = ['paragraph', 'heading', 'codeBlock'].includes(node.type)
  return node.content
    .map((child) => jiraText(child, depth + 1))
    .filter(Boolean)
    .join(inline ? '' : '\n')
}

function jira(raw, context) {
  const issue = raw.issue ?? raw
  const fields = issue.fields
  if (!fields || typeof fields !== 'object' || !/^[a-z][a-z0-9_]*-\d+$/i.test(string(issue.key)))
    invalid('Expected a Jira issue with a key and fields.')
  const priority = string(fields.priority?.name).toLowerCase()
  const urgency = {
    highest: 'Critical',
    blocker: 'Critical',
    critical: 'Critical',
    high: 'High',
    medium: 'Medium',
    normal: 'Medium',
    low: 'Low',
    lowest: 'Low',
  }[priority]
  const type = string(fields.issuetype?.name)
  const category = {
    bug: 'Bug',
    defect: 'Bug',
    'feature request': 'Feature request',
    'new feature': 'Feature request',
    enhancement: 'Feature request',
    question: 'Question',
  }[type.toLowerCase()]
  const components = Array.isArray(fields.components) ? fields.components.map((c) => c?.name) : []
  const labels = Array.isArray(fields.labels) ? fields.labels : []
  const reporter = fields.reporter
  return feedback({
    externalId: issue.id,
    title: fields.summary,
    text: jiraText(fields.description).trim() || fields.summary,
    createdAt: string(fields.created).replace(/([+-]\d\d)(\d\d)$/, '$1:$2'),
    person: reporter?.displayName || (reporter?.accountId && 'Jira ' + reporter.accountId),
    email: reporter?.emailAddress,
    tags: [type, ...labels, ...components],
    urgency,
    category,
    url: context.subdomain
      ? 'https://' + context.subdomain + '.atlassian.net/browse/' + encodeURIComponent(issue.key)
      : undefined,
  })
}

export function normalize(providerId, payload, context = {}) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload))
    invalid('Expected one feedback object.')
  switch (providerId) {
    case 'api':
      return feedback({ ...payload, externalId: payload.externalId ?? payload.id }, true)
    case 'slack':
      return slack(payload, context)
    case 'zendesk':
      return zendesk(payload, context)
    case 'intercom':
      return intercom(payload, context)
    case 'github':
      return github(payload, context)
    case 'freshdesk':
      return freshdesk(payload, context)
    case 'hubspot':
      return hubspot(payload, context)
    case 'typeform':
      return typeform(payload, context)
    case 'appstore':
      return appstore(payload, context)
    case 'googleplay':
      return googleplay(payload, context)
    case 'linear': {
      const labels = Array.isArray(payload.labels?.nodes)
        ? payload.labels.nodes.map((row) => string(row?.name)).filter(Boolean)
        : []
      if (context.label && !labels.some((v) => v.toLowerCase() === context.label.toLowerCase())) return null
      if (!/^https:\/\/linear\.app\//.test(payload.url || '')) invalid('Expected a Linear issue URL.')
      return feedback({
        externalId: payload.id,
        title: payload.title,
        text: string(payload.description) || payload.title,
        createdAt: payload.createdAt,
        url: payload.url,
        tags: labels,
        category: labels.some((v) => v.toLowerCase() === 'bug') ? 'Bug' : undefined,
      })
    }
    case 'jira':
      return jira(payload, context)
    default:
      throw new ConnectorError('invalid_provider', 'Unknown feedback provider.')
  }
}
