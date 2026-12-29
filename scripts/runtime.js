// Build an install-free application archive using the exact locked production
// packages in a fresh staging area. No files from the operator's data directory.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { mkdirSync, mkdtempSync, copyFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { zipSync, unzipSync } from 'fflate'

const out = 'release/heardoften-runtime.zip'
const stage = mkdtempSync(join(tmpdir(), 'heardoften-runtime-'))
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'))
for (const name of ['package.json', 'package-lock.json']) copyFileSync(name, join(stage, name))
assert.ok(process.env.npm_execpath, 'Use npm run release:runtime')
execFileSync(
  process.execPath,
  [
    process.env.npm_execpath,
    'ci',
    '--ignore-scripts',
    '--omit=dev',
    '--no-fund',
    '--no-audit',
    '--prefer-offline',
  ],
  { cwd: stage, stdio: 'inherit' },
)
const items = {}
const add = (path, base = '.') => {
  const key = 'heardoften/' + path
  assert.ok(!path.includes('..') && !path.startsWith('/') && !path.includes('\\'))
  assert.ok(!items[key], 'Duplicate path ' + path)
  items[key] = readFileSync(join(base, path))
  if (path.startsWith('docs/') && path.endsWith('.md')) {
    const text = items[key]
      .toString('utf8')
      .replace(
        /\[([^\]]+)\]\(\.\.\/((?:test|semantic)\/[^)]+)\)/g,
        (_, label, source) => label + ' (source edition, ' + source + ')',
      )
    items[key] = Buffer.from(text)
  }
}
for (const path of [
  'Open Heard Often.cmd',
  'Stop Heard Often.cmd',
  'Start Team.cmd',
  'README.md',
  'SECURITY.md',
  'LICENSE',
  'CONTRIBUTING.md',
  'docs/overview.png',
  'output/pdf/heardoften-guide.pdf',
  'package.json',
  'package-lock.json',
  'scripts/open.js',
  'scripts/stop.js',
  'scripts/recover.js',
  'scripts/backup.js',
])
  add(path)
for (const dir of ['server', 'server/providers', 'shared', 'docs', 'dist']) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (!e.isFile()) continue
    const allowed =
      dir === 'dist'
        ? /^(app\.(js|css)|index\.html|heardoften\.svg|heardoften-widget\.js|geist-[a-z-]+-[a-zA-Z0-9]+\.woff2)$/
        : dir === 'docs'
          ? /^[a-z-]+\.md$/
          : /^[A-Za-z-]+\.js$/
    if (allowed.test(e.name)) add(dir + '/' + e.name)
  }
}
for (const f of ['app.js', 'app.css', 'index.html', 'heardoften.svg', 'heardoften-widget.js'])
  assert.ok(items['heardoften/dist/' + f])
for (const [, font] of items['heardoften/dist/app.css']
  .toString()
  .matchAll(/url\(["']?\.\/(geist-[-a-zA-Z0-9]+\.woff2)/g))
  assert.ok(items['heardoften/dist/' + font])
const bundled = new Set([
  'react',
  'react-dom',
  'scheduler',
  'simple-icons',
  'lucide-react',
  '@fontsource-variable/geist',
])
const notices = [
  '# Heard Often ' + lock.version + ' dependencies',
  '',
  'The application includes these production packages or their bundled browser code. Original license files are included where supplied.',
  '',
  '| Package | Version | License |',
  '| --- | --- | --- |',
]
function copyPackage(path) {
  for (const e of readdirSync(join(stage, path), { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue
    const target = path + '/' + e.name
    if (e.isDirectory()) copyPackage(target)
    else if (e.isFile()) add(target, stage)
  }
}
for (const [path, info] of Object.entries(lock.packages)) {
  if (!path || info.dev) continue
  const name = path.split('node_modules/').at(-1)
  const record = JSON.parse(readFileSync(join(stage, path, 'package.json'), 'utf8'))
  assert.equal(record.version, info.version)
  notices.push(
    '| ' + name + ' | ' + info.version + ' | ' + (info.license || record.license || 'See package') + ' |',
  )
  if (bundled.has(name)) {
    const licenses = readdirSync(join(stage, path)).filter((n) =>
      /^(license|ofl|notice|copyright)(\.|$)/i.test(n),
    )
    assert.ok(licenses.length, 'No license found in ' + path)
    for (const license of licenses) add(path + '/' + license, stage)
  } else copyPackage(path)
}
items['heardoften/THIRD-PARTY.md'] = Buffer.from(notices.join('\n') + '\n')
items['heardoften/START-HERE.txt'] = Buffer.from(
  [
    'Heard Often ' + lock.version + ' | Ready-to-run edition',
    '',
    'Extract the entire folder before starting. Use Node.js 24 with node on your PATH.',
    'This package includes the built browser app and runtime dependencies. No package install is needed.',
    'Use the separate source archive for development, rebuilding, Docker or automated tests.',
    '',
    'Demo with fictional data only',
    '  Windows: Open Heard Often.cmd      Terminal: node server/main.js --demo',
    '  http://127.0.0.1:47838/      Stop: Stop Heard Often.cmd or node scripts/stop.js',
    '  Illustrated walkthrough and sample decision brief: output/pdf/heardoften-guide.pdf',
    '',
    'Private team workspace',
    '  Windows: Start Team.cmd       Terminal: node server/main.js',
    '  http://127.0.0.1:47839/      First admin token: data/team/setup-token.txt',
    '  Stop: Ctrl+C in the terminal. For remote users configure HTTPS using docs/deploy.md.',
    '  Keep data private and retain the encryption key separately. Back up before updates.',
    '',
    'Never run this copy against an existing team database at the same time as another server.',
    'Optional language models and AI providers are disabled by default. Read docs/analyst.md for setup.',
    'See README.md for a demo walkthrough, source integrations and product limitations.',
    'Website: https://heardoften.com/     GitHub: https://github.com/abhigop/heardoften',
  ].join('\r\n'),
)
const bytes = zipSync(items, { level: 9, mtime: new Date(2026, 0, 1) })
const check = unzipSync(bytes)
assert.deepEqual(Object.keys(check), Object.keys(items))
for (const name in items) {
  assert.doesNotMatch(name, /^heardoften\/(data|\.browser|semantic|release)\/|\.(?:log|pem|key|sqlite)$/i)
  assert.ok(items[name].equals(check[name]))
}
mkdirSync('release', { recursive: true })
writeFileSync(out, bytes)
console.log(Object.keys(items).length + ' files, ' + bytes.length + ' bytes, verified round trip. ' + out)
console.log('SHA-256 ' + createHash('sha256').update(bytes).digest('hex'))
