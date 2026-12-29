# Turn interviews into feedback

An editor or admin can open **Feedback → Feedback actions (•••) → Import transcript** or choose **Import transcript** from **Integrations**. The importer works with text already transcribed by your meeting tool. It does not record a call, fetch a recording or require model credentials.

1. Paste a transcript or drop a UTF-8 TXT, WebVTT or SRT file. **Try example** loads a fictional interview. Previewing the example is safe. Importing it adds fictional feedback to the current workspace.
2. Supply the call name, source, company, date and a link if useful. A specific name makes it easy to find the conversation later. The source defaults to Interview. With no call date, Heard Often uses import time. A supplied date is stored as local midnight in the importer’s time zone.
3. Select **Preview quotes**. Choose the customer speakers. The person icon lets you correct names, add an email and override the default company and segment per speaker. This is useful for group interviews. Anonymous speaker labels do not become named customers.
4. Read each selected quote. Search by wording, speaker or timestamp. The pencil allows edits and reassignment to another detected speaker. Explicit customer, buyer, client and interviewee labels start selected. Named speakers without a role and unlabelled dialogue require a choice. Short acknowledgements are unchecked by default and visible in the Small talk filter.
5. Choose **Import** to add the displayed number of selected quotes. Filters change the preview only. Every selected quote in the batch becomes one feedback item. Open an item directly from the receipt to check its classification and theme.

## Input formats

Plain text works best with a speaker label at the start of each turn. Both of these styles are supported.

```text
[00:05] Interviewer: Where did the team spend the most time?
[00:12] Taylor (Customer): We had to copy each dashboard into slides.
[00:21] Taylor (Customer): A PDF export would help us.
```

```text
Speaker 1  0:05
How do you review expenses?

Speaker 2  0:12
We compare receipts with the exported spreadsheet.
```

Wrapped lines join the same turn. Separate unlabelled paragraphs with a blank line. For captions, Heard Often reads start times, voice markup and common speaker labels. It combines nearby unfinished fragments with the same label or no label. Check speaker attribution, especially for unlabeled captions, speaker changes inside a cue, and lines that resemble a name followed by a colon. The call name and first timestamp appear in each feedback subject. When a timestamp is missing the subject shows the quote number. The original link points to the call as supplied.

## Privacy and retries

Parsing, speaker selection and editing happen in the browser. Closing the dialog discards pending edits. Only selected quotes, their metadata and stable identifiers are submitted. Do not include information you lack permission to share with the workspace. Keep private access codes out of call links.

**Mask in quotes** is offered when selected text appears to contain an email address or long number. Review the substitutions. The detector can miss information and can match order IDs. It leaves names, contact fields and links unchanged. You can undo masking or edit the text before importing.

Heard Often derives an identifier locally from the ordered original turns, their timestamps, speaker labels, the optional call ID and the quote position. Reimporting the same transcript with a different selection, adjusted customer details or edited quote text skips previously added positions. The receipt links to existing feedback for those duplicates. To import another batch, keep the same transcript and call ID. Changing the original dialogue, removing turns or changing the call ID can create new records. For distinct calls with identical transcripts, set a different call ID for each from the start.

Each preview accepts up to 1 MB of text, 80 speakers and 4,000 quotes. Each submission accepts up to 500 quotes, 20,000 characters per quote and 3 MB of JSON. Review remaining selected quotes after the first batch. Split larger source files or narrow the selection when needed.
