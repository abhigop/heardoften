import { build } from 'esbuild'
import { cpSync } from 'node:fs'
await build({
  entryPoints: ['src/app.jsx'],
  bundle: true,
  minify: true,
  outdir: 'dist',
  target: 'es2022',
  jsx: 'automatic',
  legalComments: 'eof',
  loader: { '.woff2': 'file' },
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'info',
})
cpSync('public', 'dist', { recursive: true })
