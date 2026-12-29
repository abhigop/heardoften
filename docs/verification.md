# Release verification

Heard Often 2.2.0 was exercised on Windows with Node.js 24.18.0 and Google Chrome 159. All automation checks use fictional reports, local simulations or mocked provider responses.

## Reproduce the checks

Use the **source edition**. Run `npm ci`, then the following commands from the Heard Often directory. The [semantic installation](semantic.md) is optional. The model integration suite is skipped on a clean checkout until the model is provisioned.

| Command | Coverage |
| --- | --- |
| `npm run check` | Browser build and Node tests. Includes provider requests, retries, authorization, parsing, ratings, theme matching, version conflicts, concurrent assignment, receipt isolation, account recovery, live backup and restore. |
| `npm run test:browser -- --axe` | Desktop and mobile walkthrough, role isolation and shared persistence. Checks page widths at 320, 390, 680, 800, 960, 1024, 1200 and 1440 CSS pixels. |
| `npm run test:journeys -- --axe` | Guest submission and replies, idea follows, surveys, transcripts, duplicate review, highlights, queue claims, search, planning, trends, draft follow-ups, integrations, reporting and A4 printing. |
| `npm run test:ai -- --axe` | Simulation, automatic and restricted modes, masks, approval, activity, monthly reservations, weekly digest and mobile layout. |
| `npm run test:team -- --axe` | Blank team setup, anonymous guest isolation, tracked views, model consent, label and translation review, theme proposals, confirmed tracker handoff and password reset. All provider responses here are simulated. |
| `npm run test:scale -- 25000` | Synthetic data, one Chrome session and six simultaneous HTTP sessions. Checks every record ID and a one-record change. |
| `npm run release` | Builds a source archive from an explicit file list and verifies each file after decompression. |
| `npm run release:runtime`, then `npm run test:runtime` | Uses locked packages in fresh staging, bundles runtime files and notices, checks archive contents and opens the extracted demo, customer portal and fresh team setup in Chrome without installation. |
| `npm audit` and `npm --prefix semantic audit` | Dependency advisories reported by the registry at check time. Repeat after upgrades. |

The browser suites use Playwright's installed Chrome channel. Their automated axe checks target WCAG 2.0 and 2.1 A and AA rules on the exercised screens. Layout checks and keyboard scenarios supplement them. These checks do not establish conformance. Review real content, screen readers, zoom and assistive technology in your deployment.

## What was measured

- The 2.1 tests check authorization, retries, policy revisions, draft review and spending limits with simulated providers. The optional semantic suite requires a separate model download. A fresh demo starts with 667 fictional reports and 16 themes.
- With 25,000 synthetic reports, Chrome reached Overview over 34 workspace pages in about 1.75 seconds. Six sessions loaded their snapshots concurrently in about 2.62 seconds. All record IDs were present once per session. A single subsequent edit returned one changed report. A separate 10,000-record run also passed. The script exercises ingestion and replay for 500 records and fills the remainder directly to test reads. These local measurements are neither throughput targets nor a production capacity guarantee.
- Real T3 Mini calls through Codex used fictional excerpts for research, translation and grouping. Five test reports produced two proposed pairs and one unrelated report. Quote checking, refusal to accept invented evidence, approval and stale-data handling also have deterministic tests. This is a functional smoke test. Evaluate precision on your own labeled sample before trusting model judgments.
- Native connections were tested with synthetic provider responses. A public GitHub Issues pull was also exercised. Private provider access, live OpenRouter requests, real tracker writes, external customer communications and public HTTPS deployment were outside the test environment.
- Docker Compose configuration was validated. An isolated build using the listed build inputs, followed by a runtime with production dependencies alone, served static assets and enforced the configured external host. The Docker daemon was unavailable, so container startup, volume permissions, proxy certificates and external reachability still require verification on the intended server.

## Before admitting customer data

1. Set up a non-demo instance behind HTTPS, confirm the correct origin and deny direct access to the upstream port. Test a second staff account and a customer browser with no staff cookies.
2. Review who can read all reports and company amounts, approve published content, use external AI and send issues to a tracker. Start with the narrowest roles needed.
3. Test each provider with a small approved set. Compare the imported text, timestamps, scores and distinct customers to the original. Check History after a retry and a scheduled sync.
4. Verify an encrypted off-host backup, its independent encryption key and a restore into a fresh destination. Reconcile access and paused connections before switching traffic. Check full instructions in the [runbook](deploy.md).
5. Establish consent, retention, redaction, monitoring and incident response policies for the intended audience. Anyone with a private receipt URL can access its conversation.
