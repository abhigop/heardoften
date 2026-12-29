import { spawn } from 'node:child_process'
import { existsSync, openSync, closeSync, mkdirSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { setting } from '../server/env.js'
const root = fileURLToPath(new URL('../', import.meta.url))
const url = 'http://127.0.0.1:47838/'
async function ready() {
  try {
    const r = await fetch(url + 'api/health', { redirect: 'error', signal: AbortSignal.timeout(1200) })
    const body = await r.json()
    return r.ok && body.app === 'sonora' && body.demo
  } catch {
    return false
  }
}
if (!(await ready())) {
  if (
    !existsSync(join(root, 'dist/index.html')) ||
    !existsSync(join(root, 'node_modules/express/package.json'))
  ) {
    throw Error('From the Heard Often folder, run npm ci and npm run build first.')
  }
  mkdirSync(join(root, 'data'), { recursive: true })
  const log = openSync(join(root, 'data', 'local-demo.log'), 'a', 0o600)
  try {
    const provisioned =
      existsSync(join(root, 'semantic/.models')) && existsSync(join(root, 'semantic/node_modules'))
    const child = spawn(process.execPath, ['server/main.js', '--demo'], {
      env: {
        ...process.env,
        PORT: '47838',
        HEARDOFTEN_SEMANTIC: setting('SEMANTIC') ?? (provisioned ? '1' : '0'),
      },
      cwd: root,
      detached: true,
      windowsHide: true,
      stdio: ['ignore', log, log],
    })
    child.unref()
    const until = Date.now() + 30000
    while (!(await ready())) {
      if (Date.now() > until || child.exitCode !== null)
        throw Error('Could not start Heard Often. Check port 47838 and data/local-demo.log.')
      await delay(250)
    }
  } finally {
    closeSync(log)
  }
}
console.log('Heard Often demo ready at ' + url)
if (process.platform === 'win32' && !process.argv.includes('--no-browser')) {
  const firefox = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
    .filter(Boolean)
    .map((base) => join(base, 'Mozilla Firefox', 'firefox.exe'))
    .find(existsSync)
  if (firefox) {
    const browser = spawn(firefox, ['-new-tab', url], { detached: true, stdio: 'ignore', shell: false })
    browser.once('error', () => console.error('Open the URL above in Firefox.'))
    browser.unref()
  } else console.log('Firefox not found. The demo URL is printed above.')
}
