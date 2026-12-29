import { ConnectorError } from './transport.js'
import { parseColumns } from '../../shared/sheets.js'
import { appleKey } from './apple.js'
import { scales } from '../../shared/ratings.js'
import { googleServiceKey } from './service-accounts.js'

export const providers = [
  {
    id: 'slack',
    name: 'Slack',
    description: 'Collect messages from a dedicated feedback channel.',
    docsUrl: 'https://docs.slack.dev/reference/methods/conversations.history/',
    fields: [
      {
        name: 'workspace',
        label: 'Workspace subdomain',
        placeholder: 'acme',
        help: 'The first part of acme.slack.com, used for links.',
      },
      {
        name: 'channel',
        label: 'Channel ID',
        placeholder: 'C0123456789',
        help: 'Invite the bot to this channel before syncing.',
      },
      {
        name: 'token',
        label: 'Bot token',
        placeholder: 'xoxb-…',
        secret: true,
        help: 'Grant channels:history for public channels or groups:history for private channels.',
      },
    ],
  },
  {
    id: 'zendesk',
    name: 'Zendesk',
    description: 'Bring in support tickets with requester and account details.',
    docsUrl: 'https://developer.zendesk.com/api-reference/ticketing/ticket-management/incremental_exports/',
    fields: [
      {
        name: 'subdomain',
        label: 'Zendesk subdomain',
        placeholder: 'acme',
        help: 'The first part of acme.zendesk.com.',
      },
      {
        name: 'token',
        label: 'OAuth or API token',
        placeholder: 'Paste token',
        secret: true,
        help: 'Ticket export requires an admin. Prefer a read-only OAuth token.',
      },
      {
        name: 'email',
        label: 'Admin email',
        placeholder: 'admin@acme.com',
        optional: true,
        help: 'Required for API tokens. Leave blank for OAuth.',
      },
    ],
  },
  {
    id: 'intercom',
    name: 'Intercom',
    description: 'Capture the first customer message in inbound conversations.',
    docsUrl:
      'https://developers.intercom.com/docs/references/rest-api/api.intercom.io/conversations/searchconversations',
    fields: [
      {
        name: 'appId',
        label: 'Workspace ID',
        placeholder: 'a1b2c3d4',
        help: 'Copy the workspace ID from your Inbox URL.',
      },
      {
        name: 'token',
        label: 'Access token',
        placeholder: 'Paste token',
        secret: true,
        help: 'Grant Read conversations in Developer Hub.',
      },
      {
        name: 'region',
        label: 'Hosting region',
        placeholder: 'US',
        optional: true,
        help: 'Enter US, EU or AU. Defaults to US.',
      },
    ],
  },
  {
    id: 'github',
    name: 'GitHub',
    description: 'Track reported issues and requests from a repository.',
    docsUrl: 'https://docs.github.com/en/rest/issues/issues#list-repository-issues',
    fields: [
      { name: 'repository', label: 'Repository', placeholder: 'acme/product' },
      {
        name: 'label',
        label: 'Issue label',
        placeholder: 'feedback',
        optional: true,
        help: 'Leave blank to include all issues.',
      },
      {
        name: 'token',
        label: 'Access token',
        placeholder: 'github_pat_…',
        optional: true,
        secret: true,
        help: 'Public repositories support anonymous access. For private repositories grant Issues read permission.',
      },
    ],
  },
  {
    id: 'freshdesk',
    name: 'Freshdesk',
    description: 'Collect support tickets with requester details, priority and tags.',
    docsUrl: 'https://developers.freshdesk.com/api/#list_all_tickets',
    fields: [
      {
        name: 'subdomain',
        label: 'Freshdesk subdomain',
        placeholder: 'acme',
        help: 'The first part of acme.freshdesk.com.',
      },
      {
        name: 'token',
        label: 'Agent API key',
        placeholder: 'Paste API key',
        secret: true,
        help: 'Use a dedicated agent with access to the tickets you want to import.',
      },
    ],
  },
  {
    id: 'hubspot',
    name: 'HubSpot',
    description: 'Import feedback survey comments and NPS, CSAT and CES scores.',
    docsUrl:
      'https://developers.hubspot.com/docs/api-reference/latest/crm/objects/feedback-submissions/guide',
    fields: [
      {
        name: 'token',
        label: 'Access token',
        placeholder: 'Paste token',
        secret: true,
        help: 'Grant crm.objects.feedback_submission.read for survey responses.',
      },
      {
        name: 'portalId',
        label: 'Account ID',
        placeholder: '12345678',
        optional: true,
        help: 'Add the numeric Hub ID for links to CRM records.',
      },
      {
        name: 'contactDetails',
        label: 'Include contact details',
        placeholder: 'No',
        optional: true,
        help: 'Enter Yes and grant crm.objects.contacts.read to import names, emails and companies. Otherwise only contact IDs are used.',
      },
    ],
  },
  {
    id: 'typeform',
    name: 'Typeform',
    description: 'Import completed survey comments and scores from a form.',
    docsUrl: 'https://www.typeform.com/developers/responses/reference/retrieve-responses/',
    fields: [
      {
        name: 'formId',
        label: 'Form ID',
        placeholder: 'u6nXL7',
        help: 'Copy the ID after /to/ in the form URL.',
      },
      {
        name: 'token',
        label: 'Access token',
        placeholder: 'Paste token',
        secret: true,
        help: 'Grant responses:read to the form owner or collaborator.',
      },
      {
        name: 'region',
        label: 'Data center',
        placeholder: 'US',
        optional: true,
        help: 'US, EU or EU2. Use EU2 for api.typeform.eu.',
      },
      {
        name: 'textField',
        label: 'Feedback field',
        placeholder: 'comments',
        optional: true,
        help: 'Enter a field ID or reference. By default only long text is imported.',
      },
      {
        name: 'ratingField',
        label: 'Score field',
        placeholder: 'satisfaction',
        optional: true,
        help: 'Enter a numeric field ID or reference. By default a native NPS question is detected.',
      },
      {
        name: 'ratingKind',
        label: 'Score type',
        placeholder: 'CSAT',
        optional: true,
        help: 'For a mapped score, select NPS, CSAT, CES, Stars or Score.',
      },
      {
        name: 'ratingMax',
        label: 'Highest score',
        placeholder: '5',
        optional: true,
        help: 'Defaults to 10 for NPS, 5 for Stars, 5 for CSAT and 7 for CES. Required for Score.',
      },
    ],
  },
  {
    id: 'appstore',
    name: 'App Store',
    description: 'Read written reviews and star ratings for your app in App Store Connect.',
    docsUrl: 'https://developer.apple.com/documentation/appstoreconnectapi/get-v1-apps-_id_-customerreviews',
    fields: [
      {
        name: 'appId',
        label: 'Apple app ID',
        placeholder: '1234567890',
        help: 'The numeric Apple ID on the app information page.',
      },
      {
        name: 'keyId',
        label: 'API key ID',
        placeholder: 'AB12CD34EF',
        help: 'Use a dedicated key with Customer Support access.',
      },
      {
        name: 'issuerId',
        label: 'Issuer ID',
        placeholder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx',
        optional: true,
        help: 'Required for a team key. Leave blank for an individual key.',
      },
      {
        name: 'token',
        label: 'Private key',
        placeholder: 'Paste the .p8 key',
        secret: true,
        help: 'Paste the contents of the downloaded .p8 file. Heard Often signs short-lived, read-only requests on your server.',
      },
    ],
  },
  {
    id: 'googlesheets',
    name: 'Google Sheets',
    description: 'Read new rows from an append-only spreadsheet or a Google Forms response tab.',
    docsUrl:
      'https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/batchGet',
    fields: [
      {
        name: 'spreadsheetId',
        label: 'Spreadsheet ID',
        placeholder: 'The part between /d/ and /edit',
        help: 'Use a dedicated file. Share it with your service account email as a viewer.',
      },
      {
        name: 'tab',
        label: 'Tab name',
        placeholder: 'Form Responses 1',
        help: 'Keep headers in row 1. Append responses from row 2 with no empty pages. Avoid sorting or inserting rows.',
      },
      { name: 'columns', label: 'Columns' },
      {
        name: 'ratingKind',
        label: 'Rating scale',
        optional: true,
        placeholder: 'NPS, CSAT, CES or Stars',
        help: 'Set when mapping a rating. Supported scales are NPS 0–10, CSAT 1–5, CES 1–7 or Stars 1–5.',
      },
      {
        name: 'token',
        label: 'Service account JSON key',
        secret: true,
        placeholder: 'Paste the entire JSON file',
        help: 'Enable the Google Sheets API. Only mapped columns are requested with the read-only scope.',
      },
    ],
  },
  {
    id: 'googleplay',
    name: 'Google Play',
    lookbackDays: 7,
    description: 'Collect production Android reviews with comments and star ratings.',
    docsUrl: 'https://developers.google.com/android-publisher/reply-to-reviews',
    fields: [
      {
        name: 'packageName',
        label: 'App package name',
        placeholder: 'com.acme.app',
        help: 'Use the application ID in your Google Play listing.',
      },
      {
        name: 'token',
        label: 'Service account JSON key',
        placeholder: 'Paste the entire JSON file',
        secret: true,
        help: 'Enable the Google Play Developer API. Google requires the Reply to reviews permission for this app. Heard Often only reads reviews.',
      },
    ],
  },
  {
    id: 'linear',
    name: 'Linear',
    description: 'Import issues from a customer feedback team, optionally limited to one label.',
    docsUrl: 'https://linear.app/developers/graphql',
    fields: [
      {
        name: 'teamId',
        label: 'Team ID',
        placeholder: 'Team UUID',
        help: 'In Linear, open the team, press Ctrl/Cmd + K and choose Copy model UUID.',
      },
      {
        name: 'label',
        label: 'Issue label',
        placeholder: 'Customer feedback',
        optional: true,
        help: 'Leave blank to collect all issues in the team.',
      },
      {
        name: 'token',
        label: 'Personal API key',
        secret: true,
        placeholder: 'lin_api_…',
        help: 'Use a read-only key restricted to the feedback team.',
      },
    ],
  },
  {
    id: 'jira',
    name: 'Jira Cloud',
    description: 'Collect feedback issues matching a JQL filter, including reporter details and labels.',
    docsUrl:
      'https://support.atlassian.com/user-management/docs/create-oauth-2-0-credential-for-service-accounts/',
    fields: [
      {
        name: 'subdomain',
        label: 'Jira subdomain',
        placeholder: 'acme',
        help: 'The first part of acme.atlassian.net.',
      },
      {
        name: 'jql',
        label: 'JQL filter',
        placeholder: 'project = HELP AND labels = feedback',
        help: 'Use a filter without ORDER BY. Only include issues that the team may read.',
      },
      {
        name: 'clientId',
        label: 'OAuth client ID',
        placeholder: 'Paste client ID',
        help: 'Use an Atlassian service account with Browse projects access and the read:jira-work scope.',
      },
      {
        name: 'token',
        label: 'OAuth client secret',
        placeholder: 'Paste client secret',
        secret: true,
        help: 'Enter the service account OAuth secret from Atlassian Administration.',
      },
    ],
  },
]

const SUBDOMAIN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/

function configError(message) {
  throw new ConnectorError('invalid_config', message)
}

function checkJql(filter) {
  // Jira validates the expression. Locally ensure the filter cannot close the
  // enclosing group early and leave a branch outside the sync time window.
  const unquoted = filter.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, ' ')
  if (/["']/.test(unquoted)) configError('Check the quotation marks in your JQL filter.')
  let depth = 0
  for (const char of unquoted) {
    if (char === '(') depth++
    if (char === ')') depth--
    if (depth < 0) break
  }
  if (depth !== 0) configError('Check the parentheses in your JQL filter.')
  if (/\border\s+by\b/i.test(unquoted))
    configError('Remove ORDER BY from your JQL filter. Heard Often orders issues by update time.')
}

export function validateConfig(providerId, config) {
  const provider = providers.find((p) => p.id === providerId)
  if (!provider) configError('Choose a supported source.')
  const clean = {}
  for (const field of provider.fields) {
    const input = config?.[field.name]
    if (input != null && typeof input !== 'string') configError(field.label + ' must be text.')
    const value = input?.trim()
    if (!value) {
      if (field.optional) continue
      configError(field.label + ' is required.')
    }
    if (providerId === 'appstore' && field.name === 'token') {
      clean.token = appleKey(input)
      continue
    }
    if (['googleplay', 'googlesheets'].includes(providerId) && field.name === 'token') {
      clean.token = googleServiceKey(input)
      continue
    }
    if (
      /[\x00-\x1f\x7f]/.test(input) ||
      (field.secret && /[^\x21-\x7e]/.test(value)) ||
      value.length > (field.secret || field.name === 'jql' ? 4096 : 255)
    )
      configError('Check the ' + field.label.toLowerCase() + ' format.')
    clean[field.name] = value
  }
  switch (providerId) {
    case 'slack':
      clean.workspace = clean.workspace.toLowerCase()
      clean.channel = clean.channel.toUpperCase()
      if (!SUBDOMAIN.test(clean.workspace))
        configError('Enter the Slack workspace subdomain without .slack.com.')
      if (!/^[CG][A-Z0-9]{2,63}$/.test(clean.channel)) configError('Enter a channel ID starting with C or G.')
      break
    case 'zendesk':
      clean.subdomain = clean.subdomain.toLowerCase()
      if (!SUBDOMAIN.test(clean.subdomain)) configError('Enter the Zendesk subdomain without .zendesk.com.')
      if (clean.email && !/^[^\s@:/]+@[^\s@:/]+$/.test(clean.email))
        configError('Enter the admin email for API token authentication.')
      break
    case 'intercom':
      clean.region = (clean.region || 'us').toLowerCase()
      if (!['us', 'eu', 'au'].includes(clean.region)) configError('Use US, EU or AU for the Intercom region.')
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(clean.appId)) configError('Enter only the Intercom workspace ID.')
      break
    case 'github':
      if (!/^[a-z\d][a-z\d-]{0,99}\/(?!\.{1,2}$)[a-z\d._-]{1,100}$/i.test(clean.repository)) {
        configError('Enter the GitHub repository as owner/name.')
      }
      if (clean.label?.includes(',')) configError('Choose a single issue label.')
      break
    case 'freshdesk':
      clean.subdomain = clean.subdomain.toLowerCase()
      if (!SUBDOMAIN.test(clean.subdomain)) configError('Enter only the Freshdesk subdomain.')
      if (clean.token.includes(':')) configError('Enter only the agent API key.')
      break
    case 'hubspot':
      if (clean.portalId && !/^\d{1,24}$/.test(clean.portalId))
        configError('Enter the numeric HubSpot account ID.')
      if (clean.contactDetails && !/^(yes|no)$/i.test(clean.contactDetails))
        configError('Enter Yes or No for HubSpot contact details.')
      if (clean.contactDetails) clean.contactDetails = clean.contactDetails.toLowerCase()
      break
    case 'typeform':
      clean.region = (clean.region || 'us').toLowerCase()
      if (!['us', 'eu', 'eu2'].includes(clean.region))
        configError('Use US, EU or EU2 for the Typeform data center.')
      if (!/^[A-Za-z0-9_-]{1,100}$/.test(clean.formId)) configError('Enter only the Typeform form ID.')
      if (clean.ratingField) {
        if (clean.textField === clean.ratingField) configError('Choose separate fields for text and score.')
        const kind = Object.keys(scales).find((k) => k.toLowerCase() === clean.ratingKind?.toLowerCase())
        if (!kind) configError('Choose NPS, CSAT, CES, Stars or Score for the mapped score field.')
        const max = clean.ratingMax || (kind !== 'Score' ? String(scales[kind]) : '')
        if (!/^(?:[1-9]\d?|100)$/.test(max))
          configError('Provide the highest score as a whole number from 1 to 100.')
        if ((kind === 'NPS' || kind === 'Stars') && Number(max) !== scales[kind])
          configError(kind + ' requires a maximum of ' + scales[kind] + '.')
        clean.ratingKind = kind
        clean.ratingMax = max
      } else if (clean.ratingKind || clean.ratingMax) {
        configError('Choose the Typeform score field before setting its scale.')
      }
      break
    case 'appstore':
      if (!/^\d{1,24}$/.test(clean.appId)) configError('Enter the numeric Apple app ID.')
      if (!/^[A-Z0-9]{10}$/.test(clean.keyId)) configError('Check the 10-character App Store Connect key ID.')
      if (clean.issuerId && !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(clean.issuerId))
        configError('Check the Apple team issuer ID, or leave it blank for an individual key.')
      break
    case 'googlesheets': {
      if (!/^[a-zA-Z0-9_-]{10,180}$/.test(clean.spreadsheetId)) configError('Use the spreadsheet ID alone.')
      if (clean.tab.length > 100) configError('Check the tab name.')
      const paths = parseColumns(clean.columns)
      clean.columns = Object.keys(paths)
        .sort()
        .map((k) => k + '=' + paths[k])
        .join(',')
      if (paths.score) {
        const kind = ['NPS', 'CSAT', 'CES', 'Stars'].find(
          (k) => k.toLowerCase() === clean.ratingKind?.toLowerCase(),
        )
        if (!kind) configError('Choose NPS, CSAT, CES or Stars for the rating column.')
        clean.ratingKind = kind
      } else if (clean.ratingKind) configError('Select the rating column before setting the scale.')
      break
    }
    case 'googleplay':
      if (!/^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/i.test(clean.packageName))
        configError('Enter an Android application ID such as com.acme.app.')
      break
    case 'linear':
      if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(clean.teamId))
        configError('Use the Linear team UUID.')
      clean.teamId = clean.teamId.toLowerCase()
      break
    case 'jira':
      clean.subdomain = clean.subdomain.toLowerCase()
      if (!SUBDOMAIN.test(clean.subdomain)) configError('Enter the Jira site name without .atlassian.net.')
      if (!/^[a-z0-9_-]+$/i.test(clean.clientId)) configError('Check the Atlassian OAuth client ID.')
      checkJql(clean.jql)
      break
  }
  return clean
}
