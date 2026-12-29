# Ask Heard Often

Open **Ask Heard Often** or use **Ask Heard Often** in a theme drawer. Any signed-in teammate can research written feedback, read the original reports and prepare a brief. A question runs locally on the Heard Often server. The demo always uses local analysis.

## Investigate a decision

1. Start with a question such as “Which requests are gaining traction?”, “What did we hear from Zendesk and Slack in the last 4 weeks?” or “What are NPS detractors saying about exports?” For a literal phrase, try `"slide deck"`. Select a date range and apply workspace filters to narrow the search.
2. Expand the scope line under the question. It shows which filters and search terms Heard Often interpreted. An explicit filter overrides an inferred value for the same field. Use **Refresh** to rerun a question against current data.
3. For several topics, rank by reports, customers, companies or change. Compare report counts with the share of matching feedback. For a single topic, explore the breakdown by segment, company, source, sentiment, category, urgency or rating group. Click a bar or label to read those reports.
4. Look for a different experience alongside the lead quote. Open the quote to inspect the original. When the question implies negative or positive sentiment, an opposing quote can come from outside that inferred sentiment. The report labels it separately and excludes it from totals. Explicit filters always apply.
5. Choose up to eight excerpts with **Include in brief**. Review them, then copy the brief or download it as plain text. Each selected excerpt links back to a report that requires workspace access. Quotes in the brief retain original wording and can contain personal information. Review the file before sharing it.

The question and explicit filters are in the browser URL fragment and may remain in browser history. Brief selections and model findings live in the current view. Changing the search or refreshing it starts another brief. Generating a brief leaves the underlying records unchanged.

## What the numbers mean

- The denominator is written feedback in the selected scope. Archived reports and rating-only responses stay out of research, including all quote and model paths. Use survey results to measure the full set of ratings.
- A report counts once, even with secondary links. A selected theme wins when eligible, otherwise the primary theme leads. Unlinked reports are grouped by product area. An unlinked area can contain unrelated issues.
- Identified customers use email when available, otherwise a usable name and recorded company. Anonymous reports remain in volume. Company counts combine configured aliases. Several reports from one customer can carry different sentiments.
- A rolling period includes today so far in the viewer’s time zone. Its baseline is the preceding equal number of calendar days. Questions can specify one to 365 days. A week means seven days, a month thirty days, a quarter ninety days and a year 365 days. Trend questions default to thirty days. Change equals the current report count minus the previous report count. A source outage, a recent import or different coverage can move counts independently of demand.
- The English question parser recognizes common intents, segments, source names after “from”, “via” or “through”, rating groups and selected time expressions. It checks up to twenty distinct search terms against text, saved team translations, subject, linked theme titles, tags, area, category and company. It normalizes common variants, requires at least 65% of terms and favors report text over theme or label matches. Quoted phrases must appear in the subject, body or saved translation after case and whitespace normalization. Citations keep the original wording.
- If [local semantic ranking](semantic.md) is enabled, unquoted searches may also match through a linked theme. The worker considers up to 64 eligible themes. A score of at least 0.68 can admit a semantic match without sufficient keyword overlap. The evidence list labels those reports. If the worker fails, keyword search continues.
- Results reflect recorded feedback and its current labels. A related theme can include comments that do not directly answer the question. Search cannot infer causes, population prevalence or statistically significant changes. Verify surprising findings in the original reports.

## Optional model analysis

Server operators configure one or more trusted providers. An administrator sets the [workspace AI policy](ai-policy.md), chooses a configured provider, approves sources and decides whether editors can request analysis. Viewers cannot send requests. Without configuration, Heard Often runs locally. The demo offers only a simulator.

| Server environment variable | Meaning |
| --- | --- |
| `HEARDOFTEN_ANALYST` | Set to `mini-codex`, `mini-claude` or `openrouter`. Leave unset for local research only. |
| `HEARDOFTEN_ANALYST_PROVIDERS` | Optional comma-separated list of additional server integrations, such as `mini-codex,openrouter`. Only valid configurations appear. Without a saved policy, a configured provider is available to admins through explicit confirmation. |
| `HEARDOFTEN_MINI_PATH` | For Mini, specify the absolute path to a trusted Mini JavaScript module exporting `AgentRuntime`. Mini is distributed separately. Only installations nested inside Mini can use the legacy default of `../../src/index.js` relative to the analyst server module. |
| `HEARDOFTEN_MINI_MODEL` | Optional specific model for the selected Mini CLI. The selected CLI chooses its default model when omitted. |
| `HEARDOFTEN_OPENROUTER_KEY` | OpenRouter API credential, supplied through the server’s secret manager. Keep it out of browser configuration and source control. |
| `HEARDOFTEN_OPENROUTER_MODEL` | An explicit `vendor/model` identifier that supports strict JSON schema. An optional `:free` suffix is accepted. Automatic routers and online variants are disabled. |

For Mini, provision the trusted harness, its dependencies and the selected official CLI in the server account. Sign in through the CLI using an approved account. A portable Mini module can supply the JavaScript runtime dependencies. It still needs the selected CLI. Heard Often loads the module only after an approved request. It does not host the Mini HTTP bridge.

For example, in a PowerShell session with Mini and Codex CLI already configured, run the following from the Heard Often directory after building. Replace the example path with your installed module.

```powershell
$env:HEARDOFTEN_ANALYST = 'mini-codex'
$env:HEARDOFTEN_MINI_PATH = 'C:\tools\mini\src\index.js'
npm start
```

For OpenRouter, Heard Often uses [Chat Completions](https://openrouter.ai/docs/api/api-reference/chat/create-a-chat-completion) with [strict structured output](https://openrouter.ai/docs/guides/features/structured-outputs). It requires support for the supplied parameters and disables backup providers in [routing settings](https://openrouter.ai/docs/guides/routing/provider-selection). The provider may charge the configured account. Check the organization’s approved models and data handling arrangements before enabling it.

## Disclosure and validation

1. Select reports. Under an active policy, **Analyze with AI** can immediately send the masked selection. Check the provider before clicking. Older installations retain **Review for AI** until an admin saves the first policy.
2. Heard Often uses temporary excerpt labels and omits metadata such as record IDs, source fields, CRM details and internal notes. It attempts to replace known names, company aliases, emails, links, handles, phone-like numbers, common secret patterns and configured phrases. Research excerpts can include up to 1,000 characters per report. **Masking can miss sensitive information.** When a preview is required, use **Hide phrase** to remove a literal phrase from the payload.
3. For flagged requests in Restricted AI, editors select **Request approval** and an administrator reviews the exact masked text in **AI review**. Administrators can confirm their own sensitive request directly. Other eligible requests run without extra approval. Interactive preview tickets expire after five minutes, are single-use and are tied to the user, task, policy version and workspace. Source versions are checked before and after generation. A local Mini CLI can contact its own model service.
4. Each response can contain up to four short English interpretations. The server validates the excerpt labels, checks that every quoted substring occurs verbatim in both the reviewed excerpt and the original report, checks for vocabulary overlap, and rejects digits and common quantity claims in model-written text. The server computes all report statistics independently. Exact citations establish provenance. A human still needs to check whether each interpretation follows from its quote.
5. The service accepts one model request at a time with a 90-second deadline, no automatic retries and no provider switching. A timeout or cancellation cannot retract information already delivered. Check the provider’s usage before retrying an uncertain request. Changing a selection clears prior interpretations.

## Generate theme proposals for selected reports

In **Feedback** select two to thirty active written reports and choose **Suggest themes**. Local comparison works without credentials. Eligible users can choose **Group with AI** for up to eight. The workspace policy governs automatic sending and sensitive review. The same masking and disclosure limitations apply as for research.

The model can propose up to four groups. A report can appear in only one group per response. Each suggestion needs at least two exact quotations within the selected text. Repeated reports by one known person do not qualify. Groups relying on anonymous posts from the same source alone also fail. Reports without a strong match can stay outside all proposals. A malformed return, reused quote reference, unsupported numeric summary or fabricated excerpt aborts validation. Matching quotes prove provenance, while the interpretation remains a human decision.

Review each group, edit its description and remove weak evidence. Verify the title against existing work. Explicitly check the groups to create. A second server operation validates the versions and saves the approved groups together. Existing primary links are retained. Sending a request alone never creates, merges or reclassifies reports.

## Translate and classify one report

Eligible users can select **Translate & classify** on a written report. This action can immediately send the full masked report under the workspace policy. Archived and rating-only reports are excluded. The demo simulator demonstrates labels without translation.

1. When a preview is required, review the **entire masked comment**. Use **Hide phrase** if a sensitive value remains visible before requesting approval or confirming the send.
2. Compare the original and draft side by side. The highlighted passage is the original-language evidence selected by the model. A draft must cite an exact passage in the preview and the original, use standard Heard Often labels and preserve the digit groups and privacy markers in the reviewed text. Already-English reports may return classification suggestions alone. Truncated or invalid output is discarded. Even a valid draft can mistranslate meaning, omit context or suggest inappropriate labels.
3. Edit the proposed English text, category, urgency, product area or sentiment. Custom workspace categories and areas are available to the reviewer. Redaction markers stay in the proposed text unless you edit them. A previous team translation can be inspected before replacing it.
4. Check only the fields to save and choose **Apply**. Every field starts unchecked. A version conflict requires a fresh review. The original text stays intact, and applying suggestions leaves ownership, theme links and review status unchanged. Cancel to discard the draft without an update.

These interactive edits are separate from [automatic triage](ai-policy.md). For new reports, verified drafts that pass the agreement and safety checks can update eligible fields automatically.

Run `node --test test/analyst.test.js` from the Heard Often directory to exercise the local analysis and mocked Mini and OpenRouter paths. These tests use synthetic records and an in-memory database. They require no credentials, plan usage, external requests or listening server.
