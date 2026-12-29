import { dayKey, owners } from '../shared/model.js'
import { moveDay } from '../shared/outcomes.js'
// Only enrich unedited fictional records in the local demo. Keep user additions,
// changes and earlier release dates intact when the demo service restarts.
export function demoDecisions(store, space) {
  const s = store.scope(space)
  if (!s.get('meta', 'sampleEstimates'))
    s.transaction(() => {
      const samples = [
        [
          'Slow dashboard loading',
          1650,
          2,
          80,
          4,
          'Most large dashboards load slowly in the weekly reporting flow. Compare the effect of caching with the cost of a redesign.',
        ],
        [
          'More export formats',
          720,
          1,
          80,
          2.5,
          'One new export format and compatibility checks for the reporting flow.',
        ],
        [
          'Mobile app crashes',
          850,
          3,
          80,
          2,
          'Crash reports point to a repeatable attachment failure on mobile. Include time for regression tests.',
        ],
        [
          'Slack notification controls',
          1080,
          1,
          50,
          2,
          'Assumes some teams will want quieter channels. Confirm which notification types matter.',
        ],
        [
          'Custom user permissions',
          490,
          2,
          80,
          3,
          'Estimate covers two additional roles and permission tests.',
        ],
      ]
      for (const [title, reach, impact, confidence, effort, assumptions] of samples) {
        const t = s.list('theme').find((t) => t.title === title && /^t\d+$/.test(t.id))
        if (
          t &&
          !t.estimate &&
          !store.db.prepare('SELECT 1 FROM history WHERE space=? AND subject=? LIMIT 1').get(space, t.id)
        )
          s.put('theme', {
            ...t,
            estimate: {
              reach,
              impact,
              confidence,
              effort,
              assumptions,
              by: 'Demo planning team',
              at: new Date().toISOString(),
            },
          })
      }
      s.put('meta', { id: 'sampleEstimates', edition: 1 })
    })
  if (s.get('meta', 'sampleDecisions')) return
  const untouched = store.db.prepare('SELECT 1 FROM history WHERE space=? AND subject=? LIMIT 1')
  s.transaction(() => {
    const initial = s.list('theme')
    const themes = Object.fromEntries(initial.map((t) => [t.id, t]))
    const today = dayKey(new Date())
    const launches = initial.filter(
      (t) => t.status === 'Shipped' && /^t\d+$/.test(t.id) && !t.releaseDate && !untouched.get(space, t.id),
    )
    const goals = {
      'Faster project setup':
        'Check whether new teams can start a project without clearing example tasks or dates.',
      'Dark mode': 'Check whether customers can read charts and embedded views in low light.',
      'Bulk task editing':
        'Check for reports about changing multiple dates or owners and previewing the result.',
    }
    launches.forEach((t, i) => {
      if (Object.hasOwn(goals, t.title))
        s.put('theme', { ...t, releaseDate: moveDay(today, -16 - i * 4), outcomeGoal: goals[t.title] })
    })
    const list = s
      .list('feedback')
      .filter(
        (f) =>
          f.sample &&
          !f.archived &&
          f.followUp === 'None' &&
          f.email &&
          f.themeId &&
          f.source !== 'Survey' &&
          f.sentiment !== 'Positive' &&
          !untouched.get(space, f.id),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    const customers = new Set()
    for (const id of ['u1', 'u2', 'u3']) {
      const queue = list.filter((f) => owners(f, themes) === id && !customers.has(f.email))
      let count = 0
      for (const f of queue) {
        if (customers.has(f.email)) continue
        const offset = [-1, 0, 3, 5][count]
        if (moveDay(today, offset) < dayKey(f.createdAt)) continue
        customers.add(f.email)
        s.put('feedback', { ...f, followUp: 'Requested', followUpDue: moveDay(today, offset) })
        if (++count === 4) break
      }
    }
    s.put('meta', { id: 'sampleDecisions', edition: 1 })
  })
}
