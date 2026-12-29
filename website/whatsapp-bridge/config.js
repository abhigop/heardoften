import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, realpathSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'

function privateAccess(dir, files) {
  if (process.platform === 'win32') {
    // Use SIDs so this works on localized Windows installs.
    const script = `
      $ErrorActionPreference = 'Stop'
      $current = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
      $allowed = @($current,'S-1-5-18','S-1-5-32-544')
      foreach ($item in ($env:CHECK_PATHS | ConvertFrom-Json)) {
        $acl = Get-Acl -LiteralPath $item
        if ($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -notin $allowed) { exit 2 }
        foreach ($rule in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])) {
          if ($rule.AccessControlType -eq 'Allow' -and $rule.IdentityReference.Value -notin $allowed) { exit 3 }
        }
      }`
    try {
      const { SystemRoot } = process.env
      execFileSync(
        join(SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
        ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script],
        {
          windowsHide: true,
          timeout: 15000,
          stdio: 'ignore',
          env: { SystemRoot, CHECK_PATHS: JSON.stringify([dir, ...files]) },
        },
      )
      return true
    } catch {
      return false
    }
  }
  return [dir, ...files].every((path) => {
    const stat = lstatSync(path)
    return stat.uid === process.getuid() && (stat.mode & 0o077) === 0
  })
}

export function settings(env = process.env) {
  const { WHATSAPP_NUMBER: number, HEARDOFTEN_WA_TOKEN: token, HEARDOFTEN_WA_DIR: path } = env
  if (!/^[1-9]\d{6,14}$/.test(number || ''))
    throw new Error('Invalid WHATSAPP_NUMBER. Use international digits only.')
  if (!/^[A-Za-z0-9_-]{32,160}$/.test(token || '')) throw new Error('Invalid HEARDOFTEN_WA_TOKEN.')
  if (
    !path ||
    !isAbsolute(path) ||
    path.startsWith('\\\\') ||
    path.startsWith('//') ||
    !existsSync(path) ||
    !lstatSync(path).isDirectory()
  )
    throw new Error('Set HEARDOFTEN_WA_DIR to an existing private directory.')
  const dir = realpathSync(path)
  const rel = relative(realpathSync(resolve(import.meta.dirname, '../..')), dir)
  if (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep))
    throw new Error('Keep credentials outside the checkout.')
  const files = []
  for (const name of [
    'pair.html',
    ...['session.sqlite', 'queue.sqlite'].flatMap((name) =>
      ['', '-wal', '-shm', '-journal'].map((suffix) => name + suffix),
    ),
  ]) {
    const file = join(dir, name)
    const stat = lstatSync(file, { throwIfNoEntry: false })
    if (!stat) continue
    if (!stat.isFile() || stat.nlink !== 1) throw new Error('Unsafe private state file.')
    files.push(file)
  }
  if (!privateAccess(dir, files))
    throw new Error('Restrict session directory and files to the current user before starting.')
  return { number, token, dir }
}
