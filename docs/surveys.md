# Collect customer ratings with Heard Often Surveys

A survey asks one rating question and offers a follow-up based on the selected score. Each answer enters Feedback, where the team can triage it with messages from support, sales and other sources.

## Start a campaign

1. In **Surveys**, choose **New survey**. Editors and admins can create campaigns. Viewers can inspect results and test the preview.
2. Give the campaign a unique internal name. This name becomes part of its source in Feedback. Only enter a public name if you want it displayed above the survey question.
3. Choose the scale and write a question about a single experience. For example, after onboarding, ask “How easy was it to create your first project?” with the effort scale. Keep the highest score on the favorable end.
4. Customize the questions for low, middle and high ratings. Try several scores in the preview, then set the thank-you message. **Create survey** activates the campaign.
5. Use **Copy link** to share with the intended audience. **Open survey** opens the live form. Use the eye icon for a preview that never records a response. A link copied on a loopback demo works only on that computer. Use the deployed HTTPS host for real customers.

The eye icon also opens **Use as template**. This copies the questions into a new draft, useful for another customer segment or a fresh round of research. Each campaign retains its wording, scale and separate results.

**Pause** immediately stops accepting responses, including submissions from previously opened forms. **Resume** reactivates the same link. If a link has spread beyond the intended audience, choose **Manage survey link → Replace link**. Confirming revokes the old link permanently. Existing results remain attached to the campaign.

## Read the results

Select a campaign and a date range. The report uses non-archived responses dated within the period in your local time zone. A comparison uses the immediately preceding period of equal length. All time has no comparison. The report keeps campaigns and scales separate. An empty campaign displays a dash. Zero is a valid NPS.

| Type | Scale | Reported value | Low, middle, high follow-ups |
| --- | --- | --- | --- |
| NPS | 0–10 | Percentage of promoters minus percentage of detractors, rounded to a whole point | 0–6, 7–8, 9–10 |
| CSAT | 1–5 | Percentage of responses scoring 4 or 5, rounded to a whole percent | 1–2, 3, 4–5 |
| CES | 1–7, from very difficult to very easy | Mean ease rating, rounded to one decimal | 1–3, 4–5, 6–7 |
| Stars | 1–5 | Mean rating, rounded to one decimal | 1–2, 3, 4–5 |

NPS includes passive respondents in the denominator as described by [Bain](https://www.netpromotersystem.com/about/measuring-your-net-promoter-score/). The satisfaction calculation follows [Qualtrics](https://www.qualtrics.com/en-au/articles/customer-experience/what-is-csat/). The ease question and mean use [SurveyMonkey’s seven-point CES method](https://www.surveymonkey.com/learn/market-research/5-key-metrics-measuring-brand-loyalty/), with follow-up ranges matching [HubSpot’s support surveys](https://knowledge.hubspot.com/customer-feedback/how-do-i-send-a-customer-support-survey).

Select a bar or a score group to narrow the response list. Filter by theme, comments, score-only responses or requests awaiting a reply. The headline metrics keep the full campaign and period as context. When at least two low ratings share a theme, a shortcut opens the matching responses. A response can belong to several themes. Each theme counts it at most once.

Select a response to open its Feedback record. A comment supplies the actual text for classification and grouping. A rating without a comment gets an explicit score-only label, for example `NPS 8/10`. Score-only answers count toward the result. A respondent who requests contact must supply an email address. The record then enters Feedback with follow-up requested. Sending a reply remains a team action.

## Privacy and abuse controls

- Everyone with a live link can answer. Links grant access to the questionnaire only. The public form never returns workspace details, participant records, aggregate results or a feedback ID. Keep sensitive information out of all customer-visible fields.
- A customer can submit only a score. An email address is collected only when the customer explicitly requests follow-up. The response and any provided email are visible to workspace members. The API does not verify ownership of the email address.
- The browser stores a random per-campaign submission key, replaced by a completion marker after success. The server deduplicates retries using the campaign and a hash of that key. Heard Often keeps comments and email out of browser storage. Clearing browser data, disabling storage or using another browser can allow additional responses. Counts describe submissions. Several submissions can come from one person.
- A hidden field catches simple bots. The server limits each peer IP to 120 reads and 30 submission attempts per minute, per process. The limiter retains counters only in memory. Behind a reverse proxy, clients can share its IP. Plan for that shared limit and apply client-specific controls at the proxy for high-volume campaigns.
- The link uses a random 256-bit token in the URL fragment. The API receives it in a JSON body. Keep request-body logging disabled, restrict database and backup access, and protect links as credentials. Only editors and admins receive tokens in campaign listings.

## Integration details

| Method | Endpoint | Access and behavior |
| --- | --- | --- |
| GET | `/api/surveys` | Workspace members receive campaign metadata and matching feedback IDs. |
| POST | `/api/surveys` | Editors and admins supply `name`, `kind`, `question` and optional `displayName`, `negativeQuestion`, `neutralQuestion`, `positiveQuestion`, `thanks`. |
| PATCH | `/api/surveys/:id` | Editors and admins send the current `version` and either `active` as a boolean or `rotate: true`. A stale version returns HTTP 409. |
| POST | `/api/survey/read` | A valid `token` returns the active questionnaire and an opaque browser-storage key. Paused and unknown links both return HTTP 404. |
| POST | `/api/survey/respond` | Supply `token`, a random 32-character lowercase hexadecimal `nonce`, integer `value` and optional `text` up to 4,000 characters. Set `followUp` to true only with consent and a valid `email`. Reuse the nonce for retries. |

Send JSON to the same origin. The public form lives at `#/survey/<token>`, and the workspace report lives at `#/surveys`. A new response uses source `Survey · <internal name>` and origin `survey:<campaign id>`. The original Feedback record is the single source of the score, comment and follow-up state. The fictional demo links only original untouched sample Survey records to **Product experience**, preserving their source labels and comments.

Run `node --test test/surveys.test.js` from the project directory to check the routes, consent, validation, scoring, retry behavior and demo seeding.
