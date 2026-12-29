import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { zipSync, unzipSync } from 'fflate'
import assert from 'node:assert/strict'

// Package the source tree only. The build, logs, keys, browser artifacts, models and databases stay local.
const names = [
  '.gitignore',
  '.gitattributes',
  '.github/ISSUE_TEMPLATE/bug.yml',
  '.github/ISSUE_TEMPLATE/feature.yml',
  '.github/ISSUE_TEMPLATE/config.yml',
  '.github/pull_request_template.md',
  '.github/workflows/ci.yml',
  'CONTRIBUTING.md',
  'SECURITY.md',
  'LICENSE',
  'docs/overview.png',
  '.dockerignore',
  'package.json',
  'package-lock.json',
  'README.md',
  'output/pdf/heardoften-guide.pdf',
  'Dockerfile',
  'compose.yaml',
  'Open Heard Often.cmd',
  'Stop Heard Often.cmd',
  'Start Team.cmd',
  'semantic/.gitignore',
]
for (const root of [
  'public',
  'server',
  'server/providers',
  'scripts',
  'shared',
  'src',
  'docs',
  'test',
  'semantic',
]) {
  for (const f of readdirSync(root, { withFileTypes: true })) {
    // The marketing site has separate dependencies and is built from a full checkout.
    if (root === 'scripts' && f.name === 'build-web-demo.js') continue
    if (f.isFile() && /^[a-zA-Z0-9._-]+\.(js|jsx|css|md|html|svg|json)$/.test(f.name))
      names.push(root + '/' + f.name)
  }
}
const items = Object.fromEntries(names.sort().map((name) => ['heardoften/' + name, readFileSync(name)]))
const bytes = zipSync(items, { level: 9, mtime: new Date(2026, 0, 1) })
const copy = unzipSync(bytes)
assert.deepEqual(Object.keys(copy), Object.keys(items))
for (const name of Object.keys(copy)) assert.ok(items[name].equals(copy[name]))
mkdirSync('release', { recursive: true })
const output = 'release/heardoften-source.zip'
writeFileSync(output, bytes)
console.log(names.length + ' files, ' + bytes.length + ' bytes, verified round trip. ' + output)
console.log('SHA-256 ' + createHash('sha256').update(bytes).digest('hex'))
