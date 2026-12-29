# How feedback becomes a theme

Heard Often keeps each original report. A theme is a work item that can link many reports from different people or sources. A team can therefore see what customers actually said, how many people reported it, and which accounts would benefit. A connector retry with the same source identity and external ID is handled separately at ingestion.

## What happens on arrival

1. The server examines the subject and the first 4,000 characters of feedback. It suggests a category, sentiment, product area, urgency, up to six tags and a short title. An explicit classification supplied with the report takes precedence for that field.
2. It compares the report with each unmerged theme’s title, description and up to five examples of unarchived primary feedback. Each example contributes at most 700 characters. An explicit manual link bypasses matching.
3. A sufficiently close, distinct match links the new report. If there is no clear match, Heard Often compares the report with up to 180 recent unreviewed, unlinked reports that have no manual linking decision. A strong match can start a new theme and link both reports. A known customer cannot supply both sides of this first pair. Anonymous reports from the same source cannot start an automatic pair. Across channels, anonymous posts can still come from the same person, so check the original evidence. A praise report and another category cannot form a new pair.
4. A match leaves the report available for human review. Editors can correct the classification, change the primary theme and add secondary themes. A corrected title, description or example can inform subsequent imports. Existing reports keep their previous decisions.

## What a match means

The [local engine](../server/engine.js) uses English vocabulary, phrase rules and weighted word overlap. It makes no network calls. Its temporary matching cache belongs to one ingestion batch. Words outside the published taxonomy also participate, so two customers can surface an unfamiliar topic.

For example, “Can we download a spreadsheet?” and “We need Excel exports” both mention export and file format concepts. “CSV uploads” and “CSV downloads” point in opposite directions. Likewise, a crash during an export should stay separate from requests for more export formats.

- Common words contribute less. Repeating a term does not add weight. A match usually needs at least two informative concepts. Distinctive phrases such as “two-factor authentication” can qualify on their own.
- The engine rewards coverage of the shorter text and similarity to the longer text. Matching examples, the description and the product area can support a close match. The recorded explanation lists shared terms and where they came from.
- The score runs from 0 to 1 and measures textual similarity. It has no statistical calibration. A score below 0.61 or a gap below 0.05 between the top two candidates leaves the choice open at that stage.
- The classifier checks direct failures before performance, usability, pricing, requests, questions and praise. It checks nearby negations and can label mixed sentiment. Urgency uses wording such as “everyone is blocked” or “outage”. Explicit cancellation or renewal concerns such as “we won’t renew” can add a **Churn risk** tag and raise urgency. This wording rule cannot predict whether someone will leave. A person must verify critical reports directly.

## Find related evidence

- On a written report, choose **Find similar feedback**. Limit to other sources or unlinked reports to look for independent evidence. The search excludes the same known customer and ranks a shortlist of up to 240 reports, using shared terms, area, recency and any reviewed translations. Optional local semantic ranking inspects a smaller set. A shortlist can miss valid matches. Check the original text before linking.
- In **Themes**, look for related reports across unlinked evidence. Narrow by source, area or text and review older pages as needed. Discovery compares up to 80 eligible records per page. A previously removed link is respected. Different pages may contain related reports that should be selected together in Feedback.
- In **Feedback**, select two to thirty written reports and choose **Suggest themes** to compare a particular set, including items already linked elsewhere. Approve each new work item separately. Existing primary links stay in place. See [optional model-assisted grouping](analyst.md).
- Highlight a passage from the original report when only part of it supports a theme. The whole report remains available for review. A team translation helps with search and matching. It never replaces the original evidence.
- Review identical cross-channel reposts in **Insights → Data quality**. Choose which record to keep. Archive confirmed copies individually and restore a mistaken archive in Feedback. Separate people citing the same problem are evidence of reach and should stay linked to a single theme.

## Review and tuning

Review ambiguous reports and new automatic themes regularly. In particular, check for one person posting repeatedly, multiple requests in one message, sarcastic feedback and the same noun used for different problems. English synonyms are incomplete. Paraphrases without shared language, other languages and product-specific terms may require a manual decision.

The suggested title is an excerpt. Some URLs, contact strings and long numbers are omitted during analysis. The original text is retained, and names or confidential information can appear in titles or reasons. Check the material before sharing it.

To adapt the vocabulary, add compact phrases or word forms to the engine. Add both an example that should group and a similar-looking counterexample to [the engine tests](../test/engine.test.js). From the app directory, run `node --test test/engine.test.js`. Before changing thresholds, evaluate both incorrect links and missed links on a separate, representative set of reviewed feedback from the target product.
