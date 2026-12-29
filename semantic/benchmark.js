// Reproducible offline diagnostic. No application server, database or customer data.
import { pathToFileURL } from 'node:url'
import { seedData } from '../server/seed.js'
import { createMatcher } from '../server/engine.js'
import { createSemantic } from '../server/semantic.js'

async function benchmark() {
  const { themes, feedback } = seedData(new Date('2026-12-28T12:00:00Z'))
  const used = new Set()
  for (const theme of themes) {
    const examples = feedback.filter((item) => item.themeId === theme.id).slice(0, 2)
    theme.examples = examples.map((item) => item.text)
    for (const item of examples) used.add(item.id)
  }
  const match = createMatcher()
  const remaining = feedback.filter(
    (item) => !used.has(item.id) && !match({ text: item.text }, themes).themeId,
  )
  const timings = []
  const report = [0.4, 0.45, 0.5].map((minimum) => ({
    minimum,
    offered: 0,
    firstAgrees: 0,
    anyAgrees: 0,
    noReferenceLabel: 0,
  }))
  process.env.HEARDOFTEN_SEMANTIC = '1'
  const start = performance.now()
  const model = await createSemantic()
  const init = performance.now() - start
  try {
    for (const item of remaining) {
      const entered = performance.now()
      const matches = await model.rank({ text: item.text }, themes)
      timings.push(performance.now() - entered)
      for (const row of report) {
        const proposals = matches.filter((hit) => hit.score >= row.minimum)
        if (!proposals.length) continue
        row.offered++
        if (!item.themeId) row.noReferenceLabel++
        if (proposals[0].themeId === item.themeId) row.firstAgrees++
        if (proposals.some((hit) => hit.themeId === item.themeId)) row.anyAgrees++
      }
    }
    const first = timings.shift()
    timings.sort((a, b) => a - b)
    const percentile = (fraction) => Math.round(timings[Math.floor(timings.length * fraction)])
    console.log('Fictional reports left open by the rules', remaining.length)
    console.table(report)
    console.log('Milliseconds', {
      modelStartup: Math.round(init),
      firstRanking: Math.round(first),
      warmMedian: percentile(0.5),
      warmP95: percentile(0.95),
    })
    console.log('Process resident memory in MB', Math.round(process.memoryUsage.rss() / 1e6))
  } finally {
    await model.close()
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await benchmark()
