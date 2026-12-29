import { normalize, slackTimestamp } from './providers/records.js'
import { request, badResponse, ConnectorError } from './providers/transport.js'
import { providers, validateConfig } from './providers/catalog.js'
import { googlesheets } from './providers/sheets.js'
import { appleAuthorization } from './providers/apple.js'
import { googlePlayHeaders, jiraHeaders, jiraCloudId } from './providers/service-accounts.js'

export { normalize, ConnectorError, providers, validateConfig }
export { validateRating } from './providers/records.js'

const MONTH = 30 * 24 * 60 * 60

function bearer(token) {
  return token ? { Authorization: 'Bearer ' + token } : {}
}

function rows(list, max = 100) {
  if (
    !Array.isArray(list) ||
    list.length > max ||
    list.some((row) => !row || typeof row !== 'object' || Array.isArray(row))
  ) {
    badResponse()
  }
  return list
}

function continuation(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 4096) badResponse()
  return value
}

function batch(provider, records, context, cursor, hasMore) {
  const items = records.map((record) => normalize(provider, record, context)).filter(Boolean)
  return { items, cursor, hasMore }
}

function slackFailure(code) {
  if (code === 'ratelimited' || code === 'rate_limited') {
    throw new ConnectorError('rate_limit', 'Slack rate limit reached. Retry in one minute.', 60)
  }
  if (['not_in_channel', 'channel_not_found', 'missing_scope'].includes(code)) {
    throw new ConnectorError('access_denied', 'Check the Slack channel ID, history scope and bot membership.')
  }
  throw new ConnectorError(
    'request_rejected',
    'Slack could not read the channel. Check the bot token and app settings.',
  )
}

async function slack(config, cursor, fetch, now) {
  // Each page runs in reverse time. Keep the top timestamp separate until the
  // final page so arriving messages cannot push older records out of the window.
  const oldest = cursor.oldest ?? String(now - MONTH) + '.000000'
  const url = new URL('https://slack.com/api/conversations.history')
  url.search = new URLSearchParams({ channel: config.channel, oldest, limit: '15', inclusive: 'false' })
  if (cursor.latest) url.searchParams.set('latest', cursor.latest)
  if (cursor.next) url.searchParams.set('cursor', cursor.next)
  const { data } = await request(fetch, url, { headers: bearer(config.token) })
  if (data?.ok === false) slackFailure(data.error)
  if (data?.ok !== true) badResponse()
  const messages = rows(data.messages, 15)
  const times = messages.map((message) => slackTimestamp(message.ts)).sort((a, b) => Number(a) - Number(b))
  const top = cursor.top ?? times.at(-1) ?? oldest
  const next = data.response_metadata?.next_cursor
  const more = Boolean(data.has_more || next)
  let updated = { oldest: top }
  if (more) {
    if (times.length) {
      if (cursor.latest && Number(times[0]) >= Number(cursor.latest)) badResponse()
      updated = { oldest, top, latest: times[0] }
    } else {
      // Slack can return an empty filtered page with an opaque continuation.
      if (next === cursor.next) badResponse()
      updated = { oldest, latest: cursor.latest, top: cursor.top, next: continuation(next) }
    }
  }
  return batch('slack', messages, config, updated, more)
}

async function zendesk(config, cursor, fetch, now) {
  const url = new URL('https://' + config.subdomain + '.zendesk.com/api/v2/incremental/tickets/cursor')
  url.search = new URLSearchParams({
    exclude_deleted: 'true',
    include: 'users,organizations',
    per_page: '100',
    ...(cursor.after ? { cursor: cursor.after } : { start_time: now - MONTH }),
  })
  const headers = config.email
    ? { Authorization: 'Basic ' + Buffer.from(config.email + '/token:' + config.token).toString('base64') }
    : bearer(config.token)
  const { data } = await request(fetch, url, { headers })
  const tickets = rows(data?.tickets)
  const after = continuation(data.after_cursor)
  if (typeof data.end_of_stream !== 'boolean' || (!data.end_of_stream && cursor.after === after))
    badResponse()
  const context = {
    subdomain: config.subdomain,
    users: new Map(rows(data.users ?? [], 10000).map((user) => [user.id, user])),
    organizations: new Map(rows(data.organizations ?? [], 10000).map((org) => [org.id, org])),
  }
  return batch('zendesk', tickets, context, { after }, !data.end_of_stream)
}

async function intercom(config, cursor, fetch, now) {
  const region = config.region === 'us' ? '' : config.region + '.'
  const url = new URL('https://api.' + region + 'intercom.io/conversations/search')
  const since = cursor.since ?? now - MONTH
  const until = cursor.until ?? now
  const { data } = await request(fetch, url, {
    headers: { ...bearer(config.token), 'Intercom-Version': '2.19' },
    body: {
      query: {
        operator: 'AND',
        value: [
          { field: 'created_at', operator: '>', value: since },
          { field: 'created_at', operator: '<', value: until },
        ],
      },
      sort: { field: 'created_at', order: 'ascending' },
      pagination: { per_page: 100, ...(cursor.after && { starting_after: cursor.after }) },
    },
  })
  const conversations = rows(data?.conversations)
  const next = data.pages?.next
  const after = next ? continuation(next.starting_after) : null
  if (after && after === cursor.after) badResponse()
  // Re-read two minutes on the next pass for delayed indexing. The store
  // deduplicates on externalId, so a replay does not increase customer reach.
  const updated = after ? { since, until, after } : { since: until - 120 }
  return batch('intercom', conversations, config, updated, Boolean(after))
}

async function github(config, cursor, fetch, now) {
  const url = new URL('https://api.github.com/repos/' + config.repository + '/issues')
  const since = cursor.since ?? now - MONTH
  const started = cursor.started ?? now
  const page = cursor.page ?? 1
  // Sort by creation so editing an issue cannot move it to the last page.
  // The since filter uses update time, including recently changed older issues.
  url.search = new URLSearchParams({
    state: 'all',
    sort: 'created',
    direction: 'asc',
    per_page: '100',
    page,
    since: new Date(since * 1000).toISOString().replace('.000Z', 'Z'),
    ...(config.label && { labels: config.label }),
  })
  const { data, headers } = await request(fetch, url, {
    headers: {
      ...bearer(config.token),
      Accept: 'application/vnd.github.text+json',
      'X-GitHub-Api-Version': '2026-03-10',
    },
  })
  const issues = rows(data)
  // Only read the relation. Never follow a provider-supplied URI with a token.
  const more = /\brel="next"/i.test(headers.get('link') || '')
  if (more && !issues.length) badResponse()
  const updated = more ? { since, started, page: page + 1 } : { since: started - 120 }
  return batch('github', issues, config, updated, more)
}

async function freshdesk(config, cursor, fetch, now) {
  const since = cursor.since ?? now - MONTH
  const page = cursor.page ?? 1
  const url = new URL('https://' + config.subdomain + '.freshdesk.com/api/v2/tickets')
  url.search = new URLSearchParams({
    updated_since: new Date(since * 1000).toISOString().replace('.000Z', 'Z'),
    order_by: 'updated_at',
    order_type: 'asc',
    per_page: '100',
    page,
    include: 'description,requester',
  })
  const { data, headers } = await request(fetch, url, {
    headers: { Authorization: 'Basic ' + Buffer.from(config.token + ':X').toString('base64') },
  })
  const tickets = rows(data)
  const more = tickets.length === 100 || /\brel="?next\b/i.test(headers.get('link') || '')
  let updated = { since: now - 120 }
  if (more) {
    // Moving the lower bound instead of an offset keeps ticket edits from
    // shifting unseen items onto previous pages. Page through timestamp ties.
    const times = tickets.map((ticket) => Date.parse(ticket.updated_at))
    if (!times.length || times.some((time, i) => !Number.isFinite(time) || (i && time < times[i - 1])))
      badResponse()
    const last = Math.floor(times.at(-1) / 1000)
    if (last - 1 > since) updated = { since: last - 1 }
    else if (page < 300) updated = { since, page: page + 1 }
    else
      throw new ConnectorError(
        'page_limit',
        'Freshdesk reached its page limit for a single update time. Check the backfill.',
      )
  }
  return batch('freshdesk', tickets, { subdomain: config.subdomain }, updated, more)
}

// Contact reads are opt-in. Request at most one batch of distinct respondents,
// and only for submissions that actually contain feedback or a standard score.
async function hubspotContacts(config, submissions, fetch) {
  const ids = new Set()
  for (const submission of submissions) {
    const id = String(submission.properties?.hs_contact_id || '')
    if (/^[1-9]\d*$/.test(id) && normalize('hubspot', submission)) ids.add(id)
  }
  if (!ids.size) return
  const url = new URL('https://api.hubapi.com/crm/objects/2026-09/contacts/batch/read')
  const { data } = await request(fetch, url, {
    headers: bearer(config.token),
    body: {
      inputs: [...ids].map((id) => ({ id })),
      properties: ['firstname', 'lastname', 'email', 'company'],
    },
  })
  if (data?.status && data.status !== 'COMPLETE') badResponse()
  const contacts = new Map()
  for (const contact of rows(data?.results)) {
    const id = String(contact.id)
    if (ids.has(id) && !contact.archived && contact.properties) contacts.set(id, contact.properties)
  }
  return contacts
}

async function hubspot(config, cursor, fetch, now) {
  const since = cursor.since ?? (now - MONTH) * 1000
  const until = cursor.until ?? now * 1000
  const url = new URL('https://api.hubapi.com/crm/objects/2026-09/feedback_submissions/search')
  const { data } = await request(fetch, url, {
    headers: bearer(config.token),
    body: {
      filterGroups: [
        {
          filters: [
            { propertyName: 'hs_createdate', operator: 'GTE', value: String(since) },
            { propertyName: 'hs_createdate', operator: 'LT', value: String(until) },
          ],
        },
      ],
      properties: [
        'hs_content',
        'hs_value',
        'hs_createdate',
        'hs_submission_timestamp',
        'hs_contact_id',
        'hs_survey_name',
        'hs_survey_type',
        'hs_industry_standard_question_type',
        'hs_survey_channel',
        'hs_sentiment',
      ],
      sorts: [{ propertyName: 'hs_createdate', direction: 'ASCENDING' }],
      limit: 100,
      ...(cursor.after && { after: cursor.after }),
    },
  })
  const results = rows(data?.results)
  let updated = { since: until - 5 * 60 * 1000 }
  const next = data.paging?.next
  // Some responses stop exposing a next cursor at the search result limit.
  // A full window is ambiguous even when there is no continuation link.
  const atLimit = (cursor.after ?? 0) + results.length >= 10000
  if (next || atLimit) {
    const after = next ? Number(next.after) : 10000
    if (
      !results.length ||
      (next && !/^\d+$/.test(String(next.after))) ||
      !Number.isSafeInteger(after) ||
      after <= (cursor.after ?? 0)
    )
      badResponse()
    if (after < 10000) updated = { since, until, after }
    else {
      // The CRM search API refuses offsets of 10,000 and up. Resume at the
      // last creation timestamp, retaining all ties rather than skipping ahead.
      const last = results.at(-1)
      const start = Date.parse(last.properties?.hs_createdate || last.createdAt)
      if (!Number.isFinite(start) || start <= since || start >= until) {
        throw new ConnectorError(
          'page_limit',
          'HubSpot reached its result limit at a single submission time. Check the backfill.',
        )
      }
      updated = { since: start, until }
    }
  }
  const contacts = config.contactDetails === 'yes' ? await hubspotContacts(config, results, fetch) : undefined
  return batch('hubspot', results, { portalId: config.portalId, contacts }, updated, Boolean(next || atLimit))
}

// The next page of both reviews and responses is older. Do not advance if
// the provider changed the ordering or omitted a timestamp needed for cutoff.
function recentRecords(list, readTime, since) {
  let previous = Infinity
  return list.filter((record) => {
    const time = Date.parse(readTime(record))
    if (!Number.isFinite(time) || time > previous) badResponse()
    previous = time
    return time >= since * 1000
  })
}

async function typeform(config, cursor, fetch, now) {
  const since = cursor.since ?? now - MONTH
  const started = cursor.started ?? now
  const host = { us: 'api.typeform.com', eu: 'api.eu.typeform.com', eu2: 'api.typeform.eu' }[config.region]
  const url = new URL('https://' + host + '/forms/' + config.formId + '/responses')
  url.search = new URLSearchParams({
    page_size: '100',
    response_type: 'completed',
    ...(cursor.before ? { before: cursor.before } : { since, until: started }),
  })
  const { data } = await request(fetch, url, { headers: bearer(config.token) })
  const responses = rows(data?.items)
  const current = recentRecords(responses, (response) => response.submitted_at, since)
  const more =
    responses.length > 0 &&
    current.length === responses.length &&
    (responses.length === 100 || data.page_count > 1)
  // Typeform warns of an indexing delay of about 30 minutes. Keep one hour
  // of overlap, replaying response IDs instead of trusting a moving offset.
  let updated = { since: started - 3600 }
  if (more) {
    const last = responses.at(-1)
    const before = continuation(last?.token || last?.response_id)
    if (before === cursor.before) badResponse()
    updated = { since, started, before }
  }
  const { token, ...context } = config
  return batch('typeform', current, context, updated, more)
}

async function appstore(config, cursor, fetch, now) {
  const since = cursor.since ?? now - MONTH
  const started = cursor.started ?? now
  const url = new URL('https://api.appstoreconnect.apple.com/v1/apps/' + config.appId + '/customerReviews')
  url.search = new URLSearchParams({
    limit: '100',
    sort: '-createdDate',
    ...(cursor.after && { cursor: cursor.after }),
  })
  const { data } = await request(fetch, url, {
    headers: { Authorization: appleAuthorization(config, url.pathname, now) },
  })
  const records = rows(data?.data)
  const current = recentRecords(
    records,
    (record) => {
      if (record.type !== 'customerReviews' || !record.attributes) badResponse()
      return record.attributes.createdDate
    },
    since,
  )
  const more = Boolean(data.links?.next && current.length === records.length)
  // Re-scan one day to catch delayed review publication.
  let updated = { since: started - 86400 }
  if (more) {
    const next = new URL(data.links.next)
    if (!records.length || next.origin !== url.origin || next.pathname !== url.pathname) badResponse()
    const after = continuation(next.searchParams.get('cursor'))
    if (after === cursor.after) badResponse()
    updated = { since, started, after }
  }
  return batch('appstore', current, { appId: config.appId }, updated, more)
}

// If an expired pagination token is rejected after a pause, retry the first
// page of the same window once. Avoid repeatedly reporting success for page
// one if all continuations are failing. Retry later with the cursor intact.
async function pageWithRestart(cursor, now, load) {
  try {
    const { data } = await load(cursor.next)
    return { data, restartAfter: cursor.restartAfter }
  } catch (error) {
    if (!cursor.next || error.upstreamStatus !== 400) throw error
    if (cursor.restartAfter > now) {
      throw new ConnectorError(
        'page_rejected',
        'The provider rejected another page token. A later sync will retry the same window.',
        cursor.restartAfter - now,
      )
    }
    const { data } = await load()
    return { data, restartAfter: now + 900 }
  }
}

async function googleplay(config, cursor, fetch, now) {
  const headers = await googlePlayHeaders(fetch, config.token, now)
  const { data, restartAfter } = await pageWithRestart(cursor, now, (next) => {
    const url = new URL(
      'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/' +
        config.packageName +
        '/reviews',
    )
    url.search = new URLSearchParams({ maxResults: '100', ...(next && { token: next }) })
    return request(fetch, url, { headers })
  })
  // In an empty protobuf JSON response the repeated reviews field may be absent.
  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    (data.reviews == null &&
      Object.keys(data).some((field) => !['pageInfo', 'tokenPagination'].includes(field)))
  )
    badResponse()
  const records = rows(data.reviews ?? [])
  const normalized = records
    .map((review) => normalize('googleplay', review, { packageName: config.packageName }))
    .filter(Boolean)
  const since = cursor.since ?? now - 7 * 86400
  const started = cursor.started ?? now
  const items = recentRecords(normalized, (item) => item.createdAt, since)
  const after = data.tokenPagination?.nextPageToken
  const hasMore = Boolean(after && items.length === normalized.length)
  let updated = { since: started - 3600 }
  if (hasMore) {
    const next = continuation(after)
    if (next === cursor.next || !records.length) badResponse()
    updated = { since, started, next, ...(restartAfter && { restartAfter }) }
  }
  return { items, cursor: updated, hasMore }
}

async function linear(config, cursor, fetch, now) {
  const since = cursor.since ?? now - MONTH
  const started = cursor.started ?? now
  const query = `query HeardOftenFeedback($team:String!,$after:String) {
  team(id:$team){
   issues(first:50,after:$after,orderBy:updatedAt) {
    nodes {id title description url createdAt updatedAt labels(first:20){nodes{name}}}
    pageInfo {hasNextPage endCursor}
   }
  }
 }`
  const { data } = await request(fetch, 'https://api.linear.app/graphql', {
    headers: { Authorization: config.token },
    body: { query, variables: { team: config.teamId, after: cursor.after || null } },
  })
  if (data?.errors?.length) {
    if (data.errors.some?.((e) => e?.extensions?.code === 'RATELIMITED'))
      throw new ConnectorError('rate_limit', 'Linear rate limit reached. Waiting before retry.', 120)
    throw new ConnectorError(
      'linear_query',
      'Linear could not return this team. Check its ID and key permissions.',
    )
  }
  const issues = data?.data?.team?.issues
  if (typeof issues?.pageInfo?.hasNextPage !== 'boolean') badResponse()
  const records = rows(issues.nodes, 50)
  for (const item of records) if (!Array.isArray(item.labels?.nodes)) badResponse()
  const recent = recentRecords(records, (v) => v.updatedAt, since)
  const more = issues.pageInfo.hasNextPage && recent.length === records.length
  const after = more ? continuation(issues.pageInfo.endCursor) : null
  if (more && (!records.length || after === cursor.after)) badResponse()
  return batch('linear', recent, config, more ? { since, started, after } : { since: started - 120 }, more)
}

async function jira(config, cursor, fetch, now) {
  const cloudId = await jiraCloudId(fetch, config.subdomain, cursor.cloudId)
  const headers = await jiraHeaders(fetch, config)
  const url = new URL('https://api.atlassian.com/ex/jira/' + cloudId + '/rest/api/3/search/jql')
  // Unquoted epoch milliseconds avoid site-local time and daylight saving
  // ambiguity. Keep the exact query stable when using a nextPageToken.
  const since = cursor.since ?? (now - MONTH) * 1000
  const until = cursor.until ?? now * 1000
  if (!Number.isSafeInteger(since) || !Number.isSafeInteger(until)) badResponse()
  const { data, restartAfter } = await pageWithRestart(cursor, now, (next) =>
    request(fetch, url, {
      headers,
      body: {
        jql:
          '(' +
          config.jql +
          ') AND updated >= ' +
          since +
          ' AND updated < ' +
          until +
          ' ORDER BY updated ASC, key ASC',
        fields: [
          'summary',
          'description',
          'created',
          'updated',
          'reporter',
          'priority',
          'issuetype',
          'labels',
          'components',
        ],
        maxResults: 100,
        ...(next && { nextPageToken: next }),
      },
    }),
  )
  const issues = rows(data?.issues)
  const next = data.nextPageToken ? continuation(data.nextPageToken) : null
  if ((next && next === cursor.next) || (data.isLast === false && !next) || (data.isLast === true && next))
    badResponse()
  const updated = next
    ? { cloudId, since, until, next, ...(restartAfter && { restartAfter }) }
    : { cloudId, since: until - 300000 }
  return batch('jira', issues, { subdomain: config.subdomain }, updated, Boolean(next))
}

/** Read one page. Persist the opaque JSON cursor in the same transaction as the items. */
export async function pull(providerId, config, cursor = null, { fetch = globalThis.fetch } = {}) {
  const settings = validateConfig(providerId, config)
  const sync = {
    slack,
    zendesk,
    intercom,
    github,
    freshdesk,
    hubspot,
    typeform,
    appstore,
    googleplay,
    googlesheets,
    jira,
    linear,
  }[providerId]
  try {
    return await sync(settings, cursor ?? {}, fetch, Math.floor(Date.now() / 1000))
  } catch (error) {
    if (error instanceof ConnectorError) throw error
    badResponse()
  }
}
