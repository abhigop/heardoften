import { useEffect, useMemo, useState } from 'react'
import { webDemo } from './web-demo.js'
import {
  Archive,
  ArchiveRestore,
  ArrowUpRight,
  ChevronRight,
  FileText,
  LockKeyhole,
  Plus,
  Printer,
  Quote,
  Save,
  Library,
  Check,
} from 'lucide-react'
import {
  Btn,
  CopyButton,
  logoPath,
  Empty,
  ErrorBox,
  Field,
  Modal,
  Select,
  SourceIcon,
  ThemeIcon,
  api,
  dateLabel,
  timeLabel,
  useApp,
  useJob,
  fmt,
} from './ui.jsx'
import {
  briefSnapshot,
  briefDays,
  briefScope,
  rankings,
  calendar,
  fromDate,
  quoteText,
} from '../shared/brief.js'
import { fields } from '../shared/model.js'
import './briefs.css'
const label = (d, year = false) => dateLabel(d + 'T12:00:00', year)
const period = (s, e) => label(s) + ' – ' + label(e, true)
const signed = (n) => (n > 0 ? '+' + fmt(n) : fmt(n))
const plural = (n, s) => fmt(n) + ' ' + s + (n === 1 ? '' : 's')
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
function defaults(filters) {
  return {
    days: briefDays.includes(filters.days) ? filters.days : 7,
    end: fromDate(calendar(zone)(new Date()), -1),
    rank: rankings[0],
    zone,
    scope: Object.fromEntries(briefScope.map((k) => [k, filters[k]?.length === 1 ? filters[k][0] : ''])),
  }
}
function BriefPicker({ list, onClose, select }) {
  const [archive, set] = useState(false)
  const visible = list?.filter((b) => !!b.archived === archive)
  return (
    <Modal title={webDemo ? 'Demo briefs' : 'Team briefs'} onClose={onClose}>
      <div className="formbody">
        <div className="row">
          <span className="grow">Only visible to this workspace</span>
          <label className="checkrow">
            <input type="checkbox" checked={archive} onChange={(e) => set(e.target.checked)} />
            Archived
          </label>
        </div>
        {!list ? (
          <p>Loading…</p>
        ) : !visible.length ? (
          <Empty title={archive ? 'No archived briefs' : 'No saved briefs yet'} icon={FileText}>
            Save a snapshot to revisit the same figures later.
          </Empty>
        ) : (
          visible.map((b) => (
            <button key={b.id} className="br-choice" onClick={() => select(b.id)}>
              <FileText />
              <span>
                <strong>{b.title}</strong>
                <small>
                  {b.author} · {timeLabel(b.created)}
                </small>
              </span>
              <ChevronRight />
            </button>
          ))
        )}
      </div>
    </Modal>
  )
}
function Evidence({ items, request, close, choose }) {
  const { openFeedback } = useApp()
  const [limit, more] = useState(15)
  const { title, ids, pick, selected } = request
  return (
    <Modal title={pick ? 'Select one quote' : title} onClose={close} wide>
      <div className="formbody">
        <p>
          {pick
            ? 'Review each excerpt for private details. Heard Often masks common emails, phone numbers and links.'
            : 'These are the reports counted at the time of the brief. Open a report to see its current state.'}
        </p>
        {ids.slice(0, limit).map((id) => {
          const f = items.get(id)
          return f ? (
            <button
              key={id}
              className="br-choice"
              onClick={() => {
                if (pick) choose(pick, id)
                else openFeedback(id)
                close()
              }}
            >
              <SourceIcon name={f.source} />
              <span>
                {pick ? quoteText(f, pick) : f.text.slice(0, 360) + (f.text.length > 360 ? '…' : '')}
                <small>
                  {f.source} · {dateLabel(f.createdAt, true)}
                  {f.archived ? ' · Archived' : ''}
                </small>
              </span>
              {pick ? selected === id ? <Check /> : <Plus /> : <ArrowUpRight />}
            </button>
          ) : (
            <p key={id}>Report unavailable</p>
          )
        })}
        {limit < ids.length && <Btn onClick={() => more(limit + 30)}>Show more</Btn>}
      </div>
    </Modal>
  )
}
function Report({ report: r, select, choose, locked, inspect }) {
  const { byId, auth } = useApp()
  const c = r.current,
    p = r.previous
  const maxDay = Math.max(1, ...r.series.map(([, n]) => n))
  const maxTheme = Math.max(1, ...r.top.flatMap((t) => [t.reports, t.previous]))
  const metrics = [
    ['Reports', 'reports'],
    ['Identified people', 'people'],
    ['Companies', 'companies'],
    ['High or critical', 'urgent'],
    ['Negative', 'negativePct'],
    ['NPS', 'nps'],
  ]
  const filters = Object.entries(r.scope)
    .filter(([, v]) => v)
    .map(([k, v]) => fields[k] + ' · ' + v)
  return (
    <article className="br-paper">
      <header>
        <div className="br-brand">
          <img width="24" height="24" src={logoPath()} alt="" />
          Heard Often{' '}
          <span>
            {' '}
            / {auth.workspace?.name}
            {auth.demo ? ' · Sample data' : ''}
          </span>
          <small>Internal</small>
        </div>
        <h2>{r.title}</h2>
        <p>
          {period(r.start, r.end)} <span>compared with {period(r.prevStart, r.prevEnd)}</span>
        </p>
        {!!filters.length && <p>{filters.join('  /  ')}</p>}
      </header>
      <div className="br-metrics">
        {metrics.map(([name, k]) => {
          const delta = c[k] == null || p[k] == null ? null : c[k] - p[k]
          return (
            <div key={k}>
              <span>{name}</span>
              <strong>{c[k] === null ? '—' : fmt(c[k]) + (k === 'negativePct' ? '%' : '')}</strong>
              <small>
                {delta == null
                  ? 'No comparison'
                  : delta === 0
                    ? 'Unchanged'
                    : signed(delta) + (k === 'negativePct' ? ' pp' : k === 'nps' ? ' pts' : '') + ' vs prior'}
              </small>
            </div>
          )
        })}
      </div>
      <section className="br-charts">
        <div>
          <h3>Reports by day</h3>
          <div className="br-bars" role="img" aria-label={'Daily reports. Highest count ' + maxDay}>
            {r.series.map(([d, n]) => (
              <span
                key={d}
                title={label(d) + ' · ' + plural(n, 'report')}
                style={{ height: Math.max(2, (80 * n) / maxDay) + '%' }}
              >
                {r.days <= 14 && <b>{fmt(n)}</b>}
              </span>
            ))}
          </div>
          <div className="br-axis">
            <small>{label(r.start)}</small>
            <small>{label(r.end)}</small>
          </div>
        </div>
        <div>
          <h3>{plural(c.sources, 'source')}</h3>
          {r.mix.map(([k, n], i) => (
            <div className="br-src" key={i}>
              <span>{k}</span>
              <div>
                <i style={{ width: (n * 100) / c.reports + '%' }} />
              </div>
              <b>{fmt(n)}</b>
            </div>
          ))}
        </div>
      </section>
      {r.note && (
        <div className="br-note">
          <h3>Decisions & next steps</h3>
          <p>{r.note}</p>
        </div>
      )}
      {!!r.top.length && (
        <section className="br-themes">
          <div className="br-section">
            <h3>Themes · {r.rank.toLowerCase()}</h3>
            <span>
              <i /> Prior period <i /> Current
            </span>
          </div>
          {r.top.map((t) => (
            <section className="br-theme" key={t.id}>
              <button className="br-theme-row" onClick={() => inspect({ ids: t.ids, title: t.title })}>
                <ThemeIcon theme={byId[t.id] || t} size={29} />
                <div>
                  <strong>{t.title}</strong>
                  <small>
                    {t.status} · {t.owner} · {plural(t.people, 'customer')} · {t.urgent} high or critical
                  </small>
                </div>
                <div className="br-rank">
                  <i style={{ width: (100 * t.previous) / maxTheme + '%' }} />
                  <i style={{ width: (100 * t.reports) / maxTheme + '%' }} />
                </div>
                <div>
                  <b>{plural(t.reports, 'report')}</b>
                  <small>
                    {t.previous ? 'From ' + t.previous + ' (' + signed(t.delta) + ')' : 'None prior'}
                  </small>
                </div>
              </button>
              {t.quote && (
                <button className="br-quote" onClick={() => select(t.quote.id)}>
                  “{t.quote.text}”
                </button>
              )}
              {!locked && (
                <div className="br-quote-tools br-hide">
                  <button
                    onClick={() => inspect({ ids: t.ids, title: t.title, pick: t.id, selected: t.quote?.id })}
                  >
                    <Quote size={13} />
                    {t.quote ? 'Change quote' : 'Add quote'}
                  </button>
                  {t.quote && <button onClick={() => choose(t.id, null)}>Remove quote</button>}
                </div>
              )}
            </section>
          ))}
        </section>
      )}
      <footer>
        <p>
          {plural(c.open, 'open follow-up')} from this period. {plural(c.npsCount, 'NPS response')} vs{' '}
          {p.npsCount} previously. {c.negative} of {c.reports} reports were negative.{' '}
          {c.npsCount > 0 && c.npsCount < 30 ? 'Small NPS sample. ' : ''}
        </p>
        <p>
          Complete days in {r.zone}. Individuals require an email or a name. One report can support several
          themes. {locked ? 'Saved by ' + r.author + ' · ' + timeLabel(r.created) : 'Preview'}
        </p>
        <div className="row br-hide">
          <Btn kind="small" onClick={() => inspect({ ids: r.ids, title: 'Current period' })}>
            View {plural(c.reports, 'report')}
          </Btn>
          {!!p.reports && (
            <Btn kind="small" onClick={() => inspect({ ids: r.priorIds, title: 'Previous period' })}>
              Previous {plural(p.reports, 'report')}
            </Btn>
          )}
        </div>
      </footer>
    </article>
  )
}

export function Briefs() {
  const app = useApp()
  const { filters, edit, go, save, openFeedback, feedback, accounts, themes, members, revision, all } = app
  const id = filters.brief
  const [params, update] = useState(() => defaults(filters))
  const [quotes, setQuotes] = useState({})
  const [title, rename] = useState(''),
    [note, setNote] = useState('')
  const [request, inspect] = useState(null),
    [picker, pick] = useState(false)
  const [config, expand] = useState(false)
  const [list, items] = useState(null),
    [fixed, set] = useState(null)
  const { busy, error, run, setError } = useJob()
  const index = useMemo(() => new Map(all.map((f) => [f.id, f])), [all])
  const draft = useMemo(
    () => (id ? null : briefSnapshot({ feedback, themes, accounts, members }, params, quotes)),
    [id, params, quotes, feedback, themes, accounts, members],
  )
  const report = id
    ? fixed
    : { ...draft, title: title.trim() || 'Customer feedback · ' + label(draft.end), note: note.trim() }
  const change = (patch) => {
    update({ ...params, ...patch })
    setQuotes({})
    setError('')
  }
  const navigate = (id) => {
    pick(false)
    go('insights', { tab: 'briefs', brief: id })
  }
  const choose = (id, f) => setQuotes((q) => ({ ...q, [id]: f }))
  useEffect(() => {
    if (!id) return
    let active = true
    api('/briefs/' + encodeURIComponent(id))
      .then((b) => {
        if (active) set(b)
      })
      .catch((e) => {
        if (active) setError(e.message)
      })
    return () => {
      active = false
    }
  }, [id])
  async function store() {
    const quotes = Object.fromEntries(report.top.filter((t) => t.quote).map((t) => [t.id, t.quote.id]))
    const saved = await save(
      '/briefs',
      { ...params, version: revision, title: report.title, note, quotes },
      webDemo ? 'Saved in this demo tab' : 'Saved for your team',
    )
    navigate(saved.id)
  }
  return (
    <>
      <div className="br-tools">
        <Btn
          icon={Library}
          busy={busy}
          onClick={() =>
            run(async () => {
              items((await api('/briefs')).briefs)
              pick(true)
            })
          }
        >
          {webDemo ? 'Demo briefs' : 'Team briefs'}
        </Btn>
        {id && (
          <Btn icon={Plus} onClick={() => navigate()}>
            New brief
          </Btn>
        )}
        <div className="grow" />
        {fixed && edit && (
          <Btn
            icon={fixed.archived ? ArchiveRestore : Archive}
            busy={busy}
            onClick={() =>
              run(async () => {
                await save(
                  '/briefs/' + id + '/archive',
                  { archived: !fixed.archived },
                  fixed.archived ? 'Restored' : 'Archived',
                )
                set({ ...fixed, archived: !fixed.archived })
              })
            }
          >
            {fixed.archived ? 'Restore' : 'Archive'}
          </Btn>
        )}
        {fixed && (
          <CopyButton value={location.origin + '/#/insights?tab=briefs&brief=' + encodeURIComponent(id)}>
            Copy team link
          </CopyButton>
        )}
        {!!report?.ids.length && (
          <Btn icon={Printer} onClick={() => window.print()}>
            Print / PDF
          </Btn>
        )}
        {!id && edit && (
          <Btn
            icon={Save}
            busy={busy}
            kind="primary"
            disabled={!report.ids.length}
            onClick={() => run(store)}
          >
            Save brief
          </Btn>
        )}
      </div>
      <ErrorBox error={error} />
      <div className={'br-grid' + (id ? ' br-saved' : '')}>
        {!id && (
          <button className="br-trigger" aria-expanded={config} onClick={() => expand(!config)}>
            {' '}
            <FileText size={16} />
            <b className="grow">Edit brief & filters</b>
            {params.days} days
            <ChevronRight size={16} />
          </button>
        )}
        {!id && (
          <aside className="br-config">
            <h3>Build a brief</h3>
            <Field label="Title">
              <input
                value={title}
                onChange={(e) => rename(e.target.value)}
                placeholder={report.title}
                maxLength={120}
              />
            </Field>
            <Field label="Complete days">
              <Select
                options={briefDays.map((d) => ({ label: d + ' days', value: d }))}
                value={params.days}
                onChange={(e) => change({ days: Number(e.target.value) })}
              />
            </Field>
            <Field label="Ending on">
              <input
                type="date"
                min="1900-01-01"
                max={defaults({}).end}
                value={params.end}
                onChange={(e) => {
                  const d = e.target.value
                  if (d && d >= '1900-01-01' && d <= defaults({}).end) change({ end: d })
                }}
              />
            </Field>
            {briefScope.map((k) => (
              <Field key={k} label={fields[k]}>
                <Select
                  empty="All"
                  options={[...new Set(feedback.map((f) => f[k]).filter(Boolean))].sort()}
                  value={params.scope[k]}
                  onChange={(e) => change({ scope: { ...params.scope, [k]: e.target.value } })}
                />
              </Field>
            ))}
            <Field label="Rank themes by">
              <Select
                options={rankings}
                value={params.rank}
                onChange={(e) => change({ rank: e.target.value })}
              />
            </Field>
            <Field label="Decisions & next steps">
              <textarea
                rows={4}
                placeholder="What should we do, who owns it and by when?"
                value={note}
                maxLength={1600}
                onChange={(e) => setNote(e.target.value)}
              />
            </Field>
            <p className="br-fine">
              <LockKeyhole size={14} />{' '}
              {webDemo
                ? 'Saved only in this tab until you reload.'
                : 'For your team only. Review quotes for sensitive information before saving or printing.'}{' '}
              Changing the scope resets quotes.
            </p>
          </aside>
        )}
        <div className="br-preview">
          {!report ? (
            !error && <p>Loading brief…</p>
          ) : !report.ids.length ? (
            <Empty icon={FileText} title="No reports in this period">
              Choose a different date or broaden your filters.
            </Empty>
          ) : (
            <>
              {!!report.archived && (
                <p className="br-fine">Archived · Teammates with a link can still read this brief.</p>
              )}
              <Report report={report} select={openFeedback} choose={choose} locked={!!id} inspect={inspect} />
            </>
          )}
        </div>
      </div>
      {picker && <BriefPicker list={list} select={navigate} onClose={() => pick(false)} />}
      {request && <Evidence items={index} request={request} close={() => inspect(null)} choose={choose} />}
    </>
  )
}
