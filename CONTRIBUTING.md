# Contributing to Heard Often

An example of two reports that should be grouped together, or two that should stay separate, is a useful contribution. So is a clearer setup step, a connector fixture or a fix for a keyboard interaction.

Use fictional examples in public issues, tests and screenshots. For a possible data leak or security defect, follow the [private reporting instructions](SECURITY.md).

## Run a development copy

Fork the repository, clone your fork and create a branch for your change. In the project root, use Node.js 24 and npm.

```sh
npm ci
npm run check
npm run demo
```

Open [the demo](http://127.0.0.1:47838/). It signs you in automatically and keeps changes on disk. Keep it local and use sample data only. Stop the foreground server with Ctrl+C. Run `npm run dev` to rebuild and restart after editing the UI.

## Where to start

| Change | Files and checks |
| --- | --- |
| Improve feedback matching | In `server/engine.js`, keep classification separate from grouping. Add a matching pair and a near miss to `test/engine.test.js`. |
| Add a source | Start with `server/providers/catalog.js` for configuration, `server/connectors.js` for paging and `server/providers/records.js` for normalization. Use simulated responses in `test/connectors.test.js` to cover retries and duplicate IDs. Update the [connector guide](docs/connectors.md). |
| Improve a team workflow | Start with `src/app.jsx` and the relevant view in `src/`. Check permissions on the server. Exercise two roles if the change affects visibility or editing. |
| Change the public portal | Review `src/portal.jsx` and `server/portal.js`. In `test/portal.test.js`, verify what a visitor can see with and without a receipt. |

## Send a pull request

For a larger change, open an issue first to discuss the intended result. Keep the patch focused. Include a regression test for a bug and update the relevant guide when behavior changes.

Run `npm run check` before submitting. This builds the UI and runs the Node tests. The optional [semantic model](docs/semantic.md) test skips when the model is absent. For UI changes, run the relevant [Chrome walkthrough](docs/verification.md) and check keyboard navigation and a narrow screen.

Describe how you verified the result and call out any untested paths. Review your diff and attachments for customer information, secrets, private URLs, databases and generated builds before sharing.
