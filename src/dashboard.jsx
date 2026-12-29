import { comparisonRange } from '../shared/windows.js'
import { useId, useState } from 'react'
import { webDemo } from './web-demo.js'
import {
  ChevronDown,
  ArrowUpRight,
  ChartSpline,
  Plug,
  Upload,
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  TrendingUp,
  AudioLines,
  MessagesSquare,
  ListChecks,
  MessageCircleQuestion,
  Activity,
} from 'lucide-react'
import {
  Header,
  logoPath,
  IconBtn,
  Panel,
  MoreLink,
  Empty,
  ThemeIcon,
  Change,
  Sentiment,
  Btn,
  Menu,
  Option,
  SourceIcon,
  fmt,
  dateLabel,
  ago,
  group,
  useApp,
  sentimentColors,
} from './ui.jsx'
import { AddButton, FilterButton, DateButton, Chips } from './filters.jsx'
import { indexThemes } from '../shared/outcomes.js'
import { accountIndex, accountKey } from '../shared/accounts.js'
import { summarizeRatings } from '../shared/ratings.js'
import { filterItems, linked, dayKey, sentiments, totalPeople, personKey } from '../shared/model.js'

function series(list, range, step = 1, unique = null) {
  const days = []
  const index = {}
  let count = 0
  for (let d = new Date(range[0]); +d < range[1]; d.setDate(d.getDate() + 1)) {
    if (count++ % step === 0) days.push({ t: +d, n: 0 })
    index[dayKey(d)] = days.length - 1
  }
  const sets = unique ? days.map(() => new Set()) : null
  for (const f of list) {
    const i = index[dayKey(f.createdAt)]
    if (!days[i]) continue
    const key = unique?.(f)
    if (unique && (!key || sets[i].has(key))) continue
    if (unique) sets[i].add(key)
    days[i].n++
  }
  return days
}
function curve(points) {
  if (!points.length) return ''
  let path = 'M' + points[0].join(' ')
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i - 1],
      [x2, y2] = points[i]
    const dx = (x2 - x) * 0.38
    path += ' C' + (x + dx) + ' ' + y + ' ' + (x2 - dx) + ' ' + y2 + ' ' + x2 + ' ' + y2
  }
  return path
}
export function Spark({ data, color = '#8667eb', width = 82, height = 29 }) {
  const id = useId()
  const max = Math.max(1, ...data)
  const pts = data.map((v, i) => [
    (i * width) / Math.max(1, data.length - 1),
    height - 3 - (v * (height - 6)) / max,
  ])
  const d = curve(pts)
  return (
    <svg
      className="spark"
      width={width}
      height={height}
      viewBox={'0 0 ' + width + ' ' + height}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity=".17" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {pts.length > 0 && (
        <>
          <path d={d + ' L' + width + ' ' + height + ' L0 ' + height + ' Z'} fill={'url(#' + id + ')'} />
          <path
            d={d}
            stroke={color}
            fill="none"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}
    </svg>
  )
}
function Graph({ data, before, step, onDay, metric, partial, today }) {
  const [hover, set] = useState(null)
  const id = useId()
  if (data.length === 1)
    return (
      <button className="single-day-chart" onClick={() => onDay(data[0].t, 1)}>
        {[data[0], before[0]].map((r, i) => (
          <div key={i}>
            <span>{dateLabel(r.t, true)}</span>
            <i style={{ width: Math.max(1, (100 * r.n) / Math.max(1, data[0].n, before[0].n)) + '%' }} />
            <b>
              {fmt(r.n)} {metric.toLowerCase()}
            </b>
          </div>
        ))}
      </button>
    )
  const peak = Math.max(...data.map((v) => v.n), ...before.map((v) => v.n), 1)
  const scale = Math.pow(10, Math.floor(Math.log10(peak / 4)))
  const unit = Math.max(1, Math.ceil(peak / (4 * scale)) * scale)
  const max = unit * 4,
    W = 660,
    H = 166
  const points = (rows) => rows.map(({ n }, i) => [(W * i) / Math.max(rows.length - 1, 1), H * (1 - n / max)])
  const current = points(data)
  const path = curve(current)
  const [cx, cy] = current.at(-1)
  const hit = hover != null && data[hover] ? hover : null
  const ticks = Array.from(
    new Set(
      Array.from({ length: Math.min(7, data.length) }, (_, i) =>
        Math.round(((data.length - 1) * i) / Math.min(6, data.length - 1)),
      ),
    ),
  )
  return (
    <div className="chart" onMouseLeave={() => set(null)}>
      <div className="yaxis">
        {[4, 3, 2, 1, 0].map((n) => (
          <span key={n}>{n * unit}</span>
        ))}
      </div>
      <div className="plot">
        <svg
          viewBox={'0 0 ' + W + ' ' + H}
          preserveAspectRatio="none"
          role="img"
          aria-label={
            metric +
            ' from ' +
            dateLabel(data[0]?.t) +
            ' to ' +
            dateLabel(data.at(-1)?.t) +
            ', peak ' +
            Math.max(...data.map((v) => v.n))
          }
        >
          <defs>
            <linearGradient x1="0" x2="0" y1="0" y2="1" id={id}>
              <stop stopColor="#7653f4" stopOpacity=".25" />
              <stop offset="1" stopColor="#7754f4" stopOpacity=".015" />
            </linearGradient>
          </defs>
          {[0, 1, 2, 3, 4].map((i) => (
            <line
              key={i}
              x1="0"
              y1={(H * i) / 4}
              x2={W}
              y2={(H * i) / 4}
              stroke="#e8e8ef"
              vectorEffect="non-scaling-stroke"
              strokeDasharray={i === 4 ? null : '3 4'}
            />
          ))}
          <path d={path + ' L' + W + ' ' + H + ' L0 ' + H + ' Z'} fill={'url(#' + id + ')'} />
          <path
            d={curve(points(before))}
            stroke="#bec2d3"
            fill="none"
            strokeWidth="1.7"
            strokeDasharray="5 5"
            vectorEffect="non-scaling-stroke"
            strokeLinecap="round"
          />
          <path
            d={partial ? curve(current.slice(-2)) : ''}
            fill="none"
            stroke="#9178e8"
            strokeWidth="2"
            strokeDasharray="3 5"
            vectorEffect="non-scaling-stroke"
          />
          <path
            d={partial ? curve(current.slice(0, -1)) : curve(current)}
            fill="none"
            stroke="#7652ee"
            strokeWidth="2.6"
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {partial && <i className="partialdot" style={{ top: (cy / H) * 100 + '%' }} />}
        <div className="targets">
          {data.map(({ t, n }, i) => (
            <button
              key={t}
              style={{ left: (100 * i) / (data.length - 1) + '%', width: 100 / (data.length - 1) + '%' }}
              onMouseEnter={() => set(i)}
              onFocus={() => set(i)}
              onBlur={() => set(null)}
              onClick={() => onDay(t, step)}
              aria-label={
                dateLabel(t) + ', ' + n + ' ' + metric.toLowerCase() + (step > 1 ? ' in this period' : '')
              }
            />
          ))}
        </div>
        {hit !== null && (
          <div
            className={'hoverline' + (hit > data.length * 0.58 ? ' left' : '')}
            style={{ left: (hit * 100) / (data.length - 1) + '%' }}
          >
            <div className="chartdot" style={{ top: (1 - data[hit].n / max) * 100 + '%' }} />
            <div className="charttip">
              <b>
                {step > 1 ? 'From ' : ''}
                {dateLabel(data[hit].t)}
                {partial && hit === data.length - 1 ? ' · Partial' : ''}
              </b>
              <div>
                {metric} <strong>{data[hit].n}</strong>
              </div>
              <div>
                Previous <strong>{before[hit]?.n || 0}</strong>
              </div>
            </div>
          </div>
        )}
        <div className="xaxis">
          {ticks.map((k, i) => (
            <span
              key={k}
              style={{ left: (k * 100) / (data.length - 1) + '%' }}
              className={i % 2 ? 'minor' : ''}
            >
              {today && k === data.length - 1 && step === 1 ? 'Today*' : dateLabel(data[k]?.t)}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}
function Volume({ rows, prev, range, lastRange, days, drill, partial: today }) {
  const [granularity, set] = useState(webDemo ? 'Weekly' : 'Daily')
  const weekly = days > 7 && (granularity === 'Weekly' || days > 90)
  const step = weekly ? 7 : 1
  const partial = today || (weekly && days % 7 !== 0)
  const [metric, choose] = useState('Reports')
  const { accounts } = useApp()
  const index = accountIndex(accounts)
  const unique =
    metric === 'Reports'
      ? null
      : metric === 'Customers'
        ? personKey
        : (f) => index.get(accountKey(f.company))?.id || accountKey(f.company)
  const count = (list) => (unique ? new Set(list.map(unique).filter(Boolean)).size : list.length)
  const data = series(rows, range, step, unique),
    before = series(prev, lastRange, step, unique)
  const scope = metric === 'Reports' ? {} : { identity: [metric] }
  return (
    <Panel
      className="volume"
      title="Feedback volume"
      action={
        <div className="metric-tabs">
          <Menu
            trigger={(p) => (
              <Btn kind="small ghost" {...p}>
                {metric}
                <ChevronDown />
              </Btn>
            )}
          >
            {['Reports', 'Customers', 'Companies'].map((v) => (
              <Option key={v} active={v === metric} onClick={() => choose(v)}>
                {v}
              </Option>
            ))}
          </Menu>
          {days > 7 && days <= 90 ? (
            <Menu
              trigger={(p) => (
                <Btn kind="small" {...p}>
                  {granularity}
                  <ChevronDown />
                </Btn>
              )}
            >
              {['Daily', 'Weekly'].map((v) => (
                <Option active={granularity === v} key={v} onClick={() => set(v)}>
                  {v}
                </Option>
              ))}
            </Menu>
          ) : (
            <span className="muted">{weekly ? 'Weekly' : 'Daily'}</span>
          )}
        </div>
      }
    >
      <div className="volumevalue">
        <button
          onClick={() => drill(scope)}
          title={unique ? 'View reports from distinct ' + metric.toLowerCase() : 'View feedback'}
        >
          {fmt(count(rows))}
        </button>
        <Change current={count(rows)} prev={count(prev)} />
        <span>
          vs previous {days} {days === 1 ? 'day' : 'days'}
        </span>
      </div>
      <Graph
        data={data}
        partial={partial}
        today={today}
        before={before}
        metric={metric}
        step={step}
        onDay={(t, n) => {
          const date = []
          const d = new Date(t)
          for (let i = 0; i < n && +d < range[1]; i++) {
            date.push(dayKey(d))
            d.setDate(d.getDate() + 1)
          }
          drill({ date, ...scope })
        }}
      />
      <div className="legend">
        <span>
          <i />
          Current period
        </span>
        <span>
          <i />
          Previous period
        </span>
        {partial && <small>*Partial {weekly ? 'week' : 'day'}</small>}
      </div>
    </Panel>
  )
}
export function Ring({ rows, drill }) {
  const [active, set] = useState(null)
  let offset = 0
  const slices = sentiments.map((label) => {
    const count = rows.filter((f) => f.sentiment === label).length
    const percent = (count / (rows.length || 1)) * 100
    const item = { label, count, percent, offset, color: sentimentColors[label] }
    offset += percent
    return item
  })
  const focus = active && slices.find((s) => s.label === active)
  const center = focus || slices[0]
  return (
    <div className="sentimentcontent">
      <div className="ring">
        <svg viewBox="0 0 164 164" aria-hidden="true">
          {!rows.length && <circle cx="82" cy="82" r="68" fill="none" stroke="#ebebf2" strokeWidth="19" />}
          {slices.map(
            ({ label, percent, color, offset }) =>
              percent > 0 && (
                <circle
                  key={label}
                  cx="82"
                  cy="82"
                  r="68"
                  fill="none"
                  stroke={color}
                  strokeWidth={focus?.label === label ? 23 : 19}
                  pathLength="100"
                  strokeDasharray={
                    Math.max(0.03, percent - (percent === 100 ? 0 : Math.min(0.82, percent * 0.2))) + ' 100'
                  }
                  strokeDashoffset={-offset}
                  transform="rotate(-90 82 82)"
                  onMouseEnter={() => set(label)}
                  onMouseLeave={() => set(null)}
                  onClick={() => drill({ sentiment: [label] })}
                />
              ),
          )}
        </svg>
        <div>
          <strong>{Math.round(center.percent)}%</strong>
          <span>{center.label}</span>
        </div>
      </div>
      <div className="ringlegend">
        {slices.map(({ label, color, count, percent }) => (
          <button
            key={label}
            onClick={() => drill({ sentiment: [label] })}
            onMouseEnter={() => set(label)}
            onMouseLeave={() => set(null)}
          >
            <i style={{ background: color }} />
            {label}
            <b>{Math.round(percent)}%</b>
            <span>{fmt(count)}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
function Experience({ rows, prev, drill }) {
  const [selected, set] = useState('Sentiment')
  const ratings = rows.map((f) => f.rating).filter(Boolean)
  const scales = group(ratings, (r) => r.kind + ' / ' + r.max)
  const choice = scales.find(([v]) => v === selected)
  const [scale, ratingList] = choice || []
  const { kind, max } = ratingList?.[0] || {}
  const summary = choice ? summarizeRatings(ratingList, kind, max) : null
  const past = choice
    ? summarizeRatings(
        prev.map((f) => f.rating),
        kind,
        max,
      )
    : null
  const labels =
    kind === 'NPS' ? ['Promoter', 'Passive', 'Detractor'] : ['Favorable', 'Middle', 'Unfavorable']
  const suffix = kind === 'NPS' ? '' : kind === 'CSAT' ? '%' : ' / ' + max
  const scoreMode = kind === 'Score'
  return (
    <Panel
      className="sentimentpanel"
      title={choice ? (kind === 'Stars' ? 'Star rating' : kind) : 'Sentiment'}
      action={
        scales.length ? (
          <Menu
            trigger={(p) => (
              <Btn kind="small" {...p}>
                {choice ? 'Ratings' : 'Metrics'}
                <ChevronDown />
              </Btn>
            )}
          >
            {['Sentiment', ...scales.map(([key]) => key)].map((v) => (
              <Option active={v === (choice ? scale : 'Sentiment')} key={v} onClick={() => set(v)}>
                {v}
              </Option>
            ))}
          </Menu>
        ) : null
      }
    >
      {choice ? (
        <div className="pulse-rating">
          <button
            onClick={() => drill({ ratingScale: [scale] })}
            title="View all matching ratings"
            className="pulse-core"
          >
            <b>
              {kind === 'NPS' && summary.score > 0 ? '+' : ''}
              {summary.score}
              {suffix}
            </b>
            <span>
              {fmt(summary.count)} ratings{past.count ? ' · Previous ' + past.score + suffix : ''}
            </span>
          </button>
          {scoreMode ? (
            <span className="muted">Average of scores out of {max}.</span>
          ) : (
            <>
              <div className="score-stack" aria-hidden="true">
                {['positive', 'neutral', 'negative'].map((v) => (
                  <i key={v} style={{ flex: summary[v] }} />
                ))}
              </div>
              <div className="pulse-keys">
                {['positive', 'neutral', 'negative'].map((v, i) => (
                  <button key={v} onClick={() => drill({ ratingScale: [scale], ratingBand: [labels[i]] })}>
                    <i />
                    <span>
                      {labels[i]}
                      {kind === 'NPS' ? 's' : ''}
                    </span>
                    <b>{summary[v]}</b>
                    <span>{Math.round((summary[v] * 100) / summary.count)}%</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      ) : (
        <Ring rows={rows} drill={drill} />
      )}
    </Panel>
  )
}

export function SignalArt() {
  const id = useId()
  return (
    <svg className="signal-art" aria-hidden="true" viewBox="0 0 550 130" preserveAspectRatio="none">
      <defs>
        <linearGradient id={id}>
          <stop stopColor="#9377ff" stopOpacity="0" />
          <stop offset=".35" stopColor="#a084ff" />
          <stop offset=".62" stopColor="#ac7beb" />
          <stop offset=".77" stopColor="#8a9bff" />
          <stop offset="1" stopColor="#5fc7e7" />
        </linearGradient>
      </defs>
      {Array.from({ length: 32 }, (_, i) => {
        const p = i / 31
        return (
          <path
            key={i}
            d={
              'M 0 ' +
              (91 + p * 29) +
              ' C 130 ' +
              (122 - p * 72) +
              ' 156 ' +
              (9 + 126 * p) +
              ' 234 ' +
              (71 + 30 * p) +
              ' S 359 ' +
              (151 - p * 162) +
              ' 440 ' +
              (51 + p * 17) +
              ' S 504 ' +
              (17 + p * 94) +
              ' 576 ' +
              (92 - p * 97)
            }
            fill="none"
            stroke={'url(#' + id + ')'}
            strokeOpacity={0.49 - p * 0.19}
            strokeWidth=".95"
          />
        )
      })}
    </svg>
  )
}
function Spotlight({ rows, prev, days, settings }) {
  const { themes, openTheme, go } = useApp()
  const [index, choose] = useState(0)
  const now = indexThemes(rows.filter((f) => !f.scoreOnly)),
    prior = indexThemes(prev.filter((f) => !f.scoreOnly))
  const rank = themes
    .map((t) => {
      const items = now.get(t.id) || []
      const last = prior.get(t.id) || []
      const people = totalPeople(items)
      return { t, items, people, last, growth: items.length - last.length }
    })
    .filter((s) => s.items.length >= 2 && s.people >= 2)
    .sort((a, b) => b.growth - a.growth || b.people - a.people)
    .slice(0, 4)
  const pick = rank[index % rank.length]
  if (!pick) return null
  const { t, items, people, last, growth } = pick
  const sources = group(items, 'source').length
  const lead = growth > 0 && last.length ? 'Rising theme' : growth > 0 ? 'New this period' : 'Theme spotlight'
  const previous = last.length ? fmt(last.length) + ' → ' + fmt(items.length) : fmt(items.length)
  return (
    <section className="signal" aria-label="Theme spotlight">
      <SignalArt />
      <div className="signal-main">
        <div className="signal-eyebrow">
          <Activity size={15} /> {lead} <span />{' '}
          {settings.period ? 'Selected dates' : 'Last ' + days + ' days'}
        </div>
        <button className="signal-title" onClick={() => openTheme(t.id)}>
          <span>{t.title}</span>
          <ArrowUpRight size={20} />
        </button>
        <div className="signal-summary">
          <button title="See reports" onClick={() => go('feedback', { ...settings, themeId: [t.id] })}>
            <b>{previous}</b> reports
          </button>
          <span>{fmt(people)} customers</span>
          <span>
            {sources} {sources === 1 ? 'source' : 'sources'}
          </span>
        </div>
      </div>
      <div className="signal-side">
        <Btn
          icon={MessageCircleQuestion}
          kind="small"
          onClick={() => go('ask', { ...settings, themeId: [t.id] })}
        >
          Ask about this
        </Btn>
        {rank.length > 1 && (
          <div className="signal-pager">
            <IconBtn
              label="Previous spotlight"
              icon={ChevronLeft}
              onClick={() => choose((index + rank.length - 1) % rank.length)}
            />
            <span>
              {(index % rank.length) + 1} / {rank.length}
            </span>
            <IconBtn
              label="Next spotlight"
              icon={ChevronRight}
              onClick={() => choose((index + 1) % rank.length)}
            />
          </div>
        )}
      </div>
    </section>
  )
}
function TopThemes({ rows, prev, range, days, filters }) {
  const { themes, openTheme, go } = useApp()
  const index = indexThemes(rows)
  const chart = themes
    .map((t) => ({ t, items: index.get(t.id) || [] }))
    .filter((x) => x.items.length)
    .sort((a, b) => b.items.length - a.items.length)
    .slice(0, 5)
  return (
    <Panel
      title="Top themes"
      className="topthemes"
      action={<MoreLink onClick={() => go('themes', filters)} />}
    >
      {chart.length ? (
        <div className="toplist">
          <div className="toprow tophead">
            <span>Theme</span>
            <span>Feedback</span>
            <span>Trend</span>
            <span>Change</span>
          </div>
          {chart.map(({ t, items }) => {
            const prior = prev.filter((f) => linked(f, t.id))
            const data = series(items, range, Math.ceil(days / 14))
            const up = items.length >= prior.length
            return (
              <button key={t.id} className="toprow" onClick={() => openTheme(t.id)}>
                <span className="themename">
                  <ThemeIcon theme={t} />
                  <span>{t.title}</span>
                </span>
                <b>{fmt(items.length)}</b>
                <Spark data={data.map((v) => v.n)} color={up ? '#28ae8a' : '#ef7774'} />
                <Change current={items.length} prev={prior.length} plain />
              </button>
            )
          })}
        </div>
      ) : (
        <Empty title="No linked themes">Group related feedback to track demand here.</Empty>
      )}
    </Panel>
  )
}
function Sources({ rows, drill }) {
  const sources = group(rows, 'source'),
    max = sources[0]?.[1].length || 1
  const { go } = useApp()
  return (
    <Panel
      className="sourcepanel"
      title="Feedback by source"
      action={
        <button className="arrowlink" aria-label="Manage sources" onClick={() => go('integrations')}>
          <ArrowUpRight />
        </button>
      }
    >
      <div className="barlist">
        {sources.slice(0, 6).map(([name, items]) => (
          <button
            key={name}
            title={name + ' · ' + Math.round((items.length * 100) / rows.length) + '%'}
            onClick={() => drill({ source: [name] })}
          >
            <SourceIcon name={name} />
            <span>{name}</span>
            <div className="bar">
              <i style={{ width: (items.length * 100) / max + '%' }} />
            </div>
            <b>{fmt(items.length)}</b>
          </button>
        ))}
      </div>
      {!sources.length && <Empty title="No sources in this range" />}
    </Panel>
  )
}
export function Recent({ items, title = 'Recent feedback', more }) {
  const { openFeedback } = useApp()
  return (
    <Panel className="recent" title={title} action={more && <MoreLink onClick={more} />}>
      {items.map((f) => (
        <button key={f.id} className="recentrow" onClick={() => openFeedback(f.id)}>
          <SourceIcon name={f.source} />
          <span className="quote">{f.text}</span>
          <span className="person">{f.person || f.company || 'Anonymous'}</span>
          <Sentiment value={f.sentiment} />
          <time>{ago(f.createdAt)}</time>
        </button>
      ))}
      {!items.length && <Empty title="No feedback here" />}
    </Panel>
  )
}
export function Overview() {
  const { feedback, filters, setFilters, byId, user, go, show, edit } = useApp()
  const { days, range, lastRange, partial, custom } = comparisonRange(filters, new Date(), 366)
  const settings = { ...filters, days: custom ? undefined : days }
  const rows = filterItems(feedback, settings, byId, user.id, range)
  const prev = filterItems(feedback, { ...settings, period: undefined }, byId, user.id, lastRange)
  const drill = (patch) => go('feedback', { ...settings, ...patch })
  return (
    <>
      <Header title="Overview">
        <DateButton
          days={days}
          custom={custom}
          openCustom={() => show('calendar')}
          set={(days) => setFilters({ ...filters, days, period: undefined, date: undefined })}
          allTime={false}
        />
        <FilterButton filters={settings} set={setFilters} />
        <AddButton />
      </Header>
      <Chips filters={settings} set={setFilters} />
      {!feedback.length ? (
        <>
          <section className="start welcome-start">
            <SignalArt />
            <img src={logoPath()} alt="" />
            <h2>Bring your first customer voices into Heard Often</h2>
            <p>Capture a conversation or connect a source. Related reports will appear together in Themes.</p>
            <div className="actions">
              <Btn icon={Plug} onClick={() => go('integrations')}>
                View integrations
              </Btn>
              {edit && (
                <Btn kind="primary" icon={Upload} onClick={() => show('import')}>
                  Import CSV
                </Btn>
              )}
            </div>
          </section>
          {edit && (
            <div className="welcome-actions">
              {[
                [
                  MessagesSquare,
                  'Customer portal',
                  'Collect ideas, votes and private requests.',
                  () => go('collect'),
                ],
                [
                  ListChecks,
                  'Share a survey',
                  'Measure satisfaction or customer effort.',
                  () => go('surveys'),
                ],
                [
                  AudioLines,
                  'Interview quotes',
                  'Select customer statements from a call.',
                  () => show('transcript'),
                ],
              ].map(([Icon, title, description, action]) => (
                <button key={title} onClick={action} className="panel">
                  <Icon />
                  <h3>
                    {title}
                    <ArrowUpRight size={16} />
                  </h3>
                  <p>{description}</p>
                </button>
              ))}
            </div>
          )}
        </>
      ) : !rows.length ? (
        <Empty
          icon={ChartSpline}
          title="No feedback in this view"
          action={<Btn onClick={() => setFilters({ days: 365 })}>Show the last year</Btn>}
        >
          Try another date range or clear a filter.
        </Empty>
      ) : (
        <div className="dashgrid">
          <Spotlight rows={rows} prev={prev} range={range} days={days} settings={settings} />
          <Volume {...{ rows, prev, range, lastRange, days, drill, partial }} />
          <Experience rows={rows} prev={prev} drill={drill} />
          <TopThemes {...{ rows, prev, range, days }} filters={settings} />
          <Sources {...{ rows, drill }} />
          <Recent items={rows.slice(0, 6)} more={() => drill({})} />
        </div>
      )}
    </>
  )
}
