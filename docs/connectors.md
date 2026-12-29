# Connect feedback sources

Use a private team deployment for customer data. Give each independent feed a unique name such as “Support · EU” or “Web app · NPS”. Members with workspace access can see imported messages, email addresses and source links, even if they cannot open those links in the original tool. Only connect feeds approved for that audience.

## Choose a source

| Source | What becomes one feedback item | Starting window | Page size |
| --- | --- | --- | --- |
| Slack | A human's top-level channel message | Last 30 days of messages | 15 |
| Zendesk | A support ticket's description or subject | Tickets changed in the last 30 days | 100 |
| Intercom | The opening customer message or subject | Conversations created in the last 30 days | 100 |
| GitHub | The issue body or title, including closed issues | Issues updated in the last 30 days | 100 |
| Freshdesk | A ticket's original description or subject | Tickets updated in the last 30 days | 100 |
| HubSpot | A feedback survey submission with its comment or standard score | Submissions created in the last 30 days | 100 |
| Typeform | A completed form response with its comment or mapped score | Responses submitted in the last 30 days | 100 |
| App Store | A customer review with a star rating for your own app | Reviews created in the last 30 days | 100 |
| Google Play | A production Android review with a written comment | Reviews created or edited in the last 7 days | 100 |
| Google Sheets | An appended row from mapped columns | From row 2 | 100 |
| Linear | A team issue, optionally filtered to one label | Issues updated in the last 30 days | 50 |
| Jira Cloud | An issue matching a JQL filter | Issues updated in the last 30 days | 100 |
| API | One event with a stable external ID | Sender chooses | Up to 100 per request |

An admin adds a connection with the settings below. A valid configuration means the fields passed local validation. Check the first sync result and a source link to confirm access, identity and coverage. A successful sync may have zero items if the feed is quiet or only excluded records were returned.

### Slack

1. Create an internal Slack app with a bot. Grant **channels:history** for public channels or **groups:history** for private ones. Install the app and invite the bot to a dedicated feedback channel.
2. Enter the workspace subdomain (`acme` in `acme.slack.com`), the channel ID from channel details and the bot token. The subdomain builds links to original messages.
3. Check that a recent human message appears. The adapter ignores bot posts, thread replies, service events and attachment-only messages. It uses a supplied profile name when present or the Slack user ID. It does not request access to the workspace directory.

The [Slack history API](https://docs.slack.dev/reference/methods/conversations.history/) paginates from newest to oldest. During backfill Heard Often keeps the newest timestamp separately and advances the lower bound only after finishing the window. Use the API endpoint below for a bot-driven feed that already knows the actual customer.

### Zendesk

1. Enter the subdomain (`acme` in `acme.zendesk.com`). The [incremental ticket export](https://developer.zendesk.com/api-reference/ticketing/ticket-management/incremental_exports/#incremental-ticket-export-cursor-based) requires an admin identity and supports `tickets:read` for OAuth.
2. Prefer an OAuth access token and leave the email field blank. For a private installation where Zendesk API tokens are enabled, enter both the API token and admin email. See [Zendesk authentication](https://developer.zendesk.com/api-reference/introduction/security-and-auth/) for token setup and multi-customer requirements.
3. Confirm the requester and organization match the ticket. Heard Often asks Zendesk to [include related users and organizations](https://developer.zendesk.com/documentation/api-basics/working-with-data/side_loading/) and imports names and email when available. Missing profiles fall back to requester IDs. Priority maps from low, normal, high and urgent to Low, Medium, High and Critical.

The export omits the most recent minute and excludes deleted tickets. It follows Zendesk's default support scope for agent tickets. Updated tickets can enter the feed with older creation dates. Private notes, attachments and follow-up comments are outside this import.

### Intercom

1. In Developer Hub, create a private integration for the intended workspace with [Read conversations](https://developers.intercom.com/docs/build-an-integration/learn-more/authentication/oauth-scopes). The authorizing teammate's access may further limit what appears.
2. Enter the workspace ID from the Inbox URL, the access token and the [hosting region](https://developers.intercom.com/docs/build-an-integration/learn-more/rest-apis) (`US`, `EU` or `AU`). Use the actual workspace region for both API calls and Inbox links.
3. Confirm the original customer message appears. The adapter converts basic HTML to text and captures author details and tags where supplied. Outbound, known admin, bot, team and redacted opening messages are excluded. Replies, attachments and internal notes are omitted.

The connector uses [conversation search](https://developers.intercom.com/docs/references/rest-api/api.intercom.io/conversations/searchconversations) with the 2.19 API. It fixes the time window while following [pagination cursors](https://developers.intercom.com/docs/build-an-integration/learn-more/rest-apis/pagination). It overlaps the previous pass by two minutes to cover short indexing delays.

### GitHub

1. Enter the repository as `owner/repository`. To limit imports, enter a single issue label such as `customer-feedback`.
2. For public repositories you can leave the token empty. For private ones grant a fine-grained token **Issues** read access on the selected repository. See [List repository issues](https://docs.github.com/en/rest/issues/issues#list-repository-issues).
3. Confirm the issue URL and author. The adapter excludes pull requests and bot/app submissions. It imports labels and maps `bug` to Bug and `enhancement` or `feature request` to Feature request.

The connector orders results by creation and uses update time for incremental filtering. Each pass overlaps the previous start by two minutes. GitHub page numbers can shift during concurrent edits, transfers, relabeling or deletion. Check coverage against GitHub when doing a large backfill. GitHub Enterprise Server hosts and issue comments are outside this connector.

### Freshdesk

1. Enter the subdomain (`acme` in `acme.freshdesk.com`) and the API key of a dedicated agent with permission to view the relevant tickets. The connector uses [Freshdesk API key authentication](https://developers.freshdesk.com/api/#authentication). It makes read-only requests. The key itself carries the agent's permissions.
2. Check a recently updated ticket's subject, description, requester and urgency. A requester's name and email are used when supplied. A missing name falls back to the requester ID. Priority 1–4 becomes Low, Medium, High or Critical.
3. Open the ticket link to check the original conversation. The importer omits replies, deleted tickets, spam, attachments and internal notes.

The [ticket list API](https://developers.freshdesk.com/api/#list_all_tickets) charges extra API quota for including requester details and descriptions. Each page advances by update time with a one-second overlap. Numbered pages handle timestamp ties. If tickets with the same update time fill Freshdesk's 300-page limit, the connector reports the limit and keeps its previous checkpoint. The next completed pass rechecks two minutes for late changes.

### HubSpot

1. Create a dedicated access token for the account with the [feedback submission read scope](https://hubspot.mintlify.io/docs/apps/developer-platform/build-apps/authentication/scopes), `crm.objects.feedback_submission.read`. The account needs access to HubSpot feedback surveys.
2. Enter the token and optionally the numeric Hub ID to build links to the account's submission records. The adapter reads [feedback submissions](https://developers.hubspot.com/docs/api-reference/latest/crm/objects/feedback-submissions/guide) across surveys. By default it uses the contact ID when available.
3. To link the same customer across multiple tools by email, grant `crm.objects.contacts.read` and enter **Yes** for **Include contact details**. Only enable this if all workspace members may view the respondent's name, company and email. Heard Often makes one [batch contact read](https://developers.hubspot.com/docs/api-reference/latest/crm/objects/contacts/guide) per page with eligible respondents. It requests first name, last name, email and the contact's own company field. Unavailable contacts retain their IDs.
4. Compare a recent response against HubSpot. The adapter reads the standard [comment field](https://community.hubspot.com/t/feedback-submission-response-in-hubspot/115676) and [survey score and sentiment properties](https://developers.hubspot.com/changelog/upcoming-replacing-a-property-in-the-feedback-submissions-api). NPS uses 0–10, CSAT uses 0–2 and CES uses 1–7. The survey name, channel, type and score-derived sentiment become tags. Heard Often evaluates written sentiment separately so a high score can coexist with a critical comment.

Custom surveys with a recognized standard question use that scale. Other custom surveys contribute standard comment text only. Arbitrary custom answer properties are outside this import. The [CRM search API](https://developers.hubspot.com/docs/api-reference/latest/crm/search-the-crm) uses a read-only POST with a fixed creation window. Each completed pass overlaps five minutes for indexing. At the search result limit Heard Often resumes from the last timestamp, retaining ties. If a single instant fills the entire limit, the sync reports the problem instead of skipping records.

### Typeform

1. Enter the form ID after `/to/` in the form URL and a token with [responses:read](https://www.typeform.com/developers/get-started/scopes/) for that form. Set the [responses data center](https://www.typeform.com/developers/get-started/responses-data-center/) to `US`, `EU` or `EU2`. EU2 is for accounts using `api.typeform.eu`.
2. By default, Heard Often joins long-text answers and reads the first native NPS question. To import a specific text or choice answer, enter its field ID or reference in **Feedback field**. For a different scale, specify a numeric question's ID or reference, score type and maximum. A typical five-point satisfaction survey uses `CSAT` and `5`. See [Typeform field types](https://www.typeform.com/developers/create/reference/create-form/) and [response examples](https://www.typeform.com/developers/responses/reference/retrieve-responses/).
3. Confirm a known submission and its score. The adapter reads an email answer and recognized identity fields such as `name`, `first_name`, `last_name`, `company` and `segment` from hidden fields or references. Review the form for personal information before connecting it.

Unmapped numeric answers, payment details, file links, partial submissions and unrelated short answers stay out of the feedback text. A response with neither a selected answer nor a score produces no item. New responses [can take about 30 minutes to appear](https://www.typeform.com/developers/responses/reference/retrieve-responses/). The connector follows the [previous page token](https://www.typeform.com/developers/responses/walkthroughs) and overlaps one hour after each pass. If a mapped question changes type or scale, set up a new connection for the new form mapping.

### App Store

1. In App Store Connect, locate your app's numeric Apple ID. Use an API key with [access to ratings and reviews](https://developer.apple.com/help/app-store-connect/monitor-ratings-and-reviews/view-ratings-and-reviews). Prefer a dedicated Customer Support identity with access limited to the relevant app where available.
2. Enter the key ID and paste the private key from the downloaded `.p8` file into the password field. The base64 body alone also works. Enter the issuer ID for a team key. Leave that field blank for an individual key.
3. Check a recent review's title, text, nickname, territory and stars against **Ratings and Reviews**. The source link opens the app in App Store Connect. The external ID identifies the individual review.

Heard Often uses Apple's [official review endpoint](https://developer.apple.com/documentation/appstoreconnectapi/get-v1-apps-_id_-customerreviews). It [signs a two-minute token](https://developer.apple.com/documentation/appstoreconnectapi/generating-tokens-for-api-requests) on the server, scoped to the reviews GET request for one app. Treat the original private key as sensitive even with this request restriction. The adapter requests newest reviews first and follows the returned cursor. A one-day overlap catches some publication delays. Reviews published later can be missed. This feed covers customer reviews accessible to your account, excluding developer replies and aggregate star-only counts.

### Google Play

1. [Enable the Google Play Developer API](https://developers.google.com/android-publisher/getting_started) and create a dedicated Google Cloud service account. In Play Console invite its email for the app you want to import. Google requires the **Reply to reviews** permission even to read reviews. This credential can post replies, so limit its access to the intended app. Heard Often only lists reviews.
2. Enter the Android package name, such as `com.acme.app`, and paste the entire downloaded service account JSON key. Treat the file like a password. Heard Often keeps the required key material encrypted with the source configuration. For each page it exchanges a five-minute [signed assertion](https://developers.google.com/identity/protocols/oauth2/service-account) for an access token using the `androidpublisher` scope.
3. Compare a recent written review to Play Console. Heard Often keeps the original text, star rating when supplied, author name when public, version, locale and the time of the user's last edit. The link opens the app listing with the review ID. It omits device metadata and developer replies.

Google's [reviews API](https://developers.google.com/android-publisher/reply-to-reviews) only exposes **the past week** of new or changed production reviews containing a comment. Star-only ratings and pre-release feedback are unavailable. Heard Often [pages through reviews](https://developers.google.com/android-publisher/api-ref/rest/v3/reviews/list) from newest to oldest and overlaps the next pass by one hour. After a long interruption, use Play Console's review export for missing history. Reuse each review ID as the external ID when preparing a historical import and check for duplicates across feeds.

### Jira Cloud

1. An Atlassian organization admin with centralized user management creates a dedicated [service account OAuth credential](https://support.atlassian.com/user-management/docs/create-oauth-2-0-credential-for-service-accounts/) with the `read:jira-work` scope. Grant the account **Browse projects** for the relevant projects and issue-level access where applicable. Use the client ID and secret from this credential. Personal API tokens and browser-based OAuth apps are unsupported.
2. For `acme.atlassian.net` enter `acme`. Test a single-line JQL filter such as `project = HELP AND labels = feedback` in Jira, then paste it without `ORDER BY`. Limit it to issues all Heard Often members may read. Keep the filter stable during the import. Changing projects or filters requires a separate connection.
3. Check that an issue link opens in the right project. Heard Often collects the summary, plain text from the [description](https://developer.atlassian.com/cloud/jira/platform/apis/document/structure/), original creation time, reporter details where visible, labels and component names. It recognizes common issue types and priorities. The reporter can be a teammate submitting feedback on a customer's behalf. Comments, attachments, worklogs and custom fields stay in Jira.

Heard Often resolves the [site's cloud ID](https://support.atlassian.com/jira/kb/retrieve-my-atlassian-sites-cloud-id/) without credentials. It exchanges service credentials with Atlassian and sends the access token to the [enhanced JQL search API](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issue-search/#api-rest-api-3-search-jql-post). This read-only POST groups the filter in parentheses, bounds the [updated time](https://support.atlassian.com/jira-software-cloud/docs/jql-fields/) and orders results by update time and key. A five-minute overlap allows for search indexing. Issues use the stable numeric Jira ID, so changing a key or editing an issue cannot create a second copy on that connection.

### Google Sheets

Use a dedicated, append-only file with a header in row 1. One row is one response. Keep stable, unique IDs as plain text. Include written feedback, a rating or both. For Google Forms, connect the response tab only if it has a stable ID and the desired columns. A row number or an editable timestamp can collide or change. If necessary, prepare a dedicated tab with an immutable form response ID upstream.

1. Enable the Google Sheets API in the service account's project. Share the dedicated spreadsheet with that account's email as a **Viewer**. The [service account](https://developers.google.com/identity/protocols/oauth2/service-account) should have access only to the intended files. Google authorizes a [scope](https://developers.google.com/workspace/sheets/api/scopes) for the file, so a tab is not an access boundary.
2. Select **Google Sheets** in Integrations. Enter the ID between `/d/` and `/edit` in the spreadsheet URL, the exact tab name and the service account JSON. Assign each field to a different column from A to ZZ. For example, assign ID to A, feedback to B, company to D and rating to F. Leave other columns blank. Choose NPS (0–10), CSAT (1–5), CES (1–7) or Stars (1–5) when using ratings.
3. Use ISO dates such as `2026-10-12` or `2026-10-12T15:30:00+05:30` formatted as plain text. Otherwise leave the date unmapped to use the import time. Use comma-separated tags. A feedback row may include a source link. Use a link appropriate for everyone on the team.
4. Check the first rows and the connection's History. The server requests tab metadata and uses a [batch read](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/batchGet) for the mapped columns with `spreadsheets.readonly`. It reads formatted cell values. Formula errors, bad dates, invalid ratings and missing IDs stop the whole page. Correct the indicated row and retry.

Keep appending below the last response. Do not sort, replace, insert before the saved position or leave large empty gaps. A partial page advances to the last populated response. An empty page waits at its starting row. Changes behind the cursor are ignored. Repeated IDs within a page are rejected. Repeated IDs from earlier pages follow normal ingestion deduplication. Renaming a tab, recreating it with a different ID or shrinking the grid past the cursor can stop a feed. Preserve the original mapping when rotating the key.

### Linear

Use a read-only personal API key with access to a dedicated feedback team. Paste the team's model UUID and optionally one label name. Heard Often calls the [Linear GraphQL API](https://linear.app/developers/graphql) with the raw personal key, reads issues in descending update order and follows [cursor pagination](https://linear.app/developers/pagination). It starts with 30 days, takes 50 issues per page and overlaps completed scans by two minutes. The optional label filter checks the first 20 labels on each issue. A quiet page can still have a continuation. Titles, descriptions and links can contain internal details. Issue authors may be staff, so they do not automatically count as customers. Outbound ticket creation uses a [separate connection](decisions.md).

### Custom webhook

Use **Integrations → Custom webhook** when a form, help desk or automation service can POST JSON with a Bearer header. Paste one representative event without secrets, review the suggested nested paths and inspect the report preview. The sample values stay in the browser. The server stores an encrypted mapping with the connection. Map a stable event ID plus a comment or a score. Verify the rating scale. Map optional contact information only when every team member may read it. Use **Edit mapping** for future deliveries. Existing feedback stays unchanged.

Send events to the same write-only endpoint below. Use the returned key for that connection. Validate third-party signatures in a trusted intermediary if the provider cannot send a private Bearer token. Never put this key in a browser form, portal URL or widget.

## Send events from another tool

An admin creates an API source and copies its key once into the sending service's secret store. Use one key per feed. Keep keys out of browser code, URLs and logs. Send JSON from a server to `POST /api/v1/feedback` with `Authorization: Bearer <source-key>` over HTTPS. The key authorizes intake for that source only. Rotating it makes its predecessor invalid immediately.

This PowerShell example uses the environment variables `HEARDOFTEN_URL` and `HEARDOFTEN_SOURCE_KEY` in the caller's process. It submits two fictional records. Run against a test source and repeat the same request to verify duplicate handling.

```powershell
$headers = @{ Authorization = "Bearer $env:HEARDOFTEN_SOURCE_KEY" }
$body = @{
  items = @(
    @{
      externalId = 'survey-8042'
      text = 'Could I schedule a weekly CSV export for Finance?'
      person = 'Mira'
      company = 'Horizon'
      segment = 'Mid-market'
      rating = @{ kind = 'NPS'; value = 8; max = 10 }
      tags = @('renewal', 'finance')
      url = 'https://example.com/surveys/8042'
    },
    @{
      externalId = 'survey-8043'
      text = 'Our team needs automatic weekly CSV exports.'
      person = 'Noah'
      company = 'Skylark'
    }
  )
} | ConvertTo-Json -Depth 5
Invoke-RestMethod -Method Post -Uri "$env:HEARDOFTEN_URL/api/v1/feedback" -Headers $headers -ContentType 'application/json' -Body $body
```

Send one object, an array or an object with an `items` array. The service accepts 1–100 records per call, a JSON body up to 3 MiB and 600 attempted records per source per minute. One invalid record rolls back the whole batch.

| Field | Meaning |
| --- | --- |
| `externalId` | Required stable ID, up to 300 characters. `id` is accepted as an alias. Use strings for large numbers and leading zeros. Scope IDs within the feed, e.g. `survey-8042`. |
| `text` | Feedback up to 20,000 characters. Required unless the event has a rating. |
| `rating` | Optional object with `kind`, `value` and `max`. Keep the survey's actual scale. |
| `title`, `person`, `company`, `email` | Optional subject and customer identity, up to 300 characters each. |
| `segment`, `tags` | Optional segment up to 100 characters and up to 20 tags of 60 characters each. |
| `url` | Optional HTTP or HTTPS link to evidence, up to 2,048 characters without embedded credentials. |
| `createdAt` | Optional ISO 8601 timestamp with timezone, such as `2026-05-09T10:15:00Z`. Defaults to receipt time. |
| `category`, `area`, `sentiment`, `urgency` | Optional exact values from [the workspace taxonomy](../shared/model.js). Omit them to let Heard Often classify the record. |

An accepted batch returns `created`, `duplicates` and `results`. Each result contains an internal `id`, `duplicate` flag and `themeId`, which may be null. Expect HTTP 201 when any item was added and 200 when all items were replays. Correct input on 400, check the active key on 401, split large payloads on 413 and honor `Retry-After` on 429. After a timeout, replay with the same IDs.

The endpoint takes the normalized fields above. For a tool's native webhooks, validate that tool's signatures in your own trusted service, then map and forward the event. A Heard Often source key alone does not authenticate third-party webhook signatures.

## Scores and written feedback

Each record accepts one rating. NPS requires a whole number from 0 to 10 with maximum 10. Stars requires a whole number from 1 to 5 with maximum 5. For CSAT, CES and Score the value can be fractional between zero and the maximum. The maximum must be an integer from 1 to 100. For a custom scale whose direction is unclear, use `Score`. Keep the source's original range so the team can compare like scales.

A score without a comment is displayed using a short label such as `NPS 8/10`. Heard Often flags it as score-only so repeated numeric responses do not create false themes. A score accompanied by the customer's own words stays available for theme matching. Replaying a score-only item with the same ID does not add a later comment. Send the completed response when possible.

## Operations and limits

- The running server polls enabled pull sources. The first attempt is scheduled after 30 seconds. Subsequent pages are due after 65 seconds during a backfill and otherwise after 15 minutes. A 15-second scheduler tick and other pending feeds can add delay. Timers resume from the database after restart.
- Each sync imports one page and saves its cursor in the same transaction. On failure the previous cursor remains available. A transient network or server error can be retried once. Rate limits defer to the provider's wait time. Failed scheduled attempts back off up to one hour, or longer if the provider requests it.
- Google Play and Jira Cloud exchange credentials for each page and discard the access token after use. If the provider rejects a continuation with HTTP 400, Heard Often retries the same scan from the first page once. Already imported records count as duplicates. A second rejected continuation within 15 minutes pauses the retry and shows an error.
- Entries are unique per connection and external ID. Replays preserve the first record and later teammate edits. Source edits and deletions do not update previously imported copies. Separate connections can contain copies of the same report. A theme groups evidence without deleting it.
- Google Sheets validates rows strictly. Other native pulls clip overlong text to 20,000 characters and append an ellipsis within that limit. Open the original link to read the full message. They retain up to 20 tags. Attachments are never downloaded. Direct API calls reject oversized input instead of clipping it.
- Keep a connection attached to a single account, channel or repository. Reauthorize against the same target to preserve progress. For a different target or filter use a new source. Pause unused connections and revoke their credentials at the provider.
- Requests go only to fixed provider endpoints over HTTPS. Redirects are disabled. Each request has a 12-second timeout and an 8 MiB decoded response limit. Rate or access errors show a local message without the provider's response body.
- The [connector tests](../test/connectors.test.js) use recorded request assertions and synthetic provider responses. Run `node --test test/connectors.test.js` from the app directory. Confirm real access and sample coverage with your provider account before relying on the feed.
