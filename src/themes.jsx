import { useState } from 'react'
import { webDemo } from './web-demo.js'
import {
  Plus,
  Layers,
  ArrowUpRight,
  FileDown,
  Ellipsis,
  Merge,
  ArrowRight,
  ExternalLink,
  MessageSquare,
  UsersRound,
  ChevronDown,
  ArrowDownUp,
  PenLine,
} from 'lucide-react'
import {
  Btn,
  IconBtn,
  Modal,
  Header,
  ErrorBox,
  Empty,
  Field,
  Status,
  SourceIcon,
  ThemeIcon,
  Sentiment,
  Avatar,
  Menu,
  Option,
  TextSearch,
  Change,
  CopyButton,
  Select,
  ago,
  fmt,
  group,
  timeLabel,
  useApp,
  useJob,
  refs,
  formData,
  memberOptions,
  themeOptions,
  sentimentColors,
} from './ui.jsx'
import { Activity, exportFeedback } from './feedback.jsx'
import { DateButton, FilterButton, Chips } from './filters.jsx'
import { ThemeOutcome } from './outcomes.jsx'
import { indexThemes } from '../shared/outcomes.js'
import { highlightFor, themeEvidence } from '../shared/highlights.js'
import { Planning } from './planning.jsx'
import { Calculator } from 'lucide-react'
import { Board } from './board.jsx'
import { Companies } from './accounts.jsx'
import { accountIndex, accountImpact, formatARR } from '../shared/accounts.js'
import { ScanSearch, Columns3, List, MessageCircleQuestion, MessagesSquare } from 'lucide-react'
import {
  priorities,
  fields,
  dimensions,
  filterItems,
  dateWindow,
  totalPeople,
  totalCompanies,
  personKey,
  linked,
  keyText,
  sentiments,
} from '../shared/model.js'

export function ThemeEdit({ theme, items = [], suggestion = '', onClose, clear, keepLinks = false }) {
  const { members, save, openTheme, options: dimensions } = useApp()
  const { busy, error, run } = useJob()
  const first = items[0]
  return (
    <Modal title={theme ? 'Edit theme' : 'New theme'} onClose={onClose} wide>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const data = formData(e)
          run(async () => {
            const result = theme
              ? await save(
                  '/themes/' + theme.id,
                  { ...data, version: theme.version },
                  'Theme updated',
                  'PATCH',
                )
              : await save('/themes', { ...data, items: refs(items), keepLinks }, 'Theme created')
            clear?.()
            onClose()
            if (!theme) openTheme(result.id)
          })
        }}
      >
        <div className="formbody">
          {keepLinks && (
            <div className="notice">Link {items.length} reports. Existing primary themes will be kept.</div>
          )}
          {!!items.length && !keepLinks && (
            <div className="notice">
              This will be the primary theme for {items.length} selected{' '}
              {items.length === 1 ? 'report' : 'reports'}.
            </div>
          )}
          <Field label="Theme name">
            <input
              required
              name="title"
              data-focus
              maxLength={150}
              defaultValue={theme?.title || suggestion}
              placeholder="e.g. Schedule recurring reports"
            />
          </Field>
          <Field label="Customer problem">
            <textarea
              name="description"
              rows={3}
              maxLength={5000}
              defaultValue={theme?.description}
              placeholder="What is hard to do, and how does this affect customers?"
            />
          </Field>
          <div className="formgrid">
            {['area', 'status', 'priority', 'ownerId'].map((k) => (
              <Field key={k} label={fields[k]}>
                <Select
                  name={k}
                  defaultValue={
                    theme?.[k] ||
                    { area: first?.area || 'Other', status: 'New', priority: first?.urgency || 'Medium' }[
                      k
                    ] ||
                    ''
                  }
                  options={k === 'ownerId' ? memberOptions(members) : dimensions[k]}
                  empty={k === 'ownerId' ? 'Unassigned' : undefined}
                />
              </Field>
            ))}
          </div>
          <Field label="Linked work item" help="Add a Jira, Linear or other work item URL.">
            <input type="url" name="issueUrl" placeholder="https://…" defaultValue={theme?.issueUrl} />
          </Field>
          <ErrorBox error={error} />
        </div>
        <footer className="foot">
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn type="submit" kind="primary" busy={busy}>
            {theme ? 'Save changes' : 'Create theme'}
          </Btn>
        </footer>
      </form>
    </Modal>
  )
}
export function MergeTheme({ theme, onClose }) {
  const { themes, openTheme, save, feedback } = useApp()
  const { busy, error, run } = useJob()
  const [id, set] = useState('')
  const count = feedback.filter((f) => linked(f, theme.id)).length
  return (
    <Modal title="Merge themes" onClose={onClose}>
      <div className="formbody">
        <p>
          Move {count} active reports and any archived evidence from <b>{theme.title}</b> to another theme.
          The destination keeps its owner, status and priority. The original theme and its history remain
          available by link.
        </p>
        <Field label="Destination theme">
          <Select
            value={id}
            options={themeOptions(themes.filter((t) => t.id !== theme.id))}
            onChange={(e) => set(e.target.value)}
            empty="Choose a theme"
          />
        </Field>
        <ErrorBox error={error} />
      </div>
      <footer className="foot">
        <Btn onClick={onClose}>Cancel</Btn>
        <Btn
          kind="primary"
          disabled={!id}
          busy={busy}
          onClick={() =>
            run(async () => {
              await save(
                '/themes/' + theme.id + '/merge',
                { to: id, version: theme.version },
                'Themes merged',
              )
              onClose()
              openTheme(id)
            })
          }
        >
          Merge themes
        </Btn>
      </footer>
    </Modal>
  )
}
function MiniSources({ rows }) {
  const sources = group(rows, 'source')
  return (
    <span className="minisources" title={sources.map(([s]) => s).join(', ')}>
      {sources.slice(0, 3).map(([s]) => (
        <span key={s}>
          <SourceIcon name={s} size={16} />
        </span>
      ))}
      {sources.length > 3 && <small>+{sources.length - 3}</small>}
    </span>
  )
}
function sentimentBar(items) {
  return (
    <span className="sentbar">
      {sentiments.map((s) => {
        const percent = (items.filter((f) => f.sentiment === s).length * 100) / (items.length || 1)
        return percent > 0 ? (
          <i
            key={s}
            title={s + ' · ' + Math.round(percent) + '%'}
            style={{ width: percent + '%', background: sentimentColors[s] }}
          />
        ) : null
      })}
    </span>
  )
}
function Evidence({ rows, limit = 10, themeId }) {
  const { openFeedback } = useApp()
  const [count, more] = useState(limit)
  return (
    <div className="evidence">
      {rows.slice(0, count).map((f) => (
        <button key={f.id} onClick={() => openFeedback(f.id)}>
          <div className="row">
            <SourceIcon name={f.source} size={17} />
            <b>{f.person || f.email || 'Anonymous'}</b>
            <span>{f.company}</span>
            <span className="grow" />
            <time title={timeLabel(f.createdAt)}>{ago(f.createdAt)}</time>
          </div>
          <p dir="auto" className={highlightFor(f, themeId) ? 'quoted-evidence' : ''}>
            {themeEvidence(f, themeId)}
          </p>
          <div className="row">
            <Sentiment value={f.sentiment} />
            <span>{f.category}</span>
            {f.followUp === 'Requested' && <span>Follow-up requested</span>}
          </div>
        </button>
      ))}
      {!rows.length && (
        <Empty title="No reports here" icon={MessageSquare}>
          Choose another filter or link a report from Feedback.
        </Empty>
      )}
      {rows.length > count && (
        <Btn kind="text" onClick={() => more(count + 15)}>
          Show more reports ({rows.length - count})
        </Btn>
      )}
    </div>
  )
}
function PeopleList({ items }) {
  const { go } = useApp()
  const people = group(items, personKey)
  return (
    <div className="peoplelist">
      {people.map(([key, rows]) => (
        <button key={key} onClick={() => go('feedback', { customerKey: [key] })}>
          <Avatar name={rows[0].person || rows[0].email} />
          <div className="grow">
            <b>{rows[0].person || rows[0].email}</b>
            <p>{[rows[0].company, rows[0].email].filter(Boolean).join(' · ')}</p>
          </div>
          <span>
            {rows.length} {rows.length === 1 ? 'report' : 'reports'}
          </span>
          <ArrowUpRight size={15} />
        </button>
      ))}
      {!people.length && <Empty title="No identified customers" />}
    </div>
  )
}
function makeBrief(t, items, members, impact) {
  const owner = members.find((m) => m.id === t.ownerId)
  const examples = group(
    items.filter((f) => !f.scoreOnly),
    'source',
  )
    .slice(0, 4)
    .map(([name, rows]) => '- “' + themeEvidence(rows[0], t.id) + '” (' + name + ')')
  return [
    '# ' + t.title,
    t.description,
    'Status: ' + t.status + ' · Priority: ' + t.priority + ' · Owner: ' + (owner?.name || 'Unassigned'),
    items.length +
      ' reports from ' +
      totalPeople(items) +
      ' identified customers across ' +
      group(items, 'source').length +
      ' sources.',
    impact.valued ? 'Annual recurring revenue represented · ' + impact.detail : '',
    examples.length ? '## Evidence\n' + examples.join('\n') : '',
    location.origin + '/#/themes/' + t.id,
    t.issueUrl,
  ]
    .filter(Boolean)
    .join('\n\n')
}
import { Delivery } from './delivery.jsx'
import { ThemeDrivers } from './drivers.jsx'
import { WatchButton } from './work.jsx'
export function ThemeDetail({ item: t, onClose }) {
  const { feedback, members, byId, save, show, go, edit, openTheme, filters, page, user, accounts } = useApp()
  const { busy, error, run } = useJob()
  const [allTime, expand] = useState(false)
  const [tab, set] = useState(
      page === 'themes' && filters.tab === 'outcome'
        ? 'Outcome'
        : page === 'themes' && filters.tab === 'trends'
          ? 'Trends'
          : 'Evidence',
    ),
    [query, search] = useState(''),
    [scope, filter] = useState('')
  if (!t)
    return (
      <Modal title="Theme" onClose={onClose}>
        <Empty title="Theme unavailable" />
      </Modal>
    )
  if (t.mergedInto)
    return (
      <Modal title={t.title} onClose={onClose}>
        <div className="formbody">
          <Btn onClick={() => openTheme(t.mergedInto)}>
            Merged into {byId[t.mergedInto]?.title}
            <ArrowRight />
          </Btn>
          <Activity id={t.id} />
        </div>
      </Modal>
    )
  const total = feedback.filter((f) => linked(f, t.id))
  const {
    ownerId,
    area,
    priority,
    status,
    q,
    themeId,
    layout,
    sort,
    currency,
    plan,
    capacity,
    tab: routeTab,
    ...rest
  } = filters
  const applied =
    page === 'overview'
      ? { ...filters, days: filters.period ? undefined : filters.days || 30 }
      : page === 'themes'
        ? rest
        : {}
  const scoped = !!Object.keys(applied).length && !allTime
  const rows = scoped ? filterItems(total, applied, byId, user.id) : total
  const impact = accountImpact(rows, accounts)
  const hits = rows.filter(
    (f) =>
      (!scope || f.sentiment === scope) &&
      keyText([f.text, f.translation, f.company, f.person, f.source].join(' ')).includes(keyText(query)),
  )
  const follow = rows.filter((f) => f.followUp === 'Requested')
  const all = () => go('feedback', { ...(scoped ? applied : {}), themeId: [t.id] })
  const onChange = (key, value) =>
    run(() => save('/themes/' + t.id, { [key]: value, version: t.version }, 'Theme updated', 'PATCH'))
  return (
    <Modal
      title="Theme details"
      drawer
      onClose={onClose}
      className="themedrawer"
      extra={
        <div className="row">
          <CopyButton kind="small" value={location.origin + '/#/themes/' + t.id}>
            Copy link
          </CopyButton>
          <Menu trigger={(p) => <IconBtn icon={Ellipsis} label="Theme actions" {...p} />}>
            {edit && (
              <Option icon={PenLine} onClick={() => show('theme', { theme: t })}>
                Edit theme
              </Option>
            )}
            {edit && (
              <Option icon={Merge} onClick={() => show('merge', { theme: t })}>
                Merge into…
              </Option>
            )}
            {edit && !webDemo && (
              <Option icon={MessagesSquare} onClick={() => go('collect', { publish: t.id })}>
                Publish to portal
              </Option>
            )}
            <Option
              icon={FileDown}
              disabled={!rows.length}
              onClick={() => exportFeedback(rows, byId, members)}
            >
              Export evidence
            </Option>
          </Menu>
        </div>
      }
    >
      <div className="detailbody">
        <div className="row themetitle">
          <ThemeIcon theme={t} size={40} />
          <h2>{t.title}</h2>
          {edit && <IconBtn icon={PenLine} label="Edit theme" onClick={() => show('theme', { theme: t })} />}
        </div>
        {t.description && <p className="description">{t.description}</p>}
        <div className="row spread">
          <span className="subtle">
            {t.area}
            {t.automatic ? ' · Grouped automatically' : ''}
          </span>
          {t.issueUrl && (
            <a target="_blank" rel="noreferrer" href={t.issueUrl}>
              Linked issue <ExternalLink size={14} />
            </a>
          )}
          <div className="theme-tools">
            <WatchButton theme={t} />
            <Delivery theme={t} items={total} />
            <Btn
              kind="small"
              icon={MessageCircleQuestion}
              onClick={() => go('ask', { ...(scoped ? applied : {}), themeId: [t.id] })}
            >
              Ask Heard Often
            </Btn>
            <CopyButton kind="small" value={makeBrief(t, rows, members, impact)}>
              Copy brief
            </CopyButton>
          </div>
        </div>
        <div className="formgrid triple">
          {['status', 'priority', 'ownerId'].map((k) => (
            <Field label={fields[k]} key={k}>
              <Select
                disabled={!edit || busy}
                value={t[k] || ''}
                onChange={(e) => onChange(k, e.target.value)}
                options={k === 'ownerId' ? memberOptions(members) : dimensions[k]}
                empty={k === 'ownerId' ? 'Unassigned' : undefined}
              />
            </Field>
          ))}
        </div>
        <ErrorBox error={error} />
        <div className="summarystrip">
          {[
            ['Reports', rows.length],
            ['Customers', totalPeople(rows)],
            ['Companies', impact.companies],
            ['Sources', group(rows, 'source').length],
          ].map(([label, count]) => (
            <div key={label}>
              <b>{fmt(count)}</b>
              {label}
            </div>
          ))}
        </div>
        {!!impact.valued && (
          <div className="impactbar" title={impact.detail}>
            <span>
              <b>{impact.label} ARR represented</b>
              <small>
                Revenue known for {impact.valued} of {impact.companies} companies
              </small>
            </span>
            <Btn
              kind="small"
              onClick={() =>
                go('customers', { ...(scoped ? applied : {}), themeId: [t.id], tab: 'companies' })
              }
            >
              View companies
            </Btn>
          </div>
        )}
        <div className="themebreak">
          <div className="row">
            <MiniSources rows={rows} />
            <span className="grow" />
            {Object.keys(applied).length ? (
              <button type="button" className="scopechange" onClick={() => expand(!allTime)}>
                {scoped
                  ? (applied.days ? 'Last ' + applied.days + ' days' : 'Filtered') +
                    ' · Show all ' +
                    total.length
                  : 'All time · Restore filters'}
              </button>
            ) : (
              <span>All time</span>
            )}
          </div>
          {!!rows.length && sentimentBar(rows)}
        </div>
        {!!follow.length && (
          <button
            className="notice row"
            onClick={() =>
              go('feedback', { ...(scoped ? applied : {}), themeId: [t.id], followUp: ['Requested'] })
            }
          >
            {follow.length} waiting for follow-up <ArrowRight size={16} />
          </button>
        )}
        <div className="tabs">
          {['Evidence', 'Customers', 'Trends', 'Outcome', 'Activity'].map((label) => (
            <button key={label} className={tab === label ? 'active' : ''} onClick={() => set(label)}>
              {label}
            </button>
          ))}
        </div>
        {tab === 'Evidence' ? (
          <>
            <div className="row searchpair">
              <TextSearch value={query} onChange={search} placeholder="Find evidence…" />
              <Select
                aria-label="Filter sentiment"
                value={scope}
                onChange={(e) => filter(e.target.value)}
                empty="All sentiments"
                options={sentiments}
              />
            </div>
            <Evidence
              rows={[...hits].sort(
                (a, b) => Number(!!highlightFor(b, t.id)) - Number(!!highlightFor(a, t.id)),
              )}
              themeId={t.id}
            />
          </>
        ) : tab === 'Trends' ? (
          <ThemeDrivers theme={t} />
        ) : tab === 'Outcome' ? (
          <ThemeOutcome theme={t} rows={total} />
        ) : tab === 'Customers' ? (
          <PeopleList items={rows} />
        ) : (
          <Activity id={t.id} version={t.version} />
        )}
      </div>
      <footer className="foot">
        <Btn kind="ghost" onClick={all}>
          Open in feedback <ArrowUpRight />
        </Btn>
        <div className="grow" />
        {edit && (
          <Btn kind="primary" icon={Plus} onClick={() => show('add', { themeId: t.id })}>
            Add feedback
          </Btn>
        )}
      </footer>
    </Modal>
  )
}
export function Themes() {
  const { feedback, themes, byId, user, edit, members, openTheme, show, filters, setFilters } = useApp()
  const { accounts } = useApp()
  const index = accountIndex(accounts)
  const currencies = [...new Set(accounts.filter((a) => a.arr != null).map((a) => a.currency))].sort()
  const sortTypes = [
    'Most feedback',
    'Most customers',
    'Most companies',
    'Priority',
    'Newest feedback',
    ...currencies.map((c) => 'ARR · ' + c),
  ]
  const sort = sortTypes.includes(filters.sort) ? filters.sort : 'Most feedback'
  const order = (sort) => setFilters({ ...filters, sort })
  const {
    q,
    status,
    priority,
    ownerId,
    area,
    layout,
    tab: routeTab,
    sort: _sort,
    plan: _plan,
    capacity: _capacity,
    ...other
  } = filters
  const currency = sort.startsWith('ARR · ') ? sort.slice(-3) : ''
  const board = layout === 'board',
    plan = layout === 'plan'
  const items = filterItems(feedback, other, byId, user.id)
  const prior = filterItems(
    feedback,
    other,
    byId,
    user.id,
    dateWindow(filters.days || 30, filters.days || 30),
  )
  const currentIndex = indexThemes(items),
    priorIndex = indexThemes(prior)
  const matches = themes
    .filter(
      (t) =>
        (!status?.length || status.includes(t.status)) &&
        (!priority?.length || priority.includes(t.priority)) &&
        (!area?.length || area.includes(t.area)) &&
        (!ownerId?.length || ownerId.some((x) => (x === 'me' ? user.id : x) === (t.ownerId || 'none'))),
    )
    .map((t) => {
      const rows = currentIndex.get(t.id) || []
      const prev = priorIndex.get(t.id) || []
      const people = totalPeople(rows)
      const owner = members.find((m) => m.id === t.ownerId)
      return { t, owner, rows, people, prev, impact: accountImpact(rows, index) }
    })
    .filter(({ t, rows }) => {
      if (!rows.length && Object.values(other).some((v) => v?.length || Number(v) > 0)) return false
      return (
        !q ||
        keyText(t.title + ' ' + t.description).includes(keyText(q)) ||
        rows.some((f) => keyText(f.text + ' ' + (f.translation || '')).includes(keyText(q)))
      )
    })
  matches.sort((a, b) =>
    currency
      ? (b.impact.totals[currency] ?? -1) - (a.impact.totals[currency] ?? -1)
      : sort === 'Most companies'
        ? b.impact.companies - a.impact.companies
        : sort === 'Most customers'
          ? b.people - a.people
          : sort === 'Priority'
            ? priorities.indexOf(a.t.priority) - priorities.indexOf(b.t.priority)
            : sort === 'Newest feedback'
              ? String(b.rows[0]?.createdAt || '').localeCompare(a.rows[0]?.createdAt || '')
              : b.rows.length - a.rows.length,
  )
  return (
    <>
      <Header title="Themes" sub={matches.length + ' work items'}>
        {edit && (
          <>
            <Btn icon={ScanSearch} onClick={() => show('discover')}>
              Find related reports
            </Btn>
            <Btn kind="primary" icon={Plus} onClick={() => show('theme')}>
              New theme
            </Btn>
          </>
        )}
      </Header>
      <div className="toolbar">
        <TextSearch
          value={q || ''}
          onChange={(q) => setFilters({ ...filters, q })}
          placeholder="Find a theme or quote…"
        />
        <DateButton days={filters.days || 0} set={(days) => setFilters({ ...filters, days })} />
        <FilterButton theme filters={filters} set={setFilters} />
        {!plan && (
          <Menu
            trigger={(p) => (
              <Btn icon={ArrowDownUp} {...p}>
                {sort}
                <ChevronDown />
              </Btn>
            )}
          >
            {sortTypes.map((v) => (
              <Option key={v} active={v === sort} onClick={() => order(v)}>
                {v}
              </Option>
            ))}
          </Menu>
        )}
        <div className="layout-pick">
          <IconBtn
            icon={List}
            label="List view"
            aria-pressed={!board && !plan}
            onClick={() => setFilters({ ...filters, layout: null })}
          />
          <IconBtn
            icon={Columns3}
            label="Board view"
            aria-pressed={board}
            onClick={() => setFilters({ ...filters, layout: 'board' })}
          />
          <IconBtn
            icon={Calculator}
            label="Prioritize and plan"
            aria-pressed={plan}
            onClick={() => setFilters({ ...filters, layout: 'plan' })}
          />
        </div>
      </div>
      <Chips filters={filters} set={setFilters} />
      {plan ? (
        <Planning matches={matches} />
      ) : matches.length && board ? (
        <Board matches={matches} />
      ) : matches.length ? (
        <div className="panel datatable">
          <div className="themerow heading">
            <span>Theme</span>
            <span>Feedback</span>
            <span>
              {currency ? 'ARR · ' + currency : sort === 'Most companies' ? 'Companies' : 'Customers'}
            </span>
            <span>Sources</span>
            <span>Status</span>
            <span>Owner</span>
          </div>
          {matches.map(({ t, rows, people, owner, prev, impact }) => (
            <button key={t.id} className="themerow" onClick={() => openTheme(t.id)}>
              <div className="themename">
                <ThemeIcon theme={t} size={36} />
                <div>
                  <b>{t.title}</b>
                  <p>
                    {t.area} · {t.priority} priority
                  </p>
                </div>
              </div>
              <div className="num">
                {fmt(rows.length)}
                {filters.days && !!prev.length ? (
                  <Change plain current={rows.length} prev={prev.length} />
                ) : (
                  sentimentBar(rows)
                )}
              </div>
              <span title={impact.detail}>
                {currency
                  ? formatARR(impact.totals[currency], currency, true)
                  : sort === 'Most companies'
                    ? impact.companies
                    : people}
              </span>
              <MiniSources rows={rows} />
              <Status value={t.status} />
              <div>{owner ? <Avatar name={owner.name} size={28} /> : <span className="muted">—</span>}</div>
            </button>
          ))}
        </div>
      ) : (
        <Empty
          icon={Layers}
          title="No themes found"
          action={<Btn onClick={() => setFilters({})}>Clear filters</Btn>}
        >
          You can create a theme or group reports in Feedback.
        </Empty>
      )}
    </>
  )
}
export function Customers() {
  const { feedback, filters, setFilters, go, byId, user, openFeedback, openTheme } = useApp()
  const { accounts } = useApp()
  const companies = filters.tab === 'companies'
  const [detail, pick] = useState(null)
  const [count, more] = useState(40)
  const list = filterItems(feedback, filters, byId, user.id)
  const data = group(list, personKey)
  const selected = detail && data.find(([key]) => key === detail)
  const rows = selected?.[1],
    first = rows?.[0]
  return (
    <>
      <Header
        title="Customers"
        sub={
          companies
            ? 'Track account revenue, renewals and feedback across sources.'
            : totalPeople(list) +
              ' identified customers across ' +
              accountImpact(list, accounts).companies +
              ' companies'
        }
      />
      <div className="tabs">
        {['People', 'Companies'].map((tab, i) => (
          <button
            key={tab}
            className={companies === !!i ? 'active' : ''}
            onClick={() => {
              pick(null)
              setFilters({ ...filters, tab: i ? 'companies' : null, accountId: null })
              more(40)
            }}
          >
            {tab}
          </button>
        ))}
      </div>
      <div className="toolbar">
        <TextSearch
          value={filters.q || ''}
          onChange={(q) => setFilters({ ...filters, q })}
          placeholder="Search name, email, company or feedback…"
        />
        <DateButton days={filters.days || 0} set={(days) => setFilters({ ...filters, days })} />
        <FilterButton filters={filters} set={setFilters} />
      </div>
      <Chips filters={filters} set={setFilters} />
      {companies ? (
        <Companies
          rows={filterItems(feedback, { ...filters, q: '' }, byId, user.id)}
          query={filters.q || ''}
        />
      ) : data.length ? (
        <div className="panel datatable">
          <div className="custrow heading">
            <span>{companies ? 'Company' : 'Customer'}</span>
            <span>Segment</span>
            <span>Feedback</span>
            <span>Sentiment</span>
            <span>Last heard</span>
          </div>
          {data.slice(0, count).map(([key, items]) => {
            const f = items[0],
              name = companies ? f.company : f.person || f.email
            return (
              <button className="custrow" key={key} onClick={() => pick(key)}>
                <div className="themename">
                  <Avatar name={name} size={34} />
                  <div>
                    <b>{name}</b>
                    <p>{companies ? totalPeople(items) + ' customers' : f.company || f.email}</p>
                  </div>
                </div>
                <span>{f.segment || '—'}</span>
                <span>{items.length}</span>
                {sentimentBar(items)}
                <time>{ago(f.createdAt)}</time>
              </button>
            )
          })}
        </div>
      ) : (
        <Empty title="No customers found" icon={UsersRound}>
          Customer names or email addresses help track repeat requests.
        </Empty>
      )}
      {!companies && data.length > count && (
        <div className="pagination">
          <Btn onClick={() => more(count + 40)}>Load more</Btn>
        </div>
      )}
      {!companies && selected && (
        <Modal drawer title={companies ? 'Company' : 'Customer'} onClose={() => pick(null)}>
          <div className="detailbody">
            <div className="identity">
              <Avatar name={companies ? first.company : first.person || first.email} size={42} />
              <div>
                <h2>{companies ? first.company : first.person || first.email}</h2>
                <p>
                  {[...(!companies ? [first.company, first.email] : []), first.segment]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
            </div>
            <h3>Related themes</h3>
            {group(rows, 'themeId').map(([id, reports]) => (
              <div className="linked" key={id}>
                <button
                  onClick={() => {
                    pick(null)
                    openTheme(id)
                  }}
                >
                  <ThemeIcon theme={byId[id]} />
                  <b>{byId[id]?.title}</b>
                  <span className="grow" />
                  {reports.length}
                  <ArrowUpRight size={15} />
                </button>
              </div>
            ))}
            <h3>{rows.length} customer reports</h3>
            <Evidence rows={rows} />
          </div>
        </Modal>
      )}
    </>
  )
}
