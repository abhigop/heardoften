# Heard Often website

This is the static product tour. The self-hosted Node application has its own [deployment guide](../docs/deploy.md). The website runs entirely on fictional examples and has no connection to any team database.

## Preview

From the repository root, install dependencies with `npm ci`. With Chrome installed, run `node website/test.js` to check the responsive layouts, links, interactions and accessibility. Run `npm run build` and `node website/capture.js` to refresh the product screenshots. The capture script uses a temporary demo.

For a persistent local preview, run `npx wrangler@4.111.0 dev --config website/wrangler.jsonc --ip 127.0.0.1 --port 47840` and visit http://127.0.0.1:47840/. Stop it with Ctrl+C.

## Publish

Only `website/public/` is an asset directory. Verify the intended account with `npx wrangler@4.111.0 whoami`. Check the destination name and custom domains before deploying. If you fork the project, choose your own Worker name and update the canonical, Open Graph, sitemap and GitHub URLs.

```sh
npx wrangler@4.111.0 deploy --config website/wrangler.jsonc --dry-run
npx wrangler@4.111.0 deploy --config website/wrangler.jsonc
```

Manage the custom hostname in the Worker’s Domains & Routes settings. Keep the app server and customer data private. No token, private domain configuration or account identifier is required in the repository.
