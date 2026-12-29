# Browser demo

The public site serves this sandbox at `/demo/`. A visitor gets a private, fictional Orbit workspace. Reloading the page, closing the tab or selecting **Reset demo** clears the workspace. **Give feedback** opens the separate website form, where visitors can deliberately send feedback about the product.

From the repository root, install the team app dependencies with `npm ci`. Then run

```sh
npm ci --prefix website/demo --ignore-scripts
node scripts/build-web-demo.js
node website/demo/check.js
```

The last command starts an ephemeral local static server and runs Chrome through Playwright. The checks cover isolated tabs, reset, allowed asset requests, accessibility of the overview, mobile layout, adding and reviewing feedback, importing CSV, duplicate handling, evidence, decisions, prioritization, briefs and local research. Screenshots stay under `website/demo/.browser/`.

## What runs in the tab

The build reuses the React workspace, current fictional examples and local product handlers. The SQLite adapter uses sql.js and WebAssembly in memory. The browser adapter only registers the handlers in `runtime.js`. Browser history contains opaque keys. Search strings and report IDs stay in page memory. The normal team build uses `src/web-demo.js` and retains its regular server API.

The demo has no service worker or server session. It excludes sign-in, connectors, public submission pages, publishing and external AI. The build injects a guard that only allows fetching the bundled SQLite binary. The static host must serve `.wasm` as `application/wasm` and apply the demo CSP from `website/public/_headers`. Publish the generated `website/public/demo/` directory with the public site. Keep the source folder, dependencies, screenshots and team database out of the static asset directory.
