import { useEffect, useMemo, useState } from 'react'
import { ArrowUpRight, CalendarDays, ChartNoAxesColumn, ChevronRight, Info, Radar } from 'lucide-react'
import { dayKey } from '../shared/model.js'
import { fromDate } from '../shared/brief.js'
import { digestFilters, digestText, digestWeeks, weeklyDigest } from '../shared/digest.js'
import {
  Btn,
  CopyButton,
  Empty,
  Header,
  Panel,
  Select,
  SourceIcon,
  ThemeIcon,
  dateLabel,
  fmt,
  useApp,
} from './ui.jsx'
import { Chips, FilterButton } from './filters.jsx'
import './digest.css'

const period = (start, end) => dateLabel(start + 'T12:00:00') + ' – ' + dateLabel(end + 'T12:00:00', true)
const count = (n, label) => fmt(n) + ' ' + label + (n === 1 ? '' : 's')
const label = (end) => period(fromDate(end, -6), end)

function Evidence({ sample }) {
  const { openFeedback } = useApp()
  return (
    <button className="digest-evidence" onClick={() => openFeedback(sample.id)}>
      <span>
        <SourceIcon name={sample.source} size={15} />
        {sample.source} <ArrowUpRight size={14} />
      </span>
      <q>{sample.text}</q>
    </button>
  )
}

function Topic({ item, alert = false }) {
  const { openTheme, byId } = useApp()
  return (
    <article className="digest-topic">
      <button className="digest-name" onClick={() => openTheme(item.id)}>
        <ThemeIcon theme={byId[item.id]} size={28} />
        <span>{item.title}</span>
        <ArrowUpRight size={16} />
      </button>
      <p>
        <strong>
          {fmt(item.previous)} → {count(item.reports, alert ? 'problem report' : 'report')}
        </strong>
        {' · '}
        {count(item.people, 'identified customer')}
        {alert && ' · ' + count(item.sources, 'source')}
      </p>
      <Evidence sample={item.sample} />
    </article>
  )
}

function WeekTotals({ data }) {
  const { current, previous, series } = data
  const max = Math.max(...series.map(([, n]) => n), 1)
  return (
    <section className="digest-totals" aria-label="Weekly totals">
      <div>
        <h2>
          {count(current.reports, 'report')} from {count(current.people, 'identified customer')}
        </h2>
        <p>{data.takeaway}</p>
        <p>
          {fmt(current.companies) + (current.companies === 1 ? ' company' : ' companies')} across{' '}
          {count(current.sources, 'source')}.{' '}
          {current.open === 1 ? 'One follow-up is' : fmt(current.open) + ' follow-ups are'} still open.
        </p>
        <dl>
          {[
            ['Reports', 'reports'],
            ['Customers', 'people'],
            ['Negative', 'negative'],
            ['High or critical', 'urgent'],
          ].map(([title, key]) => (
            <div key={key}>
              <dt>{title}</dt>
              <dd>
                <b>{fmt(current[key])}</b> <span>vs {fmt(previous[key])}</span>
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <figure>
        <figcaption>Reports per day</figcaption>
        <ol>
          {series.map(([day, n]) => {
            const dow = new Date(day + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short' })
            return (
              <li key={day} title={dateLabel(day + 'T12:00:00') + ' · ' + count(n, 'report')}>
                <b>{fmt(n)}</b>
                <div aria-hidden="true" style={{ height: Math.max(n ? 3 : 0, (57 * n) / max) }} />
                <span>{dow}</span>
              </li>
            )
          })}
        </ol>
      </figure>
    </section>
  )
}

export function WeeklyDigest({ tabs }) {
  const { feedback, accounts, byId, user, filters, setFilters, go } = useApp()
  const [today, setToday] = useState(() => dayKey(new Date()))
  useEffect(() => {
    const update = () => setToday(dayKey(new Date()))
    const id = setInterval(update, 60000)
    window.addEventListener('focus', update)
    return () => {
      clearInterval(id)
      window.removeEventListener('focus', update)
    }
  }, [])
  const weeks = digestWeeks(today, filters.scope)
  const end = weeks.includes(filters.scope) ? filters.scope : weeks[0]
  const data = useMemo(
    () => weeklyDigest({ feedback, accounts, byId, user }, filters, end),
    [feedback, accounts, byId, user, filters, end],
  )
  const { scope, current, previous, start, prevStart, prevEnd, alerts, topics } = data
  const setScope = (next) => setFilters({ tab: 'digest', scope: filters.scope, ...digestFilters(next) })
  const drill = (from, to) => go('feedback', { ...scope, period: [from, to] })
  const quality = () => go('insights', { tab: 'quality', ...scope, period: [start, end] })
  const hasReports = current.reports > 0
  return (
    <>
      <Header title="Insights" sub="Weekly digest · Updates every Monday">
        <FilterButton filters={scope} set={setScope} />
        {hasReports && (
          <CopyButton value={digestText(data)} kind="primary">
            Copy weekly digest
          </CopyButton>
        )}
      </Header>
      {tabs}
      <div className="digest-tools">
        <div>
          <CalendarDays size={17} />
          <Select
            aria-label="Week ending"
            value={end}
            options={weeks.map((d, i) => ({ value: d, label: label(d) + (i === 0 ? ' · Latest' : '') }))}
            onChange={(e) =>
              setFilters({ ...filters, scope: e.target.value === weeks[0] ? undefined : e.target.value })
            }
          />
        </div>
        <p>
          Compared with {period(prevStart, prevEnd)} · {data.zone}
        </p>
      </div>
      <Chips filters={scope} set={setScope} />
      {scope.q && (
        <button className="chip" onClick={() => setScope({ ...scope, q: undefined })}>
          <span>Search · {scope.q} ×</span>
        </button>
      )}
      {!hasReports ? (
        <Empty
          icon={ChartNoAxesColumn}
          title="No reports for this week"
          action={
            Object.keys(scope).length ? (
              <Btn onClick={() => setScope({})}>Clear filters</Btn>
            ) : previous.reports > 0 ? (
              <Btn onClick={() => setFilters({ ...filters, scope: prevEnd })}>Show previous week</Btn>
            ) : null
          }
        >
          {previous.reports
            ? count(previous.reports, 'report') + ' in the preceding week.'
            : 'Try a different completed week.'}
        </Empty>
      ) : (
        <>
          <WeekTotals data={data} />
          <div className="digest-actions">
            <Btn kind="small" onClick={() => drill(start, end)}>
              View this week’s reports <ChevronRight />
            </Btn>
            {!!previous.reports && (
              <Btn kind="text" onClick={() => drill(prevStart, prevEnd)}>
                View previous {count(previous.reports, 'report')}
              </Btn>
            )}
          </div>
          <div className="digest-grid">
            <div className="digest-stack">
              <Panel title="Emerging issues" action={<Radar size={19} />}>
                {alerts.length ? (
                  alerts.map((t) => <Topic key={t.id} item={t} alert />)
                ) : (
                  <p className="digest-empty">
                    {previous.reports
                      ? 'No issues met the growth threshold in this view.'
                      : 'No comparison period with reports yet.'}
                  </p>
                )}
                <details className="digest-rules">
                  <summary>How Heard Often flags issues</summary>
                  <p>
                    A theme needs at least three additional problem reports and 40% growth if it already had
                    some. More identified customers must have reported the problem, with at least two this
                    week.
                  </p>
                  <p>
                    Problem reports are written bugs, usability or performance issues, negative or mixed
                    feedback, or high or critical reports. Praise is excluded. A change in source coverage can
                    also cause an increase.
                  </p>
                </details>
              </Panel>
              <Panel title="Reports by source">
                <div className="digest-source-row">
                  <span>Source</span>
                  <span>Previous</span>
                  <span>This week</span>
                </div>
                {data.mix.slice(0, 6).map(({ source, current, previous }) => (
                  <button
                    key={source}
                    className="digest-source-row"
                    onClick={() =>
                      go('feedback', {
                        ...scope,
                        period: current ? [start, end] : [prevStart, prevEnd],
                        source: [source],
                      })
                    }
                  >
                    <span>
                      <SourceIcon name={source} size={16} />
                      {source}
                    </span>
                    <span>{fmt(previous)}</span>
                    <b>{fmt(current)}</b>
                  </button>
                ))}
                {data.mix.length > 6 && (
                  <Btn kind="text" onClick={quality}>
                    See this week’s sources in Data quality
                  </Btn>
                )}
              </Panel>
            </div>
            <Panel title="Most reported themes">
              {topics.length ? (
                topics.map((t) => <Topic key={t.id} item={t} />)
              ) : (
                <>
                  <p className="digest-empty">No written reports linked to a theme in this view.</p>
                  {data.latest && <Evidence sample={data.latest} />}
                </>
              )}
            </Panel>
          </div>
          <section className="digest-notes">
            <h3>
              <Info size={16} />
              Reading this week’s numbers
            </h3>
            {data.notes.map((note) => (
              <p key={note}>{note}</p>
            ))}
            {!!data.newChannels.length && <p>Only this week · {data.newChannels.join(', ')}</p>}
            {!!data.silentChannels.length && <p>Only last week · {data.silentChannels.join(', ')}</p>}
            <p>
              Totals update as feedback arrives or changes. A report can support multiple themes. Quotes are
              examples, and the copied summary omits them.
            </p>
            <Btn kind="text" onClick={quality}>
              Check data quality <ArrowUpRight />
            </Btn>
          </section>
        </>
      )}
    </>
  )
}
