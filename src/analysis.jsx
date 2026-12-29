import { comparisonRange } from '../shared/windows.js'
import { useState } from 'react'
import {
  ArrowUpRight,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  ArrowDownUp,
  FileDown,
  ChartNoAxesColumn,
} from 'lucide-react'
import {
  useApp,
  Header,
  Btn,
  CopyButton,
  Change,
  Menu,
  Option,
  Select,
  Empty,
  SourceIcon,
  ThemeIcon,
  fmt,
  group,
  dateLabel,
} from './ui.jsx'
import { Chips, DateButton, FilterButton } from './filters.jsx'
import { filterItems, totalPeople, fields, owners, sentiments } from '../shared/model.js'
import { Briefs } from './briefs.jsx'
import { Outcomes } from './outcomes.jsx'
import { Comparison } from './compare.jsx'
import { Quality } from './quality.jsx'
import { WeeklyDigest } from './digest.jsx'
import { emergingIssues } from '../shared/digest.js'
import { accountIndex, accountImpact, accountKey } from '../shared/accounts.js'
import { exportFeedback } from './feedback.jsx'

const keys = ['area', 'themeId', 'category', 'segment', 'source', 'company', 'tag', 'ownerId', 'urgency']
const empty = {
  themeId: 'No theme',
  company: 'Unknown company',
  ownerId: 'Unassigned',
  segment: 'No segment',
}
function breakdown(rows, key, byId, index) {
  const buckets = new Map()
  for (const f of rows) {
    const values =
      key === 'tag'
        ? f.tags
        : key === 'themeId'
          ? [f.themeId || 'none', ...(f.otherThemes || [])]
          : key === 'company'
            ? [index.get(accountKey(f.company))?.name || f.company || 'none']
            : [key === 'ownerId' ? owners(f, byId) || 'none' : f[key] || 'none']
    for (const v of new Set(values)) {
      if (!buckets.has(v)) buckets.set(v, [])
      buckets.get(v).push(f)
    }
  }
  return buckets
}
function rate(v, n) {
  return n ? Math.round((100 * v) / n) + '%' : '—'
}
export function Analysis() {
  const { filters, setFilters } = useApp()
  const tabs = (
    <div className="tabs insight-tabs">
      {[
        [undefined, 'Breakdown'],
        ['digest', 'Weekly digest'],
        ['compare', 'Compare groups'],
        ['outcomes', 'Release outcomes'],
        ['quality', 'Data quality'],
        ['briefs', 'Briefs'],
      ].map(([value, label]) => (
        <button
          key={label}
          className={filters.tab === value ? 'active' : ''}
          aria-pressed={filters.tab === value}
          onClick={() =>
            setFilters({ ...filters, tab: value, scope: value === filters.tab ? filters.scope : undefined })
          }
        >
          {label}
        </button>
      ))}
    </div>
  )
  return filters.tab === 'digest' ? <WeeklyDigest tabs={tabs} /> : <Insights tabs={tabs} />
}
function Insights({ tabs }) {
  const { user, go, filters, setFilters, feedback, byId, members, openTheme } = useApp()
  const { accounts, show } = useApp()
  const index = accountIndex(accounts)
  const companies = (rows) => accountImpact(rows, index).companies
  const { tab, across, metric, ...params } = filters
  const [limit, more] = useState(25)
  const key = keys.includes(filters.breakdown) ? filters.breakdown : 'area'
  const sorts = ['Reports', 'Growth', 'Customers', 'Companies', 'Negative reports', 'High urgency']
  const sort = sorts.includes(filters.sort) ? filters.sort : 'Reports'
  const { days, range: current, lastRange: previous, partial, custom } = comparisonRange(filters)
  const selected = { ...params, days: custom ? undefined : days }
  const rows = filterItems(feedback, selected, byId, user.id, current)
  const prev = filterItems(feedback, { ...selected, period: undefined }, byId, user.id, previous)
  const buckets = breakdown(rows, key, byId, index),
    last = breakdown(prev, key, byId, index)
  const stats = [...buckets].map(([v, items]) => {
    const was = last.get(v)?.length || 0
    const title =
      v === 'none'
        ? empty[key] || 'Unspecified'
        : key === 'themeId'
          ? byId[v]?.title
          : key === 'ownerId'
            ? members.find((m) => m.id === v)?.name
            : v
    const urgent = items.filter((f) => ['High', 'Critical'].includes(f.urgency)).length
    const counts = Object.fromEntries(
      sentiments.map((s) => [s, items.filter((f) => f.sentiment === s).length]),
    )
    return {
      v,
      title,
      items,
      was,
      counts,
      urgent,
      people: totalPeople(items),
      companies: companies(items),
      delta: items.length - was,
    }
  })
  const weight = (s) =>
    ({
      Reports: s.items.length,
      Customers: s.people,
      Companies: s.companies,
      Growth: s.delta,
      'Negative reports': s.counts.Negative,
      'High urgency': s.urgent,
    })[sort]
  stats.sort((a, b) => weight(b) - weight(a) || b.items.length - a.items.length)
  function drill(s, patch = {}) {
    const { breakdown, sort, ...target } = { ...selected, ...(s ? { [key]: [s.v] } : {}) }
    for (const [field, values] of Object.entries(patch)) {
      target[field] = target[field]?.length ? values.filter((v) => target[field].includes(v)) : values
    }
    if (key === 'company' && s) target.company = [...new Set(s.items.map((f) => f.company || 'none'))]
    go('feedback', target)
  }
  const high = rows.filter((f) => ['High', 'Critical'].includes(f.urgency))
  const issues = rows.filter((f) => f.sentiment === 'Negative')
  const hot = [...stats].filter((s) => s.delta > 0 && s.people >= 2).sort((a, b) => b.delta - a.delta)[0]
  const issue = !tab && emergingIssues(rows, prev, byId, filters.themeId)[0]
  const period = dateLabel(current[0]) + ' – ' + dateLabel(current[1] - 1, true)
  const parts = Object.entries(filters)
    .filter(([k, v]) => k !== 'days' && Array.isArray(v) && v.length)
    .map(
      ([key, values]) =>
        fields[key] +
        ' · ' +
        values
          .map((v) =>
            key === 'themeId'
              ? byId[v]?.title || 'No theme'
              : key === 'ownerId'
                ? members.find((m) => m.id === v)?.name || v
                : v,
          )
          .join(', '),
    )
  const digest = [
    'Customer feedback · ' + period,
    ...parts,
    rows.length +
      ' reports from ' +
      totalPeople(rows) +
      ' identified customers across ' +
      companies(rows) +
      ' companies and ' +
      group(rows, 'source').length +
      ' sources.',
    prev.length +
      ' reports in the preceding ' +
      days +
      (days === 1 ? ' day.' : ' days.') +
      (partial ? ' The current day is incomplete.' : ''),
    issues.length + ' negative reports. ' + high.length + ' high or critical reports.',
    hot ? hot.title + ' rose from ' + hot.was + ' to ' + hot.items.length + ' reports.' : '',
    'Top ' + Math.min(5, stats.length) + ' by ' + sort.toLowerCase() + ' (' + fields[key].toLowerCase() + ')',
    ...stats
      .slice(0, 5)
      .map(
        (s) =>
          '• ' +
          s.title +
          ' — ' +
          s.items.length +
          ' reports, ' +
          s.people +
          ' customers, ' +
          s.counts.Negative +
          ' negative, ' +
          s.urgent +
          ' high or critical.',
      ),
    'View evidence ' + location.href,
  ]
    .filter(Boolean)
    .join('\n')
  return (
    <>
      <Header
        title="Insights"
        sub={
          tab === 'briefs'
            ? 'Decision briefs for your team'
            : tab === 'outcomes'
              ? 'What changed after each release'
              : tab
                ? period
                : 'Compared with ' + dateLabel(previous[0]) + ' – ' + dateLabel(previous[1] - 1, true)
        }
      >
        {!['outcomes', 'briefs'].includes(tab) && (
          <>
            <DateButton
              days={days}
              custom={custom}
              openCustom={() => show('calendar')}
              allTime={false}
              set={(days) => setFilters({ ...filters, days, period: undefined, date: undefined })}
            />
            <FilterButton filters={filters} set={setFilters} />
          </>
        )}
        {!!rows.length && !tab && (
          <CopyButton kind="primary" value={digest}>
            Copy digest
          </CopyButton>
        )}
      </Header>
      {tabs}
      {!['outcomes', 'briefs'].includes(tab) && <Chips filters={filters} set={setFilters} />}
      {tab === 'briefs' ? (
        <Briefs key={filters.brief || 'new'} />
      ) : tab === 'outcomes' ? (
        <Outcomes />
      ) : tab === 'compare' ? (
        <Comparison items={rows} />
      ) : tab === 'quality' ? (
        <Quality rows={rows} settings={selected} />
      ) : !rows.length ? (
        <Empty
          title="No feedback in this range"
          icon={ChartNoAxesColumn}
          action={<Btn onClick={() => setFilters({ days: 365 })}>Show the last year</Btn>}
        />
      ) : (
        <>
          <div className="insightlead">
            <div>
              <span>{period}</span>
              <h2>
                {fmt(rows.length)} reports from {fmt(totalPeople(rows))} identified customers
              </h2>
              <p>
                {companies(rows)} companies across {group(rows, 'source').length} sources.
                {partial ? ' The current day is incomplete.' : ''}
              </p>
            </div>
            <button disabled={!issues.length} onClick={() => drill(null, { sentiment: ['Negative'] })}>
              <b>{fmt(issues.length)}</b> Negative <ChevronRight />
            </button>
            <button disabled={!high.length} onClick={() => drill(null, { urgency: ['High', 'Critical'] })}>
              <b>{fmt(high.length)}</b> High or critical <ChevronRight />
            </button>
          </div>
          {issue && (
            <button className="issue-alert" onClick={() => openTheme(issue.id)}>
              <ArrowUpRight />
              <span>
                <b>Emerging issue · {issue.title}</b> grew from {fmt(issue.previous)} to {fmt(issue.reports)}{' '}
                problem reports across {fmt(issue.people)} identified customers. Check the evidence.
              </span>
              <ChevronRight />
            </button>
          )}
          <div className="toolbar insightbar">
            <span>Group by</span>
            <Select
              aria-label="Group by"
              value={key}
              options={keys.map((v) => ({ value: v, label: fields[v] }))}
              onChange={(e) => {
                setFilters({ ...filters, breakdown: e.target.value })
                more(25)
              }}
            />
            <Menu
              trigger={(p) => (
                <Btn icon={ArrowDownUp} {...p}>
                  {sort}
                  <ChevronDown />
                </Btn>
              )}
            >
              {sorts.map((v) => (
                <Option key={v} active={sort === v} onClick={() => setFilters({ ...filters, sort: v })}>
                  {v}
                </Option>
              ))}
            </Menu>
            <div className="grow" />
            <Btn icon={FileDown} onClick={() => exportFeedback(rows, byId, members)}>
              Export feedback
            </Btn>
          </div>
          {hot && (
            <button className="risen" onClick={() => drill(hot)}>
              <ArrowUpRight />
              <span>
                <b>{hot.title}</b> had the largest increase, from {hot.was} to {hot.items.length} reports
                across {hot.people} customers.
              </span>
              <ArrowRight />
            </button>
          )}
          <div className="panel pivot">
            <div className="pivotrow heading">
              <span>{fields[key]}</span>
              <span>Reports</span>
              <span>Change</span>
              <span>Customers</span>
              <span>Companies</span>
              <span>Negative</span>
              <span>High / critical</span>
            </div>
            {stats.slice(0, limit).map((s) => (
              <div key={s.v} className="pivotrow">
                <button className="pivotname" onClick={() => drill(s)}>
                  {key === 'source' && <SourceIcon name={s.title} size={19} />}
                  {key === 'themeId' && s.v !== 'none' && <ThemeIcon theme={byId[s.v]} size={27} />}
                  <b>{s.title}</b>
                </button>
                <button className="freq" onClick={() => drill(s)}>
                  <span
                    style={{
                      width:
                        Math.max(
                          1,
                          (100 * s.items.length) /
                            Math.max(1, ...stats.slice(0, limit).map((x) => x.items.length)),
                        ) + '%',
                    }}
                  />
                  <b>{s.items.length}</b>
                </button>
                <div title={s.was + ' in the previous period'}>
                  <Change plain current={s.items.length} prev={s.was} />
                </div>
                <span>{s.people}</span>
                <span>{s.companies}</span>
                <button
                  className="negativepct"
                  disabled={!s.counts.Negative}
                  title={s.counts.Negative + ' negative reports'}
                  onClick={() => drill(s, { sentiment: ['Negative'] })}
                >
                  {rate(s.counts.Negative, s.items.length)}
                </button>
                <button
                  className="highcount"
                  disabled={!s.urgent}
                  onClick={() => drill(s, { urgency: ['High', 'Critical'] })}
                >
                  {s.urgent}
                </button>
              </div>
            ))}
            {!stats.length && <Empty title="No matching groups" />}
          </div>
          {stats.length > limit && (
            <div className="pagination">
              <Btn onClick={() => more(limit + 25)}>Show more groups</Btn>
            </div>
          )}
          <p className="note">
            Change compares report counts with the preceding {days} {days === 1 ? 'day' : 'days'}. Customers
            with several reports count once within a group. Anonymous reports count toward volume only.{' '}
            {key === 'themeId' || key === 'tag' ? 'A report can appear in multiple groups.' : ''}
          </p>
        </>
      )}
    </>
  )
}
