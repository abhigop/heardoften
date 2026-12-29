import { build } from 'esbuild'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const outdir = 'website/public/demo'
const source = 'website/demo'
const nodeModules = source + '/node_modules/'
const database = resolve(source, 'database.js')
mkdirSync(outdir, { recursive: true })

const result = await build({
  entryPoints: { app: source + '/main.jsx' },
  bundle: true,
  write: false,
  minify: true,
  format: 'esm',
  metafile: true,
  outdir,
  target: 'es2022',
  jsx: 'automatic',
  legalComments: 'eof',
  loader: { '.woff2': 'file' },
  alias: Object.fromEntries(
    ['sqlite', 'crypto', 'worker_threads', 'path', 'url'].map((mod) => ['node:' + mod, database]),
  ),
  inject: [resolve(source, 'byte-length.js')],
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [
    {
      name: 'browser-only',
      setup(build) {
        build.onResolve(
          { filter: /^\.\/(web-demo\.js|(portal|surveys|ai-review|ai-policy|settings|delivery)\.jsx)$/ },
          () => ({ path: resolve(source, 'controls.jsx') }),
        )
        build.onResolve({ filter: /^\.\/connectors\.js$/ }, () => ({ path: resolve('shared/record.js') }))
      },
    },
  ],
})
// Review newly introduced server dependencies before shipping their code to
// the public site. The listed modules contain no production configuration.
const allowed = new Set(
  [
    'store',
    'changes',
    'repeats',
    'work',
    'engine',
    'rules',
    'seed',
    'samples',
    'grouping',
    'env',
    'semantic',
    'related',
    'discovery',
    'workflow',
    'examples',
    'accounts',
    'briefs',
    'ai-policy',
    'ai-simulator',
    'analyst',
  ].map((name) => 'server/' + name + '.js'),
)
for (const input of Object.keys(result.metafile.inputs)) {
  if (input.startsWith('server/') && !allowed.has(input))
    throw Error('Unexpected server dependency in demo bundle: ' + input)
}
for (const file of result.outputFiles) writeFileSync(file.path, file.contents)
copyFileSync(source + '/index.html', outdir + '/index.html')
copyFileSync('public/heardoften.svg', outdir + '/heardoften.svg')
copyFileSync(nodeModules + 'sql.js/dist/sql-wasm-browser.wasm', outdir + '/sql-wasm-browser.wasm')
const licenses = [
  nodeModules + 'sql.js/LICENSE',
  nodeModules + '@noble/hashes/LICENSE',
  'node_modules/@fontsource-variable/geist/LICENSE',
  'node_modules/lucide-react/LICENSE',
  'node_modules/papaparse/LICENSE',
  'node_modules/react/LICENSE',
  'node_modules/react-dom/LICENSE',
  'node_modules/scheduler/LICENSE',
  'node_modules/simple-icons/LICENSE.md',
]
writeFileSync(
  outdir + '/licenses.txt',
  licenses.map((path) => path.split('node_modules/').at(-1) + '\n' + readFileSync(path, 'utf8')).join('\n'),
)
console.log('Static browser demo built in ' + outdir)
