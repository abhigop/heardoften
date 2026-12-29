import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
const path = join(
  resolve(process.env.DATA_DIR || 'data'),
  process.argv.includes('--team') ? 'team' : 'demo',
  'running.json',
)
try {
  const { port, token } = JSON.parse(readFileSync(path))
  const res = await fetch('http://127.0.0.1:' + Number(port) + '/_stop', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
    redirect: 'error',
  })
  console.log(res.ok ? 'Heard Often stopped.' : 'The server did not accept this stop request.')
} catch {
  console.log('No running local Heard Often instance found.')
}
