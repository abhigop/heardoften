# Collect feedback from external channels

These adapters receive messages for the private Heard Often feedback inbox. Visitors to the demo cannot read the inbox. These inbound adapters never reply, forward mail or download media. The separate [Cloudflare linked device](../whatsapp-bridge/cloud/README.md#automatic-thank-you) can thank senders after a successful save.

## Prepare the Worker

From the repository root, run `npm ci --prefix website/inbound` and `node --test website/inbound.test.js`. Configure each channel separately. Use the Worker’s encrypted secrets for tokens and signing keys. Keep secrets out of Git, build assets and URLs. When configuring Meta verification, exclude the challenge request’s query string from logs.

The Worker’s caller supplies an asynchronous `save(row)` function. Enforce uniqueness on `(channel, externalId)` in durable storage. A duplicate must return successfully without creating another record. Display messages as text. Names, sender addresses, GitHub usernames and WhatsApp numbers are personal data. Restrict inbox access and tell users how you handle submissions.

## GitHub

1. In [repository webhook settings](https://github.com/abhigop/heardoften/settings/hooks), choose **Add webhook**. Set the payload URL to `https://heardoften.com/api/hooks/github` and select `application/json`. Keep certificate verification enabled.
2. Generate a random webhook secret. Store the same value in the GitHub webhook’s **Secret** field and in `GITHUB_WEBHOOK_SECRET` on the Worker.
3. Select **Issues** and **Issue comments**. Activate the hook and verify the ping in **Recent Deliveries**. If a delivery fails, inspect the failure and [redeliver it](https://docs.github.com/en/webhooks/testing-and-troubleshooting-webhooks/redelivering-webhooks).
4. Confirm a new issue arrives in the private inbox before setting `GITHUB_ACTIVE=1` to mark the integration active.

Only `abhigop/heardoften` is accepted. A fork needs its own explicit repository setting in `index.js` and a new secret. Each opened issue contributes its title and description. A new comment contributes its own text and a link to the thread. Pull requests, bot activity, edits, status changes and replayed deliveries do not create extra feedback. This is a snapshot of new submissions. Edits or removals on GitHub do not update the private copy. GitHub issues and comments remain public on GitHub.

See [GitHub signatures](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries) and [event payloads](https://docs.github.com/en/webhooks/webhook-events-and-payloads).

## WhatsApp Cloud API

1. Use a dedicated WhatsApp Business Platform number authorized for feedback. Set `WHATSAPP_PHONE_NUMBER_ID` to its **phone number ID** from Meta.
2. Store the Meta app’s secret in `WHATSAPP_APP_SECRET`. Generate a separate random `WHATSAPP_VERIFY_TOKEN`. An access token for sending messages is unnecessary.
3. In the Meta app’s WhatsApp webhook settings, configure `https://heardoften.com/api/hooks/whatsapp` with that same verification token. Subscribe to the `messages` field and ensure the app is subscribed to the correct WhatsApp Business Account.
4. Check the verification response and use a test number to confirm a new message is recorded once. To publish a chat link on the website, set `WHATSAPP_NUMBER` to the public international phone number, including country code, with digits only. Anyone who can see the link can see that number.

This adapter accepts incoming text, supported media captions and button or list replies for the configured phone number ID. It ignores delivery and read notifications. It stores the sender number and any matching display name. It does not import chat history or retain files, audio and other media. Each Meta message ID is a stable key even if a whole batch is retried.

Use only one WhatsApp integration per number. The optional linked-device bridge and Meta Cloud API use different message IDs. Enabling both for one number can create duplicate feedback.

See [Meta’s webhook verification and signatures](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/) and [WhatsApp Cloud API webhooks](https://developers.facebook.com/docs/whatsapp/cloud-api/webhooks/).

## Incoming email

1. Enable Cloudflare Email Routing on the **heardoften.com** zone after reviewing any existing mail service and MX records. Set `FEEDBACK_EMAIL` to `feedback@heardoften.com`.
2. Create an exact-address routing rule for that mailbox. Select **Send to a Worker** and choose the Heard Often Worker. Avoid a catch-all rule. This handler receives inbound email directly from Cloudflare. It has no public HTTP email endpoint and needs no outbound mail binding.
3. Verify routing and email authentication using an authorized test mailbox. Check for the subject, sender and message body in the private inbox. Set `EMAIL_ACTIVE=1` when ready to display the feedback mailbox on the website.

Cloudflare handles SMTP authentication. The stored contact is the SMTP envelope sender, which can differ from the displayed From address. A header display name is used only when the addresses agree. Treat these as contact details, not proof of identity. The handler parses plain text or extracts text from an HTML-only message. It skips mailing lists, automated replies and loops. Attachments and attached emails are excluded. Original messages can contain quoted history or signatures, so senders should remove sensitive details first.

Each message is deduplicated by sender plus Message-ID. Without a Message-ID the fallback uses the sender and retained text, so identical messages from the same sender appear once. A temporary storage failure raises an exception for retry. Invalid targets, unusable messages and oversized mail receive a permanent rejection.

See [Cloudflare’s email handler](https://developers.cloudflare.com/email-service/api/route-emails/email-handler/) and [email authentication](https://developers.cloudflare.com/email-service/concepts/email-authentication/).

## Limits and checks

- Both JSON endpoints verify the SHA-256 HMAC over the original request bytes before parsing any content. An incorrect secret fails closed.
- One webhook delivery or raw email, including MIME headers and attachments, is limited to 1 MiB. Email is limited to 60 parts, 12 nesting levels and 64 KiB of headers.
- The stored text is capped at 4,000 characters, including a subject or issue title. The source link lets an operator inspect a GitHub report in full.
- The local tests use fictional messages and generated secrets. They confirm parsing, scope checks and retry behavior. Each enabled integration also needs a real provider delivery check.
