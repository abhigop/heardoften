# Set an AI policy for your team

Use **AI policy** as an administrator to decide which reports can go to a model provider. A team can search, classify and group feedback on its own server without setting up a provider.

## Choose how reports are handled

| Mode | What happens to an eligible request |
| --- | --- |
| Local only | Heard Often keeps processing on its own server. Provider requests and automatic provider triage are disabled. |
| Automatic AI | Heard Often masks approved inputs and can send them to the selected provider without waiting for an administrator. This includes inputs that contain sensitive terms. |
| Restricted AI | Heard Often holds potentially sensitive inputs for administrator review. Other approved inputs can proceed without individual approval. |

In the demo, the only provider is a local simulator. Its activity and budget entries illustrate the policy. It makes no external requests, incurs no provider charges and does not generate translations.

A team upgrading with an existing provider configured retains its previous workflow until an administrator saves a policy. Only administrators can use that provider and every request needs confirmation. Automatic triage stays off. With no configured provider, the workspace starts in local mode.

## Enable a provider

1. Have the server operator configure the [provider and model](analyst.md). A Mini CLI can contact a remote service. Check your organisation’s agreement with the chosen provider before sending data.
2. Select a mode, provider and model. A saved policy applies to that exact combination. If the server stops offering it, requests are blocked until an administrator chooses an available combination or switches to local mode.
3. Select at least one source. Start with a source containing fictional reports. Add production sources only after reviewing their data and permissions.
4. Decide whether editors can request analysis. Viewers cannot send reports to providers. Only administrators can manage the policy and view the activity log. Automatic triage runs as a workspace service under the policy’s own permissions.
5. Review masked phrases, monthly limits, the confidence threshold and the automatic triage switch. Confirm the policy and save. A second administrator with an older version must reload before saving changes.

**To pause provider access**, save Local only. The policy retains the chosen sources and settings for reference. Editor access and automatic provider triage turn off. Changing the policy cannot recall an excerpt a provider already received.

## Source boundaries

Manual entries, CSV and transcript imports, and the customer portal are separate source choices. CSV and transcript imports share a single choice. Each survey campaign and each connector has its own identity. A newly created connection needs its own approval.

Heard Often checks the stored origin of each report. A CSV row named “Slack” remains a CSV import. Approving one Slack connection does not approve a different Slack connection. If a selection mixes permitted and excluded sources, the whole provider request is blocked. Use local analysis or select eligible reports only.

## Masking and sensitive content

Heard Often applies built-in masking and up to 50 additional literal phrases. Use one phrase per line, each 1 to 160 characters long. Matching ignores case. Punctuation is literal, so a period matches a period. Include spelling variants separately. A short word may hide part of a longer one.

Restricted mode looks for indicators including privacy markers, contact details, credentials, identity documents, payroll, financial details, medical information and custom masked phrases. The checks are heuristic and can miss sensitive information, especially in unfamiliar formats or languages. A mask can also hide text needed for a useful quote. Keep high-risk sources local if sending an excerpt would be unacceptable.

The policy stores custom phrases in the workspace database. Use project and client aliases where appropriate. Never enter credentials as masked phrases. Secure database files and backups as described in the [deployment guide](deploy.md).

## Triage confidence

Automatic triage can classify incoming written reports and prepare translations. It uses a score from 0 to 100 to decide whether a verified suggestion can be applied. The score adds points when the model’s label agrees with Heard Often’s local classifier on the translation or original report.

| Label | Agreement points |
| --- | ---: |
| Category | 35 |
| Product area | 30 |
| Urgency | 20 |
| Sentiment | 15 |

An “Other” category or area earns no points for that field. The default threshold is 85. Agreement on category, area and urgency reaches 85. This score measures agreement and cannot establish translation accuracy. Conflicting sentiment, an unresolved category, a competing translation, unsupported critical urgency and a downgrade of a high or critical report can still force human review. A team translation takes precedence. An existing theme can receive a strong match without merging two themes.

## Review and recovery

Only eligible new written reports enter the queue. There is no automatic backfill. Heard Often preserves original text, explicit classifications, routing decisions and reviewed work. Drafts below the threshold or in conflict go to **AI review**. Administrators and editors can inspect the proposed fields before applying or dismissing a draft. Approval to send a sensitive report is separate from accepting a draft. Theme merges, customer publication and ticket creation still require human action.

Pending jobs survive a restart. An interrupted call becomes a failed job. Check usage before retrying it. A retry reserves another attempt and sensitive requests require fresh approval. Changing the policy closes pending jobs, held approvals, failed retries and review drafts. An in-flight call can still be billed, but its results cannot be applied under the new policy. Restoring a backup closes outstanding jobs and switches saved policies to Local only.

The queue stores references, masked inputs needed for review or retry, and verified results. A draft can include a translation or original quote. Protect the database as customer data. Inputs are cleared on completion or dismissal. Administrators can see every request. Editors see their own requests and shared triage results. Only administrators can inspect held outbound payloads in the queue.

## Budget and activity

The workspace has one monthly allowance shared across providers, users and automatic tasks. Each dispatch reserves one request and a fixed amount set by the administrator. A grouping request for several reports uses one reservation. Automatic triage of individual reports reserves separately for each dispatch.

| Setting | Starting value | Allowed range |
| --- | ---: | ---: |
| Monthly requests | 500 | 1 to 100,000 |
| Monthly budget in USD | $25.00 | $0.01 to $100,000.00 |
| Reserve per request in USD | $0.05 | $0.01 to the monthly budget |

For example, with a $10 monthly budget and a $0.05 reserve, the budget allows 200 requests. A request limit of 150 caps that month at 150. Lowering a limit below current usage blocks further requests. Changing the reserve only affects future requests. Switching providers or restarting the service preserves the totals.

**The budget is a reservation estimate.** Actual cost depends on provider pricing, model and request size. Set a conservative reserve and use provider-side spending controls to enforce a monetary limit. A failed, timed-out or interrupted call still consumes its reservation because a provider may have received it. Requests refused before dispatch consume no reservation. Totals reset at the start of each UTC calendar month.

The administrator view shows the latest 100 activity entries. They include time, actor, provider, task, status, report count and reserved amount. The ledger records status descriptions without prompts, source text or provider responses. Older entries remain in the workspace database. Protect them under your organisation’s access and retention practices.
