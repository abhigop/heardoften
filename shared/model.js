import { band } from './ratings.js'
import { compileQuery, validPeriod } from './search.js'
export const categories = [
  'Feature request',
  'Bug',
  'Usability',
  'Performance',
  'Pricing',
  'Praise',
  'Question',
  'Other',
]
export const sentiments = ['Positive', 'Neutral', 'Negative', 'Mixed']
export const priorities = ['Critical', 'High', 'Medium', 'Low']
export const areas = [
  'Reporting',
  'Integrations',
  'Mobile',
  'Workspace',
  'Billing',
  'Security',
  'Notifications',
  'Onboarding',
  'Other',
]
export const statuses = ['New', 'Exploring', 'Planned', 'In progress', 'Shipped', 'Closed']
export const segments = ['Enterprise', 'Mid-market', 'SMB', 'Individual']
export const dimensions = {
  category: categories,
  area: areas,
  urgency: priorities,
  priority: priorities,
  status: statuses,
  sentiment: sentiments,
}
export const fields = {
  category: 'Category',
  area: 'Product area',
  urgency: 'Urgency',
  priority: 'Priority',
  status: 'Status',
  sentiment: 'Sentiment',
  ownerId: 'Owner',
  source: 'Source',
  segment: 'Segment',
  company: 'Company',
  themeId: 'Theme',
  person: 'Customer',
  tag: 'Tag',
  reviewed: 'Review',
  followUp: 'Follow-up',
  q: 'Search',
  days: 'Date range',
  customerKey: 'Customer',
  date: 'Date',
  period: 'Between',
  batch: 'Review batch',
  coverage: 'Data quality',
  identity: 'Identified',
  ratingKind: 'Rating type',
  ratingBand: 'Rating group',
  ratingScale: 'Scale',
}
export const initialViews = [
  { id: 'high', name: 'High urgency', filters: { urgency: ['Critical', 'High'] }, color: '#f18c50' },
  { id: 'features', name: 'Feature requests', filters: { category: ['Feature request'] }, color: '#8262df' },
  { id: 'mine', name: 'Assigned to me', filters: { ownerId: ['me'] }, color: '#27b29c' },
]
export function personKey(f) {
  if (f.email) return f.email.toLowerCase()
  if (f.person && !/^(unknown|anonymous|unnamed|customer|unknown customer)$/i.test(f.person))
    return (f.person + '|' + (f.company || '')).toLowerCase()
  return null
}
export function dayKey(v) {
  const d = new Date(v)
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}
export const keyText = (text) => (text || '').trim().toLowerCase().replace(/\s+/g, ' ')
export function totalPeople(list) {
  return new Set(list.map(personKey).filter(Boolean)).size
}
export function totalCompanies(list) {
  return new Set(list.map((f) => keyText(f.company)).filter(Boolean)).size
}
export const linked = (item, themeId) => item.themeId === themeId || item.otherThemes?.includes(themeId)
export const owners = (item, byId) => item.ownerId || byId[item.themeId]?.ownerId || ''
export function dateWindow(days, offset = 0, now = new Date()) {
  const day = new Date(now)
  day.setHours(0, 0, 0, 0)
  day.setDate(day.getDate() + 1 - offset)
  const end = +day
  day.setDate(day.getDate() - Number(days))
  return [+day, end]
}
export function filterItems(list, filters, byId, userId, window) {
  const matches = compileQuery(filters.q, byId)
  const period = validPeriod(filters.period) ? filters.period : null
  const tests = Object.entries(filters).filter(([k, v]) => Array.isArray(v) && v.length && k !== 'days')
  const range = window || (Number(filters.days) ? dateWindow(filters.days) : null)
  return list.filter((f) => {
    if (range && (Date.parse(f.createdAt) < range[0] || Date.parse(f.createdAt) >= range[1])) return false
    for (const [key, options] of tests) {
      if (key === 'coverage') {
        const checks = {
          'No identity': !personKey(f),
          'Missing company': !keyText(f.company),
          'Missing segment': !f.segment,
          Unassigned: !owners(f, byId),
          'Unlinked comment': !f.themeId && !f.scoreOnly,
          'Written feedback': !f.scoreOnly,
          'Score only': f.scoreOnly,
          'No source link': !f.url,
        }
        if (!options.some((k) => Object.hasOwn(checks, k) && checks[k])) return false
        continue
      }
      if (key === 'identity') {
        if (
          !options.some((v) =>
            v === 'Customers' ? personKey(f) : v === 'Companies' ? keyText(f.company) : false,
          )
        )
          return false
        continue
      }
      if (['ratingKind', 'ratingBand', 'ratingScale'].includes(key)) {
        const value = f.rating
          ? key === 'ratingKind'
            ? f.rating.kind
            : key === 'ratingBand'
              ? band(f.rating)
              : f.rating.kind + ' / ' + f.rating.max
          : 'none'
        if (!options.includes(value)) return false
        continue
      }
      if (key === 'batch') {
        if (!options.includes(f.id)) return false
        continue
      }
      if (key === 'period') {
        const date = dayKey(f.createdAt)
        if (!period || date < period[0] || date > period[1]) return false
        continue
      }
      if (key === 'date') {
        if (!options.includes(dayKey(f.createdAt))) return false
        continue
      }
      if (key === 'tag') {
        if (!options.some((v) => f.tags?.includes(v))) return false
        continue
      }
      if (key === 'themeId') {
        if (!options.some((v) => (v === 'none' ? !f.themeId : linked(f, v)))) return false
        continue
      }
      if (key === 'ownerId') {
        if (!options.some((v) => (v === 'me' ? userId : v) === (owners(f, byId) || 'none'))) return false
        continue
      }
      if (key === 'reviewed') {
        if (!options.includes(f.reviewed ? 'Reviewed' : 'Needs review')) return false
        continue
      }
      if (key === 'followUp') {
        if (!options.includes(f.followUp || 'None')) return false
        continue
      }
      if (key === 'customerKey') {
        if (!options.includes(personKey(f))) return false
        continue
      }
      if (!options.includes(f[key] || 'none')) return false
    }
    return !matches || matches(f)
  })
}
