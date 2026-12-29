# Working from evidence to a decision

## Find and share the right reports

Use **Feedback** for precise searches and **Ask Heard Often** for a research question. Ctrl+K or ⌘+K opens workspace search, which also finds actions, companies, saved views and themes. Use the sliders inside the inbox search box to test a search, see the result count and set calendar dates. Both dates are inclusive in the browser's local time. A rolling range includes the partial day today.

| Query | What it finds |
| --- | --- |
| `"export fails" -invoice` | An exact phrase excluding reports that mention invoices |
| `source:Slack text:alerts` | Reports from a source containing Slack where the report, title or translation mentions alerts |
| `company:"Maple West" OR tag:renewal` | Either an account name phrase or a matching tag |
| `theme:billing -category:praise` | Billing in a primary or secondary theme name, excluding praise |
| `customer:rivera area:mobile` | A matching name or email with a matching product area |

The search uses case-insensitive literal substrings. Additional terms narrow one alternative. Uppercase `OR` starts another. Surround a multi-word value with double quotes. The `id` field looks for a report or external ID when present. Quoted text cannot cross field boundaries. Use the category and other filter menus for exact selections. Feedback actions include **Share search** and **Export results**. Keep links private because the filter values are part of the URL. A link opens a live query and requires access to the workspace. The recipient can save it as a personal view. An owner filter set to “Me” is relative to the reader.

Use **Save view** to track arrivals under **My work → Following**. Marking a view seen advances your personal checkpoint. The queue counts newly ingested matches. Editing an old report so it newly matches is a different event. Follow a theme for linked evidence, notes and changes. Mentions are personal. Use the team scope to see unassigned work.

### Share the review queue

Choose **My work → Entire team** to see reports awaiting review, commitments and overdue follow-ups by owner. Counts include the owner inherited from the primary theme. Click an owner's count to open the exact queue. An inactive or read-only owner may need reassignment by an editor.

In **Feedback → Needs review**, choose a filter and sort order. **Claim reports** assigns the next one, up to five or up to ten unassigned items to your account. The server checks up to the first hundred candidates, skips changed or assigned reports and never replaces inherited ownership. If two reviewers act together they can receive different batches. The resulting inbox is limited to those IDs and your assignments. **Review and next** moves through that batch. Remove the batch filter to return to the full queue. A claim remains assigned until a teammate reassigns it.

### Compare calendar periods

**Overview** and **Insights** offer **Custom dates** in the date menu. Choose a month or quarter shortcut or supply an inclusive range up to 366 days. The comparison uses the same number of preceding local calendar days. Today is a partial day. Selecting a chart point opens the contributing reports. The inbox supports broader searches across historical data. The release and trend views use complete days, as described below.

## Investigate and prioritize

1. Check **Insights → Data quality** for reposts, missing identities and source gaps. Inspect original reports from separate customers. A score alone counts for ratings and volume and does not prove a particular cause.
2. Compare groups by segment, area or source. Check the number of responses and read the underlying reports behind a cell. Avoid presenting a tiny sample as a population estimate.
3. In a report, highlight the exact passage supporting a theme. A second concern can support another theme. Keep unrelated requests separate. Use **Suggest themes** on a selected set when a broad label covers several problems. Use **Merge** only after inspecting both work items. Links move to the chosen theme and the old link keeps its history. There is no one-click undo.
4. On the Themes board move work through the delivery stages using drag and drop or the status control. Attach an owner. Keep internal decisions in notes. Set an outcome goal before shipping.
5. Use **Plan** to compare work by [RICE](https://www.intercom.com/blog/rice-simple-prioritization-for-product-managers). Provide estimated people reached per quarter, impact per person, confidence and effort in person-months. Record assumptions. The score equals reach × impact × confidence as a fraction ÷ effort. Reporting customers are a sample and cannot stand in for product reach.
6. Shortlist up to 12 themes. Compare total effort to capacity. Overlapping reports, people and company profiles count once across the shortlist. The total uses all-time evidence for the selected themes even if a filter hides a row. ARR stays separate by currency. Estimates are shared. The URL retains the selection and capacity. Reopening it uses live data. A shortlist does not change status or priority.

## Read a theme trend

In a work item choose **Trends**. This compares written feedback for the entire workspace over two equal periods ending yesterday. It intentionally looks beyond the filters that opened the work item. A report may link to a theme directly or through a secondary link. It counts only once in that theme. The share equals its report count divided by all written reports in the same period and group. A dash means there is no denominator. A change from 10% to 12% is a rise of two percentage points.

Choose source, customer segment, category, sentiment or urgency. The largest absolute changes appear first. Select either count to inspect the matching reports for those dates. A source that grew quickly can explain a higher raw count even when an issue’s overall share fell. Check coverage and respondent mix before assigning a cause.

## Prepare a ticket

A theme can store an existing issue link. **Prepare ticket** also creates an editable draft. Copy it into your tracker or configure a destination on a private team server. The default text avoids raw customer reports. A theme title, goal or description can still contain private details. Review the title and full body for the actual audience, including the tracker's email and automation recipients.

An admin sets up **Integrations → Ticket destinations** with separate write credentials. Confirm project visibility and permissions first. Use a private test project for the first authorized ticket. Configuration alone does not create an issue. Only admins can send unless an admin explicitly permits editors at the destination. Viewers cannot create issues. Demo mode supports drafts and copying.

| Destination | Required settings |
| --- | --- |
| [GitHub](https://docs.github.com/en/rest/issues/issues#create-an-issue) | Repository in `owner/repo` format. Fine-grained token restricted to that repository with Issues write access. |
| [Jira Cloud](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/#api-rest-api-3-issue-post) | Site subdomain, project key, numeric issue type ID, service account OAuth client ID and secret. The account needs permission to create this issue type. Choose one that accepts a summary and description without other mandatory fields. |
| [Linear](https://linear.app/developers/graphql) | Team UUID and personal API key authorized to create issues there. |

**Review ticket** shows the intended destination and content. Confirm these before selecting **Create issue**. A successful request links the issue and records the handoff. The app issues one create request per confirmed attempt. When the response is uncertain, check the tracker manually. Attach the URL if creation succeeded. Only an administrator who has checked for a missing issue should clear an uncertain attempt. An exact URL returned by a successful creation is excluded from future GitHub, Jira and Linear pulls in this workspace. Redirects, copies and different URL formats may still need manual review. Tracker changes do not automatically change theme status.

## Share decisions and check results

- **Insights → Briefs** creates a report over 7, 14, 30 or 90 complete calendar days in the selected time zone. Set an end date, product area, source or segment. Compare the previous equal period. Rank the top five themes by reports, increase, urgency or customers. Add selected quotes and next steps. Inspect each quote. Contact masking cannot identify every name, sensitive reference or indirect identifier.
- Save an internal snapshot for a stable history. It preserves the numbers and chosen wording. Linked evidence opens the live record. Archived snapshots remain available to the workspace. Use the print dialog to save a PDF. Files and copied text can leave the workspace, so review the audience separately.
- **Release outcomes** uses an equal number of complete calendar days before and after the recorded launch. It omits launch day and today's partial day. New releases start with shorter windows. Changes in source coverage, customer mix or product adoption can also change volume. This comparison alone does not establish cause.
- For **Customer portal** conversations, reply on the private receipt. Once resolved the customer can confirm or reopen it. Publish a separate, customer-safe update when appropriate. A public milestone and internal status are distinct decisions.
- For other reports, set follow-up to **Requested** and give it a due date. Open **My work → Follow-ups** and select **Follow up**. Choose and edit a reply, check the context and send through the original service. The draft stays in the current dialog. Confirm actual contact before recording the channel and either completing the follow-up or scheduling another check-in. The activity history records the event without saving the draft. The checkmark shortcut closes a task without asserting contact.
