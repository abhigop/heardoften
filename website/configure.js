// Generate the gitignored Wrangler configuration for one D1 database.
// No secrets and no DNS changes. Run from the repository root.
import { readFileSync, writeFileSync } from 'node:fs'
const file = (name) => new URL(name, import.meta.url)
const config = JSON.parse(readFileSync(file('wrangler.jsonc'), 'utf8'))
const id = process.env.HEARDOFTEN_DATABASE_ID
if (
  !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id || '') ||
  !/[1-9a-f]/i.test(id)
)
  throw Error('Set HEARDOFTEN_DATABASE_ID to the actual D1 database UUID.')
config.d1_databases[0].database_id = id
writeFileSync(file('wrangler.live.jsonc'), JSON.stringify(config, null, 2) + '\n', { mode: 0o600 })
