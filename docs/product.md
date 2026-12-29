# From feedback to a decision

The unit of work is a customer problem that a team can investigate and resolve. A category explains what kind of feedback arrived. A product area says where it applies. A theme connects the evidence to one decision.

## Product research

| Problem | What informed the design | Heard Often's response |
| --- | --- | --- |
| Teams lose source context as feedback moves into a backlog. | [Productboard explains how insights link customer statements to work items](https://support.productboard.com/hc/en-us/articles/360056354514-Link-feedback-to-feature-ideas-via-insights). | Keep the original report and its source. Allow multiple links when a report describes several issues. Copy a concise brief with selected evidence. |
| A vocal customer can dominate a raw count. | [Dovetail describes ranking ideas using evidence and affected accounts](https://docs.dovetail.com/help/channels). | Show reports, distinct identified customers, companies and channels side by side. Filter by segment and read the evidence before prioritizing. |
| Duplicate submissions inflate demand and automation can merge unrelated ideas. | [Canny describes automatic grouping and manual review](https://help.canny.io/en/articles/8202451-autopilot). | Deduplicate transport retries by connection and external ID. Preserve independently reported evidence. Show reasons and leave uncertain links for review. |
| Product labels become too broad for a team to act on. | [Enterpret describes tests for actionable themes](https://www.enterpret.com/guides/the-5-tests-for-whether-a-feedback-theme-is-actionable). | Separate stable classifications from specific problem statements. Give themes an owner, priority and delivery status. Regroup selected evidence when a theme contains multiple problems. |
| Nobody reads a general-purpose inbox consistently. | [Productboard describes routing feedback with conditions and actions](https://support.productboard.com/hc/en-us/articles/4414943994259-Use-insights-automations-to-create-triage-rules). | Let each PM save personal views. Let admins create shared routing rules and preview affected examples. |
| Customers cannot see what changed after they submitted an idea. | [Canny's public roadmap](https://help.canny.io/en/articles/3828148-public-roadmap) shows how milestones make progress visible. | Publish separately written ideas, updates and milestones. Use private receipts for personal answers and to confirm whether a fix helped. |
| Prioritization by vote count ignores effort and confidence. | [Intercom's RICE model](https://www.intercom.com/blog/rice-simple-prioritization-for-product-managers) combines four explicit estimates. | Let the PM record assumptions and estimates and compare a proposed shortlist with observed reach and available capacity. |

These product references describe vendor approaches. They do not validate a particular company's workflow or the accuracy of Heard Often's classifier.

## How to interpret the numbers

- **Reports** count distinct stored records, excluding archived feedback. An exact replay with the same source connection and external ID is skipped. Reposts across different feeds remain separate evidence. Only send feedback you have permission to share with all members.
- **Customers** use normalized email when provided. Otherwise Heard Often uses a name paired with company when available. A source-specific identity, such as a Slack user ID, cannot reliably be reconciled across tools without a shared identifier. Anonymous reports with no usable name or email affect volume only.
- **Companies** group known names through explicit aliases in [company profiles](accounts.md) for account and revenue calculations. Other names are compared after normalization. Filters on raw feedback still match the submitted company name. Review coverage before drawing conclusions about a customer base.
- **Themes** count a report once per linked work item. One report may support several themes. A single tag or theme breakdown may therefore add up to more than the overall volume. Direct report assignments override the primary theme owner.
- **Change** compares feedback counts with the preceding period of equal length. The current period includes the user's local day so far. A group without prior reports is marked New. The default view covers 30 days. Weekly points roll up seven-day intervals from the start of the selected range.
- **Sentiment** keeps mixed views separate. Negative percentage divides negative reports by all matching reports in that row. High urgency includes High and Critical. A rising issue is worth investigating. Its rate of growth alone cannot determine whether to ship a fix.
- **Coverage** depends on the connected feeds, their access scopes and source completeness. Check integration history before interpreting a decline. A newly connected source can also create a misleading spike.

## Suggested operating rhythm

Review newly assigned and urgent reports daily. Check suggested themes with an owner each week. Compare distinct customers, company reach and changes by segment. Look at representative quotes and conflicting evidence before setting a priority. Link the work item, record the decision and assign a person to follow up. For portal feedback, customers can confirm the fix on their private receipt. For external channels, record the contact and schedule another check-in if needed. See the [decision guide](decisions.md).
