import test from 'node:test'
import assert from 'node:assert/strict'
import { seedData } from '../server/seed.js'
import {
  areas,
  categories,
  dateWindow,
  dayKey,
  priorities,
  segments,
  sentiments,
  statuses,
  totalPeople,
} from '../shared/model.js'

const now = new Date(2026, 11, 29, 11, 15)
const { themes, feedback } = seedData(now)
const unique = (items, key) => new Set(items.map((item) => item[key]))
const period = (items, asOf, offset = 0) => {
  const [start, end] = dateWindow(30, offset, asOf)
  return items.filter((f) => Date.parse(f.createdAt) >= start && Date.parse(f.createdAt) < end)
}

test('sample workspace is reproducible and independent across installations', () => {
  const next = seedData(new Date(+now))
  assert.deepEqual(next, { themes, feedback })
  next.themes[0].title = 'Changed in one workspace'
  next.feedback[0].tags.push('new tag')
  assert.deepEqual(seedData(now), { themes, feedback })
})

test('sample records use supported values, stable identities and distinct quotes', () => {
  assert.equal(unique(themes, 'id').size, themes.length)
  assert.equal(unique(feedback, 'id').size, feedback.length)
  assert.equal(new Set(feedback.map((f) => f.text.trim().toLowerCase())).size, feedback.length)
  const contacts = new Map()
  for (const t of themes) {
    assert.ok(t.title && t.description)
    assert.ok(areas.includes(t.area))
    assert.ok(priorities.includes(t.priority))
    assert.ok(statuses.includes(t.status))
    assert.ok([null, 'u1', 'u2', 'u3'].includes(t.ownerId))
  }
  for (const f of feedback) {
    if (f.themeId !== null) {
      const topic = themes.find((t) => t.id === f.themeId)
      assert.equal(topic?.area, f.area)
    }
    assert.ok(areas.includes(f.area))
    assert.ok(priorities.includes(f.urgency))
    assert.ok(sentiments.includes(f.sentiment))
    assert.ok(categories.includes(f.category))
    assert.ok(segments.includes(f.segment))
    if (f.source === 'App Store') assert.ok(!f.tags.includes('android'))
    assert.equal(typeof f.reviewed, 'boolean')
    assert.ok(f.tags.length && f.tags.every((tag) => tag.length > 0))
    assert.equal(new Set(f.tags).size, f.tags.length)
    assert.match(f.email, /^[a-z]+\.[a-z]+@[a-z0-9]+\.example$/)
    const contact = [f.person, f.company, f.segment]
    if (contacts.has(f.email)) assert.deepEqual(contacts.get(f.email), contact)
    else contacts.set(f.email, contact)
  }
  assert.ok(contacts.size > 150)
  assert.ok(unique(feedback, 'company').size > 30)
  assert.ok(feedback.some((f) => !f.themeId && !f.reviewed))
})

test('current dashboard has a balanced sentiment mix, actionable triage and six recent sources', () => {
  const current = period(feedback, now)
  const preview = current.slice(0, 6)
  assert.deepEqual(
    preview.map((f) => f.source),
    ['Intercom', 'Slack', 'Zendesk', 'Survey', 'GitHub', 'App Store'],
  )
  assert.equal(unique(preview, 'company').size, 6)
  assert.equal(unique(preview, 'person').size, 6)
  assert.ok(preview.every((f) => !f.reviewed))
  const queue = feedback.filter((f) => !f.reviewed)
  assert.ok(queue.length / feedback.length >= 0.15 && queue.length / feedback.length <= 0.2)
  assert.ok(
    queue.filter((f) => Date.parse(f.createdAt) >= dateWindow(10, 0, now)[0]).length > queue.length / 2,
  )
  const bySentiment = Object.groupBy(current, (f) => f.sentiment)
  for (const key of ['Positive', 'Neutral', 'Negative']) {
    assert.ok(bySentiment[key].length > current.length * 0.2)
    assert.ok(bySentiment.Mixed.length < bySentiment[key].length)
  }
  const bySource = Object.groupBy(current, (f) => f.source)
  const busiest = Object.keys(bySource).sort((a, b) => bySource[b].length - bySource[a].length)
  assert.deepEqual(busiest.slice(0, 3), ['Intercom', 'Slack', 'Zendesk'])
})

test('themes show both growing and falling demand, distinct people and returning customers', () => {
  const current = period(feedback, now)
  const previous = period(feedback, now, 30)
  const totals = themes
    .map(({ id, title }) => {
      const rows = current.filter((f) => f.themeId === id)
      assert.ok(unique(rows, 'source').size >= 2)
      assert.ok(totalPeople(rows) >= 4)
      return {
        title,
        people: totalPeople(rows),
        current: rows.length,
        previous: previous.filter((f) => f.themeId === id).length,
      }
    })
    .sort((a, b) => b.current - a.current)
  assert.deepEqual(
    totals.slice(0, 6).map((t) => t.title),
    [
      'Slow dashboard loading',
      'More export formats',
      'Slack notification controls',
      'Mobile app crashes',
      'Custom user permissions',
      'Recurring tasks',
    ],
  )
  assert.ok(totals[0].current > totals[0].previous)
  assert.ok(totals[3].current < totals[3].previous)
  assert.ok(totals.slice(0, 6).every((t) => t.people < t.current))
  const reports = current.filter((f) => f.themeId === 't4')
  assert.ok(
    reports.some(
      (f) =>
        f.sentiment === 'Positive' &&
        reports.some(
          (p) =>
            p.email === f.email &&
            p.source !== f.source &&
            p.sentiment === 'Negative' &&
            p.createdAt < f.createdAt,
        ),
    ),
  )
})

test('calendar periods are complete, correctly ordered and never in the future near midnight or a clock change', () => {
  for (const when of [
    new Date(2026, 0, 1, 0, 0),
    new Date(2026, 2, 22, 7, 53),
    new Date(2026, 9, 31, 23, 59),
    now,
  ]) {
    const items = seedData(when).feedback
    assert.ok(
      items.every((f, i) => Date.parse(f.createdAt) <= +when && (!i || items[i - 1].createdAt > f.createdAt)),
    )
    const current = period(items, when)
    const previous = period(items, when, 30)
    assert.equal(current.length, 377)
    assert.equal(previous.length, 284)
    assert.equal(current.length + previous.length, items.length)
    const days = Object.values(Object.groupBy(current, (f) => dayKey(f.createdAt))).map((day) => day.length)
    assert.ok(days.length >= 29)
    assert.ok(Math.max(...days) >= Math.min(...days) * 2)
  }
})
