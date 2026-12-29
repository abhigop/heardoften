// Use the same locked Node package and unmodified WASM binary as the laptop
// listener. The Worker runtime needs a static WASM import and native WebSockets.
import { build } from 'esbuild'
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { builtinModules } from 'node:module'

const here = import.meta.dirname
const out = join(here, 'dist')
const core = join(here, '../node_modules/baileys-core/dist')
const disabled = new Set(['audio-decode', 'sharp', 'jimp', 'link-preview-js', 'better-sqlite3'])
mkdirSync(out, { recursive: true })
copyFileSync(join(core, 'wasm/nosimd.wasm'), join(out, 'baileys.wasm'))
const adapters = {
  name: 'edge-listener',
  setup(es) {
    es.onResolve({ filter: /^ws$/ }, () => ({ path: join(here, 'transport.js') }))
    es.onResolve({ filter: /^\.\/baileys\.wasm$/ }, () => ({ path: './baileys.wasm', external: true }))
    es.onResolve({ filter: /.*/ }, ({ path }) => {
      if (builtinModules.includes(path))
        return { path: path.startsWith('node:') ? path : 'node:' + path, external: true }
      if (disabled.has(path) || path === 'pino') return { path, namespace: 'disabled' }
    })
    es.onLoad({ filter: /.*/, namespace: 'disabled' }, ({ path }) => ({
      contents:
        path === 'pino'
          ? 'export default () => ({level:"silent",child(){return this},trace(){},debug(){},info(){},warn(){},error(){},fatal(){}})'
          : 'throw Error("Unsupported optional dependency")',
    }))
    es.onLoad({ filter: /[\\/]baileys[\\/]lib[\\/]Utils[\\/]link-preview\.js$/ }, () => ({
      contents:
        'export const getUrlInfo = async () => undefined; export const assertPublicHttpUrl = async () => {throw Error("Link previews disabled")}',
    }))
    es.onLoad({ filter: /[\\/]baileys-core[\\/]dist[\\/]index\.js$/ }, ({ path }) => {
      const js = readFileSync(path, 'utf8')
      const start = js.indexOf('var SIMD_PROBE =')
      const end = js.indexOf('export {', start)
      if (
        start < 0 ||
        end < 0 ||
        !js.slice(start, end).includes('var __wasmSimdActive = initializeWasm(resolveWasm)')
      )
        throw Error('Review the Baileys WASM loader before upgrading.')
      return {
        contents:
          js.slice(0, start) +
          'import wasmModuleAsset from "./baileys.wasm"; initSync({module:wasmModuleAsset}); var __wasmSimdActive=false;\n' +
          js.slice(end),
      }
    })
  },
}
await build({
  absWorkingDir: here,
  entryPoints: ['worker.js'],
  bundle: true,
  minify: true,
  platform: 'node',
  format: 'esm',
  target: 'es2022',
  external: ['cloudflare:workers'],
  outfile: join(out, 'worker.js'),
  plugins: [adapters],
  legalComments: 'eof',
  logLevel: 'info',
})
