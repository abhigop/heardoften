import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { artifacts, directory, verify } from '../semantic/artifacts.js'
import { createSemantic, maxSemanticThemes, maxSemanticItems } from '../server/semantic.js'
import { setting } from '../server/env.js'

const mustRun =
  setting('SEMANTIC') === '1' || process.env.npm_package_name === 'heardoften-local-semantic'
const installed =
  artifacts.every((file) => existsSync(new URL(file.name, directory))) &&
  existsSync(new URL('../semantic/node_modules/onnxruntime-web', import.meta.url))

function optIn(t, value) {
  const before = process.env.HEARDOFTEN_SEMANTIC
  process.env.HEARDOFTEN_SEMANTIC = value
  t.after(() => {
    if (before === undefined) delete process.env.HEARDOFTEN_SEMANTIC
    else process.env.HEARDOFTEN_SEMANTIC = before
  })
}

test('semantic suggestions only start with an explicit opt-in', async (t) => {
  optIn(t, '0')
  assert.equal(await createSemantic(), null)
  process.env.HEARDOFTEN_SEMANTIC = 'true'
  assert.equal(await createSemantic(), null)
})

test('a corrupt or truncated model artifact fails local verification', () => {
  const config = artifacts.find((file) => file.name === 'tokenizer_config.json')
  assert.throws(() => verify(config, Buffer.alloc(config.size)), /Unexpected contents/)
  assert.throws(() => verify(config, Buffer.alloc(1)), /Unexpected contents/)
})

const themes = [
  'Customers still charged after cancellation',
  'Reset password emails never arrive',
  'Checkout declines valid credit cards',
  'Sleep tracking stops overnight',
  'Refunds for late deliveries',
  'Unreadable text on small screens',
  'Biometric login for mobile users',
  'Android app keeps crashing',
  'International shipping costs',
].map((title) => ({ id: title, title }))

test(
  'optional model runs locally',
  {
    skip: !mustRun && !installed && 'Provision the optional semantic package to run inference tests.',
    timeout: 40000,
  },
  async (t) => {
    optIn(t, '1')
    const model = await createSemantic()
    t.after(() => model.close())
    await t.test('paraphrases rank across unrelated products without a vocabulary list', async () => {
      const queries = [
        'I ended my membership months ago, yet they took money from my account again today.',
        'I forgot my password and the link to recover it never showed up in my inbox.',
        'The payment page refuses my Visa every time, even with funds available.',
        'My watch misses the last couple of hours before I wake up.',
        "The parcel didn't come on time. Can I get my money back?",
        'I have to squint at the tiny letters on my phone.',
        'Could I unlock the app with a fingerprint?',
        'The app keeps shutting down on my Samsung phone.',
        'Can I see how much postage to France will be?',
      ]
      for (const [i, text] of queries.entries()) {
        const result = await model.rank({ text }, themes)
        assert.equal(result[0]?.themeId, themes[i].id, text)
        assert.ok(result[0].score >= 0.4 && result[0].score <= 1)
        assert.ok(result[0].reasons.length)
        assert.ok(result.length <= 3)
      }
    })
    await t.test('unrelated feedback and opposite transfer directions stay out', async () => {
      for (const text of [
        "What's the weather going to be like tomorrow?",
        'I wish my desk chair was more comfortable.',
        'Thank you for the help.',
        '',
      ]) {
        assert.deepEqual(await model.rank({ text }, themes), [])
      }
      assert.deepEqual(
        await model.rank({ text: 'Import transaction history as CSV' }, [
          { id: 'export', title: 'Export transaction history as CSV' },
        ]),
        [],
      )
    })
    await t.test('the latest examples are used even when the title is unchanged', async () => {
      const report = { text: 'I want to unlock the app with a fingerprint.' }
      const entry = {
        id: 'a',
        title: 'Mobile improvements',
        examples: ['I want to unlock the app with a fingerprint.'],
      }
      assert.equal((await model.rank(report, [entry]))[0]?.themeId, entry.id)
      entry.examples = ['The battery is draining and the phone gets very hot.']
      assert.deepEqual(await model.rank(report, [entry]), [])
    })
    await t.test('input, output and concurrency are bounded', async () => {
      const item = { text: themes[0].title }
      const overlapping = Array.from({ length: 8 }, (_, i) => ({ id: 'a' + i, title: item.text }))
      assert.equal((await model.rank(item, overlapping, 1)).length, 1)
      assert.equal((await model.rank(item, overlapping, 999)).length, 5)
      assert.equal((await model.rank(item, [themes[0], themes[0]])).length, 1)
      assert.deepEqual(await model.rank(item, [...Array(maxSemanticThemes).fill(null), themes[0]]), [])
      const jobs = themes.slice(0, 5).map((t) => model.rank({ title: t.title }, themes))
      await assert.rejects(model.rank(item, themes), /busy/)
      const replies = await Promise.all(jobs)
      for (const [i, result] of replies.entries()) assert.equal(result[0].themeId, themes[i].id)
    })
    await t.test('pair proposals compare distinct unlinked quotes in score order', async () => {
      const quotes = [
        { id: 'first', text: 'Our shipment came late. Can I get my money back?' },
        { id: 'second', text: 'You charged me after I cancelled the subscription.' },
        { id: 'third', text: 'I need a refund for my delayed parcel.' },
        { id: 'fourth', text: 'My membership ended last month but I was billed again.' },
        { id: 'last', text: 'Search should find warehouse inventory by item barcode.' },
      ]
      const pairs = await model.pairs(quotes)
      assert.deepEqual(
        pairs.map((p) => [p.firstId, p.secondId]),
        [
          ['first', 'third'],
          ['second', 'fourth'],
        ],
      )
      assert.ok(pairs.every((p) => p.score >= 0.54 && p.score <= 1))
      assert.ok(pairs[0].score >= pairs[1].score)
      assert.deepEqual(await model.pairs(quotes), pairs)
    })
    await t.test(
      'generic messages, conflicting requests, repeated IDs and overflow rows are skipped',
      async () => {
        for (const [a, b] of [
          ['Thank you for your help!', 'Thanks for your help.'],
          ['Great customer service. Highly recommended!', 'I highly recommend this service.'],
          ['The app is broken', 'This app is broken'],
          ['Upload contact details from a CSV', 'Download contact details to a CSV'],
          ['Enable Slack notifications', 'Disable Slack notifications'],
          ['Turn off Slack notifications', 'Turn on Slack notifications'],
          ['Set up a second device for account recovery', 'Sign out of all devices from my account page'],
          ['Messages are too frequent', 'Messages are missing'],
        ]) {
          assert.deepEqual(
            await model.pairs([
              { id: 'a', text: a },
              { id: 'b', text: b },
            ]),
            [],
            a,
          )
        }
        const item = { id: 'first', title: 'Barcode scanning', text: 'Scan a warehouse inventory barcode.' }
        assert.deepEqual(await model.pairs([item, item]), [])
        assert.deepEqual(
          await model.pairs([item, ...Array(maxSemanticItems - 1).fill(null), { ...item, id: 'b' }]),
          [],
        )
        assert.deepEqual(await model.pairs(), [])
      },
    )
    await model.close()
    await assert.rejects(model.rank({ text: themes[0].title }, themes), /unavailable/)
  },
)
