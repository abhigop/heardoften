import { test } from 'node:test'
import assert from 'node:assert/strict'
import { availableAnalyst } from '../server/analyst.js'
import { setting, teamKey } from '../server/env.js'

test('new operator settings take precedence, even when explicitly disabled', () => {
  const old = { SONORA_SEMANTIC: '1', SONORA_ANALYST: 'mini-codex' }
  assert.equal(setting('SEMANTIC', old), '1')
  assert.equal(setting('SEMANTIC', { ...old, HEARDOFTEN_SEMANTIC: '0' }), '0')
  assert.equal(availableAnalyst(old), true)
  assert.equal(availableAnalyst({ ...old, HEARDOFTEN_ANALYST: '' }), false)
  assert.equal(
    availableAnalyst({
      HEARDOFTEN_ANALYST: 'openrouter',
      HEARDOFTEN_OPENROUTER_KEY: 'test-only',
      HEARDOFTEN_OPENROUTER_MODEL: 'example/model',
    }),
    true,
  )
})

test('upgrades preserve the team key and fail closed on conflicting settings', () => {
  assert.equal(teamKey({ SONORA_KEY: 'original' }), 'original')
  assert.equal(teamKey({ HEARDOFTEN_KEY: 'original' }), 'original')
  assert.equal(teamKey({ HEARDOFTEN_KEY: 'original', SONORA_KEY: 'original' }), 'original')
  for (const key of ['different', '']) {
    assert.throws(() => teamKey({ HEARDOFTEN_KEY: key, SONORA_KEY: 'original' }), /Conflicting team/)
  }
})
