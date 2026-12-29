# Heard Often website

[Try the demo](https://heardoften.com/demo/) · [Give feedback](https://heardoften.com/feedback/) · [Owner inbox](https://heardoften.com/inbox/)

Visitors work with fictional reports in an in-memory SQLite database in the browser. Reloading resets the demo. Changes in that workspace never become product feedback. **Give feedback** opens a separate form which deliberately sends a private note to the product owner. The [team application](../docs/deploy.md) has its own database, users and access controls.

## Try it locally

Use Node.js 24 and Chrome. Run these commands in a full checkout from the repository root. The team release archive excludes the website.

```sh
npm ci
npm ci --prefix website/demo --ignore-scripts
npm ci --prefix website/inbound --ignore-scripts
npm ci --prefix website/whatsapp-bridge --ignore-scripts
npm run build
node scripts/build-web-demo.js
npx wrangler@4.111.0 d1 execute heardoften-feedback --config website/wrangler.jsonc --local --file website/migrations/0001_feedback.sql --yes
```

For local testing, set `FORM_SALT` and `OWNER_HASH` in an untracked `website/.dev.vars` file. The following command creates the file once using independent random values and prints **only a new local test token**. Use the token in the local inbox. Avoid shared terminals. Never reuse these values in production.

```sh
node --input-type=module -e "import {randomBytes, createHash} from 'node:crypto'; import {writeFileSync} from 'node:fs'; const secret=()=>randomBytes(32).toString('hex'), key=secret(); writeFileSync('website/.dev.vars','FORM_SALT='+secret()+'\nOWNER_HASH='+createHash('sha256').update(key).digest('hex')+'\n',{flag:'wx',mode:0o600}); console.log(key)"
npx wrangler@4.111.0 dev --config website/wrangler.jsonc --local --compatibility-date 2026-07-17 --ip 127.0.0.1 --port 47840
```

Open the [local demo](http://127.0.0.1:47840/demo/). Submit a fictional note via **Give feedback**, save the reference, then find it in the [local inbox](http://127.0.0.1:47840/inbox/). Stop Wrangler with Ctrl+C. The date override is for the local emulator. Static file servers cannot run the form or inbox APIs.

## Collect and triage

| Channel | Intake | Setup |
| --- | --- | --- |
| Website and demo | Category, message, origin and optional email. The sender gets a reference. | Configure the D1 binding, form salt and owner hash. |
| GitHub | Signed events for new public issues and comments. Pull requests, bot posts and edits are skipped. | [Webhook instructions](inbound/README.md#github) |
| WhatsApp | The chat link pre-fills `Heard Often: `. A linked device filters incoming direct messages for this prefix. | [Cloudflare](whatsapp-bridge/cloud/README.md), [local listener](whatsapp-bridge/README.md) or [Business Cloud API](inbound/README.md#whatsapp-cloud-api). Choose one per number. |
| Email | Exact-address routing to the Worker. Sender, subject and body are captured. Attachments are ignored. | [Email Routing instructions](inbound/README.md#incoming-email) |

The private inbox has a single owner token. Anyone holding that token can read reports and change status. Keep it in a password manager, separate from the Worker. The page keeps it in memory until sign-out or navigation. To revoke it, replace `OWNER_HASH` with the hash of a fresh token. Never share the key with demo users. The WhatsApp bridge has a separate write-only credential.

Review **New** items by channel. Search by reference or text and move items to Reviewing, Planned, Closed or Spam. The inbox loads 100 at a time. Search and export use the loaded reports. To group them into themes, export the filtered CSV and import it in your private team workspace. Leave `externalId` mapped so re-importing skips duplicates. Contact columns are opt-in. This is a manual transfer. Changes in the team workspace do not change the inbox or contact a customer.

Only the form is public for writing without a key. It checks origin, size, category, a honeypot and a ten-minute limit of 10 valid attempts per salted IP hash. The database never stores the raw IP in the feedback table. Expired limit counters are pruned on new submissions. The Worker does not log message bodies. Keep provider logs and database access restricted. Submissions and contact details remain in D1 until the operator removes them. Review retention regularly. Marking an item closed or spam does not erase it.

## Deploy a separate site

1. Choose your own Worker name and hostname. Change the canonical URLs, GitHub links, repository allowlist and bridge endpoint for your own site. Keep existing email infrastructure intact until you have a routing plan.
2. Check `npx wrangler@4.111.0 whoami`. Create a dedicated database with `npx wrangler@4.111.0 d1 create heardoften-feedback`. Set `HEARDOFTEN_DATABASE_ID` to its UUID and run `node website/configure.js`. This generates an ignored live config. The committed UUID is a placeholder.
3. Create a private secrets JSON file **outside** the repository. Set `FORM_SALT` to 32 random bytes encoded in hex. Generate a different 32-byte random owner token encoded in hex. Set `OWNER_HASH` to the lowercase SHA-256 hex digest of that token's text without a trailing newline. Save only its digest in the Worker. Use independent keys for every integration.
4. Add the provider settings from the linked instructions as strings. The chat link publishes the number whenever `WHATSAPP_NUMBER` is set. Only set `GITHUB_ACTIVE` or `EMAIL_ACTIVE` to `"1"` after checking live configuration. The inbox reports linked WhatsApp as connected only after a recent authenticated heartbeat.
5. Build the demo and run the checks below before deploying. Set `HEARDOFTEN_SECRETS_FILE` to the absolute path of the private JSON. The following commands use shell variable syntax. In PowerShell use `$env:HEARDOFTEN_SECRETS_FILE`.

```sh
npx wrangler@4.111.0 d1 execute heardoften-feedback --config website/wrangler.live.jsonc --remote --file website/migrations/0001_feedback.sql --yes
npx wrangler@4.111.0 deploy --config website/wrangler.live.jsonc --dry-run
npx wrangler@4.111.0 deploy --config website/wrangler.live.jsonc --secrets-file "$HEARDOFTEN_SECRETS_FILE"
```

Only `website/public` is published as static assets. Set the custom hostname under the Worker’s Domains & Routes. Verify the form and owner authentication on the live domain. Check a signed GitHub delivery, the exact email route, and the paired phone separately. Publishing a link alone cannot connect WhatsApp. The Cloudflare listener runs independently of your computer. Disconnected devices can miss texts. Never share your QR code, keys or session directory.

## Checks

```sh
npm run check
node --test website/inbound.test.js website/worker.test.js
npm test --prefix website/whatsapp-bridge
node scripts/build-web-demo.js
node website/test.js
node website/demo/check.js
node website/inbox.test.js
```

These checks use synthetic data. Chrome exercises the form, owner sign-in, export and re-import, responsive layouts, accessibility, and [isolated demo workflows](demo/README.md). Use `node website/capture.js` only to refresh the product screenshots.
