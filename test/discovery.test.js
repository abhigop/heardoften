import { test } from 'node:test'
import assert from 'node:assert/strict'
import { discover } from '../server/discovery.js'
import { discoveryExamples } from '../server/samples.js'
import { seedData } from '../server/seed.js'

test('recent discovery finds human-reviewable cross-source pairs, without mutating inputs', async () => {
  const items = discoveryExamples()
  const before = structuredClone(items)
  const { groups } = await discover(items)
  assert.ok(groups.length >= 2)
  const ids = new Set()
  for (const g of groups) {
    const matches = items.filter((f) => g.ids.includes(f.id))
    assert.equal(new Set(matches.map((f) => f.suggestedTitle)).size, 1)
    for (const id of g.ids) {
      assert.ok(!ids.has(id))
      ids.add(id)
    }
  }
  assert.deepEqual(before, items)
})
test('discovery ignores a common vocabulary across opposite intentions and duplicate people', async () => {
  const items = seedData().feedback.filter(
    (f) =>
      f.text.includes('second device for account recovery') || f.text.includes('sign out of all devices'),
  )
  assert.equal(items.length, 2)
  const model = { pairs: async () => [{ firstId: items[0].id, secondId: items[1].id, score: 0.7 }] }
  assert.equal((await discover(items, model)).groups.length, 0)
  const [one, two] = discoveryExamples()
  assert.equal((await discover([one, { ...two, email: one.email }])).groups.length, 0)
  assert.equal((await discover([one, { ...two, manualLink: true }])).checked, 1)
})
