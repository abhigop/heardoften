import { useState } from 'react'
import { ArrowUpRight, ChartNoAxesCombined } from 'lucide-react'
import { useApp, Select, CopyButton, SourceIcon, Empty, fmt, dateLabel, Btn } from './ui.jsx'
import { drivers } from '../shared/drivers.js'
import { fields } from '../shared/model.js'
import './drivers.css'

const change = (v) => (v > 0 ? '+' + fmt(v) : fmt(v))
const percent = (v) => (v == null ? '—' : (v * 100).toFixed(1) + '%')
const movement = (v) =>
  v == null ? 'No comparison' : Math.abs(v) < 0.05 ? 'Flat share' : (v > 0 ? '+' : '') + v.toFixed(1) + ' pp'
const choices = ['source', 'segment', 'category', 'sentiment', 'urgency']
function periodText(values) {
  return values.map((v) => dateLabel(v + 'T12:00:00')).join(' – ')
}
function direction({ delta, points }) {
  if (points === null) return 'Both periods need written feedback for a share comparison.'
  if (delta > 0 && points < 0.05) return 'More reports, but the theme’s share did not grow.'
  if (delta < 0 && points >= 0.05) return 'Fewer reports, but the theme took a larger share of feedback.'
  if (!delta && Math.abs(points) < 0.05) return 'Report count and share held steady.'
  if (points >= 0.05) return 'This theme took a larger share of feedback.'
  if (points <= -0.05) return 'This theme took a smaller share of feedback.'
  return 'Its share of feedback held steady.'
}
export function ThemeDrivers({ theme }) {
  const { feedback, go, filters } = useApp()
  const [days, windowSize] = useState([7, 14, 30, 60, 90].includes(filters.days) ? filters.days : 30)
  const [field, group] = useState(choices.includes(filters.breakdown) ? filters.breakdown : 'source')
  const [limit, more] = useState(8)
  const stats = drivers(feedback, theme.id, days, field)
  const { older, recent, dates, items } = stats
  const maximum = Math.max(1, ...items.flatMap((d) => [d.older.count, d.recent.count]))
  const open = (key, name) =>
    go('feedback', {
      themeId: [theme.id],
      coverage: ['Written feedback'],
      period: dates[key],
      ...(name && { [field]: [name] }),
    })
  const link = location.origin + '/#/themes/' + theme.id + '?tab=trends&days=' + days + '&breakdown=' + field
  const summary = [
    theme.title,
    'All written feedback · ' + days + ' complete days per period',
    ...['older', 'recent'].map((key) => {
      const r = stats[key]
      return (
        dates[key].join(' to ') +
        ' · ' +
        r.count +
        ' of ' +
        r.total +
        ' reports · ' +
        r.people +
        ' identified customers · ' +
        percent(key === 'older' ? stats.before : stats.after)
      )
    }),
    direction(stats),
    fields[field] + ' changes by absolute size',
    ...items
      .slice(0, 5)
      .map(
        (d) =>
          (d.name === 'none' ? 'Unknown' : d.name) +
          ' · ' +
          d.older.count +
          ' → ' +
          d.recent.count +
          ' reports',
      ),
    link,
  ].join('\n')
  return (
    <section className="theme-drivers">
      <div className="row spread">
        <h3>What changed?</h3>
        <Select
          aria-label="Trend period"
          value={days}
          options={[7, 14, 30, 60, 90].map((value) => ({ value, label: value + ' days' }))}
          onChange={(e) => windowSize(+e.target.value)}
        />
      </div>
      <p>
        Workspace-wide written feedback. Compares complete days through yesterday, independently of page
        filters.
      </p>
      {!items.length ? (
        <Empty icon={ChartNoAxesCombined} title="No reports in these periods">
          Choose a longer period to look for changes.
        </Empty>
      ) : (
        <>
          <div className="trend-comparison">
            {['older', 'recent'].map((key) => {
              const r = stats[key]
              return (
                <button key={key} disabled={!r.count} onClick={() => open(key)}>
                  <small>
                    <i />
                    {key === 'older' ? 'Previous' : 'Recent'}
                    {r.count > 0 && <ArrowUpRight size={16} />}
                  </small>
                  <b>
                    {fmt(r.count)} <span>of {fmt(r.total)}</span>
                  </b>
                  <span>
                    {percent(key === 'older' ? stats.before : stats.after)} share · {fmt(r.people)} people
                  </span>
                  <small>{periodText(dates[key])}</small>
                </button>
              )
            })}
          </div>
          <div className="trend-context">
            <strong>
              {change(stats.delta)} reports · {movement(stats.points)}
            </strong>
            <span>{direction(stats)}</span>
            {(recent.count < 5 || older.count < 5) && (
              <span>Fewer than five reports in at least one period. Check individual cases.</span>
            )}
          </div>
          <div className="row spread">
            <h3>Break down by</h3>
            <Select
              aria-label="Trend breakdown"
              value={field}
              options={choices.map((value) => ({ value, label: fields[value] }))}
              onChange={(e) => {
                group(e.target.value)
                more(8)
              }}
            />
          </div>
          <p>
            Largest changes first. Open either count to see the reports. Percentages use all written feedback
            in that group.
          </p>
          <div className="driver-row driver-labels">
            <span>{fields[field]}</span>
            <span>Previous</span>
            <span>Recent</span>
            <span>Change</span>
          </div>
          {items.slice(0, limit).map((d) => (
            <div key={d.name} className="driver-row">
              <b>
                {field === 'source' && <SourceIcon name={d.name} size={17} />}
                {d.name === 'none' ? 'Unknown' : d.name}
              </b>
              {['older', 'recent'].map((key) => (
                <button
                  key={key}
                  disabled={!d[key].count}
                  title={'Open ' + key + ' reports for ' + d.name}
                  onClick={() => open(key, d.name)}
                >
                  <b>{fmt(d[key].count)}</b>
                  <span>{percent(key === 'older' ? d.before : d.after)}</span>
                  <span className="driver-access">
                    {key} reports for {d.name}
                  </span>
                  <i style={{ width: (100 * d[key].count) / maximum + '%' }} />
                </button>
              ))}
              <strong>{change(d.delta)}</strong>
            </div>
          ))}
          {items.length > limit && (
            <Btn kind="text" onClick={() => more(limit + 12)}>
              Show more groups
            </Btn>
          )}
          <p>
            pp means percentage points. A dash means no written feedback. Changes in source coverage or
            customer mix can affect the numbers.
          </p>
          <div>
            <CopyButton value={summary} kind="small">
              Copy trend summary
            </CopyButton>
          </div>
        </>
      )}
    </section>
  )
}
