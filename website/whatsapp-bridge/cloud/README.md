# Host the WhatsApp listener on Cloudflare

A single SQLite-backed Durable Object holds the linked device's outbound WebSocket. Its one-minute alarm reopens a running listener after a Worker restart. It can run with your browser closed and your laptop off. The controlling Worker is deployed separately from the public website. Only the authenticated operator page can start or pause the listener and request a QR code.

**Use a dedicated number.** This unofficial [Baileys](https://github.com/WhiskeySockets/Baileys) integration can trigger account restrictions. The cloud device has WhatsApp account access. Unrelated messages may pass through Cloudflare during filtering. Only eligible new direct texts prefixed with `Heard Often:` enter the outbox. The listener does not request chat history or download attachments. Automatic thank-you messages are optional. It skips offline backfill, groups, self-messages and unprefixed texts. A disconnection can cause missed feedback. The [official Business Cloud API](../../inbound/README.md#whatsapp-cloud-api) is an alternative for a dedicated business account.

## Install

1. Deploy the [website Worker](../../README.md) and its D1 inbox. Generate a random 32-byte base64url bridge token. Store its SHA-256 hex digest as `WA_BRIDGE_HASH` in the inbox Worker. Set `WHATSAPP_NUMBER` there to the public international digits, excluding spaces and the plus sign.
2. Choose a unique listener Worker name in [wrangler.jsonc](wrangler.jsonc). Point the `INBOX` service binding at your own website Worker. If you fork the site, set the destination URL in [message.js](../message.js) to your trusted origin. Both Workers must be in the same account. No DNS changes are needed for the listener.
3. Create a separate random operator key, 32 bytes encoded in hex. Save it in a password manager. Keep it separate from the inbox owner key and the write-only bridge token.
4. Create a private JSON file **outside** the repository containing three strings. `ADMIN_HASH` is the lowercase SHA-256 hex digest of the operator key text. `BRIDGE_TOKEN` is the raw bridge token from step 1. `WHATSAPP_NUMBER` is the same international number. Set `LISTENER_SECRETS_FILE` to the absolute path of this JSON. Never commit the file or put keys in command arguments or query strings.

Use Node.js 24, Chrome and a full checkout. Run from the repository root.

```sh
npm ci
npm ci --prefix website/whatsapp-bridge --ignore-scripts
npm test --prefix website/whatsapp-bridge
npm run build:cloud --prefix website/whatsapp-bridge
node website/whatsapp-bridge/cloud/admin.check.js
npx wrangler@4.111.0 whoami
npx wrangler@4.111.0 deploy --config website/whatsapp-bridge/cloud/wrangler.jsonc --dry-run
npx wrangler@4.111.0 deploy --config website/whatsapp-bridge/cloud/wrangler.jsonc --secrets-file "$LISTENER_SECRETS_FILE"
```

In PowerShell, use `$env:LISTENER_SECRETS_FILE` for the file path. The build bundles the pinned Baileys package, imports its stock WebAssembly file as a Worker module and uses a native WebSocket upgrade. Optional media and link previews are disabled. Rebuild before every deployment. To run locally, set independent test values in `cloud/.dev.vars` beside this file. Start the local [website Worker](../../README.md) for the service binding, then run this command from the repository root.

```sh
npx wrangler@4.111.0 dev --config website/whatsapp-bridge/cloud/wrangler.jsonc --local --compatibility-date 2026-07-17 --ip 127.0.0.1 --port 47843
```

Opening [the preview](http://127.0.0.1:47843/) does not link a device. Pressing **Start listener** contacts WhatsApp. Keep real accounts off development servers. Use Ctrl+C to stop the preview.

## Pair and verify

Open the new Worker URL over HTTPS. Enter the listener operator key and select **Start listener**. In WhatsApp, open **Linked devices → Link a device** and scan the private QR. A timed-out QR can be renewed on the operator page. A different account is rejected. Never share a screenshot of the QR.

Wait for **Connected** and a successful inbox status update. During migration, check that the local queue is empty, then stop the laptop listener. Verify a later heartbeat in the private inbox. Leave only one receiver running per number. Remove the previous device from your phone once you have identified the old session. Keep Cloudflare's new linked device active.

Test from a second phone with `Heard Often: Please let me filter by date.` Check the WhatsApp filter in the private inbox. A successful heartbeat confirms connectivity. A real message tests the complete path.

## Automatic thank-you

To enable a private reply after each new WhatsApp report is saved, add `"AUTO_THANKS": "1"` to the listener’s private deployment JSON and redeploy. Use `"0"` to turn off acknowledgements while leaving collection running. The default is off. The dashboard shows the effective setting and the last attempt, without the sender’s identity or original feedback.

> Thanks for taking the time to share your feedback about Heard Often! We’ve received your message. 😊

The original chat is captured only for eligible direct messages received while the feature is on. It stays in the local delivery queue on Cloudflare until the inbox responds. The chat identifier is excluded from the inbox API payload. Rejected submissions, pre-existing reports, group chats, forwarded texts, self-messages and unrelated conversations do not trigger acknowledgements. Each distinct eligible message can receive one thank-you. The template never quotes customer data and does not trigger the intake prefix.

The Durable Object persists the completed inbox delivery and clears the queued text and destination before attempting the reply. Replays use the existing deduplication ID. **Accepted by WhatsApp** indicates a server acknowledgement, not that the person read it. If a send fails, is skipped during a disconnect or times out, the inbox report remains available. There is no automatic retry of an uncertain send. Check the conversation before following up manually.

## Operation and privacy

- **Sign out** locks the control page and leaves collection running. **Stop listener** pauses collection and retains the saved device. For a full revocation, unlink from WhatsApp on your phone. A new session requires a fresh scan. Changing the operator key does not revoke a linked device.
- Device credentials and delivery state live in Durable Object SQLite. Access to the Cloudflare account and deployments is sensitive. No session is copied from a laptop. The inbox receives filtered reports and authenticated heartbeats through a Worker service binding. After successful delivery, only the deduplication digest and timing remain in the outbox for roughly 30 days. The inbox has independent retention.
- The status page shows last contact, queue size and delivery problems. Check it if the inbox stops seeing heartbeats. Temporary failures retry with backoff. When a device signs out, pair again. A paused listener should be investigated before restarting. Rate limits trigger a cooldown. No automatic switch to another provider takes place.
- A single outbound connection running all day at 128 MiB corresponds to about 10,800 GB-s per day. Compare total usage across the account with [Cloudflare's Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/). Requests and storage have separate limits. Verify usage before adding a second number or switching plans.
