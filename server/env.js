// New deployments use HEARDOFTEN_*. Read the previous prefix for upgrades.
// An explicit empty value disables a setting even if the old variable remains.
export function setting(name, env = process.env) {
  return env['HEARDOFTEN_' + name] ?? env['SONORA_' + name]
}

// Never accidentally open an existing installation using a different key.
export function teamKey(env = process.env) {
  if (env.SONORA_KEY && env.HEARDOFTEN_KEY != null && env.SONORA_KEY !== env.HEARDOFTEN_KEY)
    throw Error('Conflicting team encryption keys. Keep the original key in HEARDOFTEN_KEY.')
  return setting('KEY', env)
}
