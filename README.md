# Heard Often

**Discover what your customers keep asking for.** Heard Often is open-source, self-hosted voice of the customer software. Collect feedback from 12 tools, group related reports into one work item and follow up with customers when a fix ships.

[Product website](https://heardoften.com/) · [Download a release](https://github.com/abhigop/heardoften/releases/latest) · [Illustrated tour](output/pdf/heardoften-guide.pdf) · [Install for a team](docs/deploy.md) · [Connect a source](docs/connectors.md) · [Contribute](CONTRIBUTING.md) · [Security](SECURITY.md)

![Heard Often overview showing the rise in reports of slow dashboards, a volume chart, sentiment and sources. All data is fictional.](docs/overview.png)

For example, three reports about slow dashboards can become one issue. See which customers are affected, inspect each original quote and give the issue an owner.

**[Try it in your browser](https://heardoften.com/demo/)** with fictional data. No installation or account needed. Add a sample report, review the matching theme and change its status. Reload to start over. Keep real customer data in your private workspace.

**[Send feedback privately](https://heardoften.com/feedback/)** or [report a public issue](https://github.com/abhigop/heardoften/issues/new/choose). To run your own site, demo and private feedback inbox, see the [website guide](https://github.com/abhigop/heardoften/tree/main/website).

## Try it locally

Use **Node.js 24**, Git and npm. The demo needs no API keys or AI subscription. Skip the first two commands if you already have the source.

```sh
git clone https://github.com/abhigop/heardoften.git
cd heardoften
npm ci
npm run build
npm run demo
```

Open [the local demo](http://127.0.0.1:47838/). It contains 667 fictional reports from six sources and 16 existing themes. It creates a local administrator session and supports switching between sample accounts. **Never use the demo for private data, credentials or external team access.** Changes persist across restarts.

On Windows, after the build, double-click [Open Heard Often.cmd](Open%20Heard%20Often.cmd) or run `npm run open`. This starts or reuses the demo and opens Firefox. It enables the optional model if its files are already provisioned. [Stop Heard Often.cmd](Stop%20Heard%20Often.cmd), `npm run stop` or Ctrl+C in the foreground terminal stops the demo. Use `npm run dev` to rebuild and start it from a terminal.

**Ready-to-run archive.** Download [heardoften-runtime.zip](https://github.com/abhigop/heardoften/releases/latest/download/heardoften-runtime.zip), extract the entire folder. With Node.js 24 on your PATH, start the fictional demo with `node server/main.js --demo` or double-click **Open Heard Often.cmd** on Windows. Start a blank team server with `node server/main.js` or **Start Team.cmd**. This edition includes runtime dependencies. Use the source edition for development, automated tests, optional model provisioning or Docker.

## What you can do

Imagine one customer messages support twice about a slow dashboard and three others mention it in a survey. Link all five reports to the same theme. Check how many people and companies are affected, read their words and decide whether to prioritise the problem.

- **Collect** support tickets, app reviews, transcripts, customer votes and survey results. [Connect an API or webhook](docs/connectors.md) to bring in your own sources.
- **Review** suggested themes, keep false matches out and route reports to the right teammate. [Search the evidence](docs/analyst.md) locally, with optional model assistance.
- **Decide** what fits the next release. [Compare reach, effort and capacity](docs/decisions.md), draft a ticket and record why the team chose the work.
- **Follow up** through the [customer portal](docs/portal.md). Customers can tell you if the problem persists.

Heard Often runs as one Node.js service backed by SQLite on persistent local storage. The React interface and API share one origin. All members of a workspace can see its reports. Read the [access guide](docs/auth.md) before importing customer data.

## A five-minute walkthrough

The [illustrated guide and sample decision brief](output/pdf/heardoften-guide.pdf) are included in both editions. Open the PDF alongside the demo to follow one workflow from investigation through customer confirmation.

The links open the local demo. Start with its fictional data to explore as an administrator or switch accounts to see another teammate’s queue.

| What to try | Where to look |
| --- | --- |
| Find a problem picking up speed | [Overview](http://127.0.0.1:47838/#/overview) shows rising themes, report volume and sentiment. Inspect a chart point or open a theme to see its evidence. |
| Trace individual reports | [Feedback](http://127.0.0.1:47838/#/feedback) supports phrases, field-specific search, exclusions and date ranges. Try `source:Slack -login`. Save a view, track it or share the query with a teammate. |
| Group repeated problems | Select two or more written reports and choose **Suggest themes**. Review the actual customer statements, remove weak matches and approve the groups to create. Check [Themes](http://127.0.0.1:47838/#/themes) for unlinked patterns. |
| Compare customer impact | [Companies](http://127.0.0.1:47838/#/customers?tab=companies) supports aliases, account owners, renewals and ARR. [Ask Heard Often](http://127.0.0.1:47838/#/ask) retrieves relevant quotes and counterexamples. |
| Decide what to build | Move work on the [board](http://127.0.0.1:47838/#/themes?layout=board). Compare [RICE estimates](http://127.0.0.1:47838/#/themes?layout=plan) against capacity and save a shortlist URL. Open a theme to draft a tracker ticket. |
| Let a customer take part | Open [Customer portal](http://127.0.0.1:47838/#/collect) and choose **Open portal**. Follow or vote on a public idea, send a private comment and keep its receipt. Try a [survey](http://127.0.0.1:47838/#/surveys) as a separate campaign. |
| Close the loop | [My work](http://127.0.0.1:47838/#/work) brings together reviews, mentions, tracked topics, renewals and follow-ups. Record an external check-in or reply on a private receipt. |
| Show the result | Compare [release outcomes](http://127.0.0.1:47838/#/insights?tab=outcomes), inspect [data quality](http://127.0.0.1:47838/#/insights?tab=quality) and save or print an internal [decision brief](http://127.0.0.1:47838/#/insights?tab=briefs). |

Use Ctrl+K or ⌘+K for workspace search and actions. Press N to capture feedback. Use J and K in a report to move through a filtered inbox.

[Product research](docs/product.md) explains the design choices and measurement limits. The [decision guide](docs/decisions.md) covers search syntax, estimates, sharing, follow-ups and writing to a tracker.

## Run a private team workspace

```sh
npm start
```

This starts a separate, empty [team workspace](http://127.0.0.1:47839/) with no default user. On first run, use the private token in `data/team/setup-token.txt` and choose the workspace name, admin identity and password. Use **Team → Invite teammate** to create a single-use, 72-hour invitation. Share it through a private channel. Every member can see every report and customer identity in this workspace. Roles control editing and administration.

The default URLs work only on the local machine. For access from other devices use one private HTTPS origin, a reverse proxy with the original Host header, and persistent storage. Set `PUBLIC_ORIGIN` to that exact HTTPS origin without a trailing slash. Only expose the proxy to the intended users. The [deployment runbook](docs/deploy.md) covers Docker Compose, native deployment, proxy settings, backup, restore and upgrades. The [account guide](docs/auth.md) covers team access and session limits.

Stop a foreground instance with Ctrl+C. For a detached local team server use `npm run stop -- --team`. For Compose, use `docker compose stop`. The local stop helper is disabled behind a configured public origin.

| Setting | Default and purpose |
| --- | --- |
| `PORT` | 47838 in demo mode, 47839 in team mode |
| `HOST` | 127.0.0.1. Demo always uses loopback. Team access on another interface requires `PUBLIC_ORIGIN`. |
| `DATA_DIR` | App-local `data` folder. Each mode has a separate directory. |
| `SETUP_TOKEN` | Optional first-admin token override. By default the server generates a random local file. |
| `HEARDOFTEN_KEY` | Optional 64-character hexadecimal encryption key for pull credentials, webhook mappings and ticket destinations. By default the server creates `encryption.key` in each data folder. Keep a separate protected backup. |
| `HEARDOFTEN_SEMANTIC` | Set to 1 after [local model setup](docs/semantic.md) to add meaning-based suggestions. Rule-based classification and grouping always work offline. |

## Intelligence and disclosure

The English classifier, routing, report search and evidence retrieval run locally by default. The optional [local semantic model](docs/semantic.md) adds meaning-based suggestions and needs a separate download. If it is absent, matching falls back to the built-in classifier.

For a private deployment, an operator can set `HEARDOFTEN_ANALYST` to `mini-codex`, `mini-claude` or `openrouter`. The [analyst guide](docs/analyst.md) covers credentials, model choice, masks and limitations. Mini requires a separately installed runtime, `HEARDOFTEN_MINI_PATH` and a provisioned CLI. OpenRouter requires an approved model and key. An administrator sets a [workspace AI policy](docs/ai-policy.md) once. Automatic AI processes eligible masked feedback without a separate approval. Restricted AI holds potentially sensitive excerpts. In Local only, nothing is sent to a model provider. Masking can miss personal information. The demo uses an offline simulator only.

### Try the automation safely

1. Open [AI policy](http://127.0.0.1:47838/#/automation) in the fictional demo. Choose **Restricted AI**, select **Manual entries**, leave automatic triage enabled and confirm the simulated policy.
2. Choose **Add two sample reports**. In [AI review](http://127.0.0.1:47838/#/ai-review), the crash report runs automatically. A payroll request waits for an admin. Inspect its masked text and approve or dismiss it. Check **AI policy → Activity log** for the outcome.
3. Explore the [weekly digest](http://127.0.0.1:47838/#/insights?tab=digest). It compares completed weeks, flags emerging issues and links back to the evidence. [How the digest works](docs/digest.md).

In a team workspace, approve the provider, sources, editor access, masks and monthly limits before enabling automation. Only new eligible reports enter the persistent queue. A fixed reserve per attempt limits dispatches. Actual charges can differ, so use a provider spending cap too. [Review and recovery](docs/ai-policy.md) cover uncertain drafts, interruptions and policy changes.

## Collect feedback

The [connector reference](docs/connectors.md) covers configuration, permissions, retry behavior and limits for all twelve pull connectors.

| Sources | Collection |
| --- | --- |
| Support and conversations | Intercom, Zendesk, Freshdesk and Slack |
| Research and customer records | HubSpot feedback, Typeform and Google Sheets |
| Mobile reviews | App Store and Google Play |
| Engineering feedback | GitHub Issues, Jira Cloud and Linear |
| Direct collection | [Customer portal](docs/portal.md), [surveys](docs/surveys.md), QR codes and an embeddable launcher |
| Other channels | Feedback API, custom mapped JSON webhooks, CSV, [interview transcripts](docs/transcripts.md) and manual entry |

Scheduled pulls normally run every 15 minutes after backfill. Most start with 30 days. Google Play starts with seven days and Google Sheets begins at row 2. Inspect **Integrations → History** before interpreting changes in volume. A replay preserves the original record and later staff edits. Later upstream edits or deletions are not synchronized. Use [company profiles](docs/accounts.md) to combine known account aliases without rewriting evidence.

Use the **Feedback API** for other tools. Create a source in Integrations and copy its write-only key once. Send it from a trusted server. For example, a POSIX shell can use the following request with environment variables set to the team URL and the new key.

```sh
curl --fail-with-body "$HEARDOFTEN_URL/api/v1/feedback" \
  -H "Authorization: Bearer $HEARDOFTEN_FEED_KEY" \
  -H "Content-Type: application/json" \
  --data '{"externalId":"survey-24","text":"Can we schedule CSV exports?","person":"Alex Lee","company":"Example","segment":"SMB"}'
```

Retry with the same external ID to avoid double counting. The [integration reference](docs/connectors.md) covers fields, PowerShell, scopes, retry behavior and limitations. **Import CSV** accepts up to 500 rows and 3 MiB. Map columns before importing. The app validates the whole batch before committing it. Across CSV imports, use unique source-qualified external IDs, or omit IDs to deduplicate identical mapped rows.

Use **Routing** for shared product areas, categories, tags, assignments and themes. Preview rules against current feedback. The newest matching enabled rule wins for new arrivals. Supplied values take precedence. A separate reviewed action can apply eligible changes to unreviewed older reports. See the [matching guide](docs/classification.md).

A team admin can enable **Ticket destinations** independently of read connectors. A reviewed and confirmed create action can write a real GitHub, Jira Cloud or Linear issue and trigger provider notifications. See the [ticket handoff guide](docs/decisions.md) before enabling it. Customer replies, portal publication and survey links are also intentional sharing actions.

## Community

Built by [Abhinand Gopal](https://abhinandgopal.com/) and released under the [MIT license](LICENSE). Contributions are welcome. A useful first contribution is a pair of fictional reports that Heard Often grouped incorrectly. See [how to contribute](CONTRIBUTING.md) and [how to report a security issue privately](SECURITY.md).

## Operate and verify

- `npm run check` builds the UI and runs the Node tests, including auth, ingestion, scheduling, matching, conflict handling and backup recovery.
- `npm run test:browser -- --axe` uses installed Google Chrome and separate in-memory servers for the product walkthrough, mobile layouts, two independent sessions and accessibility checks.
- `npm run test:journeys -- --axe` covers customer and PM workflows including receipts, surveys, imports, search, follow-ups, group review, planning and print.
- `npm run test:ai -- --axe` exercises three AI policies, approval, simulation, the digest, mobile layouts and accessibility offline.
- `npm run test:team -- --axe` checks a fresh private workspace, customer isolation, consent, translation, group approval, ticket creation and account recovery using simulated external services.
- `npm run test:scale` checks a 10,000-report synthetic workspace with concurrent sessions. All browser checks expect an installed Google Chrome.
- `npm run backup` snapshots the team database and prints a checksum. Retain the original encryption key separately and test the [restore procedure](docs/deploy.md).
- `npm run release` creates and verifies `release/heardoften-source.zip` with source, locked dependencies, tests and documentation. The package excludes live data, secrets, local models, node_modules, build output and raw screenshots.
- `npm run release:runtime` builds the browser app, fetches locked dependencies in an isolated installation and produces `release/heardoften-runtime.zip`. Use `npm run test:runtime` to test the extracted archive in Chrome. The archive includes the JS server, browser build, operating scripts and third-party notices. Install Node.js 24 separately.
- `GET /api/health` returns the service name, demo flag and readiness response.

This is a single-workspace, single-server application for teams comfortable sharing the same evidence. The UI loads workspace records in bounded pages and then polls for changes every 12 seconds while visible. Each signed-in client still holds the complete team dataset in memory. Test representative volumes before a large rollout. Use a separate deployment for confidential teams, protect the database volume and apply your own retention and access policies. There is no built-in SSO, MFA, background email delivery or automatic tracker status sync. An operator can issue an expiring password reset through the [access guide](docs/auth.md). The [verification notes](docs/verification.md) distinguish local checks from external services requiring your own credentials.
