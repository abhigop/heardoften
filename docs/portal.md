# Customer portal

The customer portal gives people a public idea board, a roadmap and a private way to tell the product team what happened. Each team deployment starts with the portal paused and empty. The local demo has five fictional ideas and sample vote totals. Use fictional details there, since visitors to the demo installation can also open its sample team workspace.

## Set up a portal

1. Open **Customer portal → Portal settings** as an administrator. Set the public brand, headline, introduction and accent. Review the preview. A generic brand is used until an admin changes it.
2. Choose an optional question about satisfaction (CSAT, 1–5), likelihood to recommend (NPS, 0–10) or ease of use (CES, 1–7). The setting is off by default in team mode. Portal ratings are attached to Feedback records with source **Customer portal**. For a named campaign with its own results and custom follow-up prompts, use [Surveys](surveys.md).
3. As an editor or admin, choose **Publish idea**. Pick a theme and write the title and description in language customers can see. Leave out customer quotes, internal plans, names, ticket numbers and private links. Choose a public milestone and optionally add an update. Clear **Show this idea and its history on the portal** to keep a draft hidden.
4. Check the review box and publish. Ideas can be prepared while the portal is paused. An admin can check **Enable customer portal**, review the public settings and select **Save and publish** when ready.
5. Open the portal and inspect **Ideas**, **Roadmap** and **Updates**. The live form accepts real votes and submissions. Use the local demo for a practice run.

The portal link works for anyone who can reach the deployment and has its URL. An admin can pause the portal in settings. The next board, vote, submission, receipt or reply request will fail while it is paused. Existing data and links work again after it resumes. Previously downloaded content can remain visible on an open page.

## Choose what to share

Use **Customer portal → Share & embed** to copy a link, preview its destination or copy the matching button snippet. Each link starts with `https://your-server.example/#/portal/<token>`. The options below are part of the URL fragment.

| Destination | Suffix | Embed mode | What visitors can do |
| --- | --- | --- | --- |
| Idea board | None | `board` | Search, filter, vote and offer a private use case |
| Roadmap | `?roadmap=1` | `roadmap` | Follow Planned, In progress and Released ideas and their latest public updates |
| Updates | `?updates=1` | `updates` | Read the timeline and filter to ideas voted for on this browser |
| Private feedback | `?share=1` | `form` | Send written feedback or answer the optional rating question |
| Rating question | `?survey=1` | `survey` | Start with a rating and optionally explain it when a question is enabled |
| Specific idea | `?idea=<public-id>` | Use the copied link | Read the full history, vote or send related feedback privately |

The **Link** button on a visible idea copies its public address. Internal theme URLs, identifiers and status changes stay in the team workspace. If the team merges a theme, future reports explicitly linked to its public idea follow the merge destination. The published story remains under the same public URL until an editor hides it.

To withdraw a past update, open **Edit → Review earlier updates**, uncheck the relevant entry, review the public version and publish the changes. It disappears from the public history, feed, roadmap and linked receipts. It remains available internally and can be restored by checking it again. The current milestone is a separate field. Change it too if the milestone itself needs correction.

In the workspace, sort ideas by **Most votes** or **Most reports** to compare browser votes with written feedback and ratings. Select an idea’s private report count to see the conversations where customers explicitly chose that idea. This count excludes reports grouped under the theme later by the team or by classification. Open the linked internal theme for the full set of evidence.

### Follow an idea without voting

Open a public idea and choose **Follow idea**. **Following on this browser** shows followed ideas with new public updates first. Open the detail page to mark an update read. Select **Following** to stop tracking it. A follow has no effect on vote totals. It uses local browser storage for public idea identifiers and timestamps and sends no subscription or email request. In a browser without writable storage the list lasts only for the open page. Avoid following on a shared device if the topic is sensitive.

Use **Download private link** on a receipt to save a plain text file with the private URL and an access warning. The file omits the original message and contact details. Anyone who holds the file can use that URL, so keep it in a private location. Following never stores a receipt secret.

### Embed a button

Choose the destination, edit the label or keep the suggested one, and select a corner. The preview uses the portal’s accent color. Copy the generated snippet from **Share & embed** into a page you control. A typical snippet looks like this.

```html
<script
  defer
  src="https://your-server.example/heardoften-widget.js"
  data-portal="replace-with-the-public-portal-token"
  data-mode="form"
  data-side="right"
  data-tone="Iris"
  data-label="Give feedback"
></script>
```

The script adds one floating link in the bottom right or left. The label is plain text up to 44 characters. The install snippet fixes the launcher color to Iris, Lagoon or Berry. Copy a new snippet after changing that color. Selecting the link opens the chosen destination in a separate tab. The link uses the origin serving the script. The launcher does not collect page URLs, page content, contact records or browser storage. It never asks for an ingestion key. The host page must allow scripts from the Heard Often origin. If it cannot, use the copied link in a normal anchor instead.

### Reply privately

- Each private submission enters the ordinary Feedback inbox for classification and routing. A score without text is marked as a rating-only record. Visitors can explicitly connect a report to a published idea. Draft suggestions are generated locally in the browser using only published ideas. Nothing is sent as the customer types.
- Customers can supply a name, company and email. Closing the contact section excludes all three fields from the submission. Opting into contact requires an email address and sets **Follow-up requested**. The server does not verify an email address or send email. Workspace members can read submitted details.
- The visitor receives a **private receipt** link. Save it and keep it private. Anyone with that URL can see the receipt status and subsequent conversation and add messages. The receipt hides the original report, contact details, employee identities and internal comments. If the customer selected a public idea, the receipt also shows its latest published progress while visible. Internal grouping decisions never create this link.
- Visit **Customer portal → Private feedback** at `/#/collect?tab=private`. Filter by **Needs reply**, open the conversation, choose a customer-facing status, write and review the reply, then select **Post reply**. The receipt updates when refreshed or revisited and checks for new messages every 30 seconds while visible. A reply leaves the separate team follow-up field unchanged.
- A new customer message marks the conversation as needing a reply. An active report already marked reviewed returns to the review queue. Archived reports remain archived. Replies stay attached to one feedback record so they do not inflate theme counts.
- Editing an idea or replying to a conversation checks its version. If someone else has updated the conversation, refresh it and read the new messages before posting.

### Confirming a resolution

Mark the individual receipt **Resolved** when replying to the customer. When they return, the customer can choose **Yes, it’s fixed** or **I’m still affected**. Their answer becomes part of that private conversation. A negative answer puts it back **Under review**, flags an active report for review and brings it back to the team's attention. The same receipt cannot answer again until another resolution request. The service checks the thread version so an old tab cannot overwrite a more recent conversation.

A theme's **Outcome** view separates confirmed fixes, customers who are still affected and replies awaiting confirmation. This is a count of responding receipts. Silence is unknown. Follow-up commitments and dates stay separate from these answers. Customers need the private link to return. The app sends no email.

## Operational limits

Use the [team deployment guide](deploy.md) and a reachable HTTPS origin. A loopback link works only on the server computer. A private network deployment requires network access for every visitor. Keep team routes and the demo off the public internet. If using a separate public access policy at the same HTTPS origin, allow the required built static assets and only the six public portal POST endpoints listed below. Continue to restrict all other API routes to trusted networks. Preserve host and origin validation. The cross-origin exception applies only to the static widget script.

Portal and receipt links contain independent random 256-bit values. The API accepts them in JSON request bodies. Keep request bodies, browser history, links and backups private. The database retains a digest of each receipt secret. Heard Often cannot retrieve a lost receipt link for a visitor. Pausing suspends every link for the workspace. It does not individually revoke leaked links. The workspace database and backups include customer data, messages and public portal settings.

Voting uses a random identifier per portal saved to browser storage after a vote. The server stores a digest associated with each idea. Repeat votes with the same identifier are idempotent. A visitor can undo a vote. Browser storage restrictions, clearing data and changing browsers can allow another vote. Treat votes as interest signals. They are separate from feedback records and verified customer counts.

The server limits each peer IP to 240 portal requests per minute and applies the narrower per-portal limits below. Limits are per process. A reverse proxy can make several customers share one limit. Plan launch volume accordingly, apply per-client controls at the proxy and avoid trusting caller-provided forwarding headers. Requests over the limit receive HTTP 429 and a Retry-After header.

| Public POST endpoint | Requests per minute per peer | Inputs in addition to the portal token |
| --- | ---: | --- |
| `/api/portal/public/board` | 120 | Browser vote identifier |
| `/api/portal/public/vote` | 60 | Browser identifier, public idea ID, desired vote state |
| `/api/portal/public/submit` | 10 | New receipt secret and feedback or enabled rating, optionally a public idea ID and contact details |
| `/api/portal/public/receipt` | 90 | Receipt secret |
| `/api/portal/public/confirmation` | 15 | Receipt secret, current version and confirmation choice |
| `/api/portal/public/reply` | 15 | Receipt secret, message and a fresh random retry identifier |

The public interface omits session credentials. Team members use authenticated routes under `/api/portal`. Viewers have read access. Editors and admins can publish ideas and reply on receipts. Only admins can configure the portal or change its availability. To run the isolated checks, use `node --test test/portal.test.js` from the Heard Often project directory.
