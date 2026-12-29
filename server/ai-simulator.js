// A safe rehearsal for the sample workspace. Only use the supplied, masked
// excerpts. There is no CLI, remote model or generative translation in this path.
import { analyze } from './engine.js'
import { discover } from './discovery.js'

function passage(text, limit) {
  return text
    .split(/\[[a-z]+\]/gi)
    .map((part) => part.trim())
    .sort((a, b) => b.length - a.length)[0]
    .slice(0, limit)
}
export async function simulate(input, signal, purpose) {
  const rows = input.excerpts.map(({ id, text }) => ({ id, text, ...analyze({ text }), source: id }))
  if (purpose === 'triage') {
    const { text, category, area, urgency, sentiment } = rows[0]
    return {
      excerpt: 'E1',
      quote: passage(text, 300),
      language: 'English',
      translation: '',
      category,
      area,
      urgency,
      sentiment,
    }
  }
  if (purpose === 'group') {
    const { groups } = await discover(rows.map((r) => ({ ...r, createdAt: '' })))
    return {
      groups: groups.flatMap((g) => {
        const evidence = g.ids
          .map((id) => ({ excerpt: id, quote: passage(rows.find((r) => r.id === id).text, 240) }))
          .filter((e) => e.quote.length >= 12)
        if (evidence.length < 2) return []
        const area = rows.find((r) => r.id === g.ids[0]).area
        return [
          {
            title: area + ' feedback',
            problem: 'Check the shared request in the selected reports.',
            evidence,
          },
        ]
      }),
    }
  }
  // Return only short verbatim examples that meet the same rules as the real provider.
  return {
    findings: rows
      .map(({ id, text }) => {
        const quote = passage(text, 180)
        return { excerpt: id, quote, finding: quote }
      })
      .filter((row) => row.quote.length >= 12)
      .slice(0, 4),
  }
}
