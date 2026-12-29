import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronRight,
  CircleCheck,
  CircleDashed,
  Clock3,
  Eye,
  FlaskConical,
  RefreshCw,
  RotateCcw,
  Settings2,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react'
import {
  api,
  ago,
  Btn,
  Empty,
  ErrorBox,
  fmt,
  Header,
  Modal,
  Select,
  SourceIcon,
  timeLabel,
  useApp,
} from './ui.jsx'
import { fields } from '../shared/model.js'
import './ai-review.css'

const path = '/ai/review'
const states = {
  approval: ['Needs approval', ShieldCheck],
  review: ['Review draft', Eye],
  failed: ['Failed', TriangleAlert],
  pending: ['Queued', Clock3],
  processing: ['Processing', RefreshCw],
  applied: ['Applied', CircleCheck],
  completed: ['Completed', CircleCheck],
  skipped: ['Skipped', CircleDashed],
  dismissed: ['Dismissed', CircleDashed],
}
const purposes = { research: 'Research', group: 'Group feedback', triage: 'Translate & classify' }
const providers = {
  'mini-codex': 'T3 Mini · Codex',
  'mini-claude': 'T3 Mini · Claude',
  openrouter: 'OpenRouter',
  simulator: 'Simulator',
}
const modes = { local: 'Local only', automatic: 'Automatic AI', restricted: 'Restricted AI' }
const itemPath = (id) => path + '/' + encodeURIComponent(id)
const requester = (item, members) =>
  item.background || item.actor === 'automation'
    ? 'Automation'
    : members.find((member) => member.id === item.actor)?.name || item.actor || 'System'
const messages = {
  apply: 'Draft applied to eligible fields',
  dismiss: 'Request dismissed',
  approve: 'Approved and queued for processing',
  retry: 'Retry queued',
}

// Serialize background polls, ignore obsolete responses and keep the current view on a transient error.
function useQueue(url, poll) {
  const [state, set] = useState({ url, loading: true })
  const sequence = useRef(0)
  const loading = useRef(false)
  const reload = useCallback(
    async (quiet = false) => {
      if (quiet && (loading.current || document.hidden)) return
      const request = ++sequence.current
      loading.current = true
      if (!quiet) set((old) => ({ ...old, loading: true }))
      try {
        const data = await api(url)
        if (request === sequence.current) set({ url, data })
      } catch (e) {
        if (request === sequence.current) {
          set((old) => ({
            url,
            error: e.message,
            data: [401, 403, 404].includes(e.status) || old.url !== url ? null : old.data,
          }))
        }
      } finally {
        if (request === sequence.current) loading.current = false
      }
    },
    [url],
  )
  useEffect(() => {
    reload()
    return () => {
      sequence.current++
    }
  }, [reload])
  useEffect(() => {
    if (!poll) return
    const tick = () => reload(true)
    const timer = setInterval(tick, 8000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [poll, reload])
  return { ...(state.url === url ? state : { loading: true }), reload }
}

function Badge({ status }) {
  const [name, Icon] = states[status]
  return (
    <span className="ar-badge" data-status={status}>
      <Icon size={14} />
      {name}
    </span>
  )
}
function Simulation() {
  return (
    <div className="ar-simulation">
      <FlaskConical size={17} />
      <span>
        <b>Demo simulation.</b> No data leaves Heard Often and no provider charges apply.
      </span>
    </div>
  )
}
function ReportLink({ report, open, children }) {
  if (!report) return <span>Report unavailable</span>
  return (
    <button type="button" className="ar-open" onClick={() => open(report.id)}>
      {children || (
        <>
          <SourceIcon name={report.source} size={16} />
          {report.title || report.suggestedTitle || report.source}
        </>
      )}
      <ArrowUpRight size={15} />
    </button>
  )
}

function Draft({ draft, report, status }) {
  const review = status === 'review'
  return (
    <>
      <section>
        <h3>Original feedback{draft.language && ' · ' + draft.language}</h3>
        <p dir="auto" className="ar-quote">
          {report?.text || draft.quote}
        </p>
        {draft.quote && report?.text && report.text !== draft.quote && (
          <p className="ar-support">
            Supporting quote <q dir="auto">{draft.quote}</q>
          </p>
        )}
      </section>
      {draft.translation && (
        <section>
          <h3>English translation</h3>
          <p dir="auto" className="ar-quote">
            {draft.translation}
          </p>
        </section>
      )}
      <section>
        <h3>{review ? 'Review suggested labels' : 'Classification result'}</h3>
        <table className="ar-labels">
          <thead>
            <tr>
              <th scope="col">Field</th>
              <th scope="col">Current</th>
              <th scope="col">{review ? 'Suggested' : 'Result'}</th>
            </tr>
          </thead>
          <tbody>
            {['area', 'category', 'sentiment', 'urgency'].map((key) => (
              <tr key={key}>
                <th scope="row">{fields[key]}</th>
                <td>{report?.[key] || '—'}</td>
                <td>
                  <span className={report?.[key] !== draft[key] && review ? 'ar-different' : ''}>
                    {draft[key] || '—'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {review && (
          <p className="ar-support">
            Apply this draft to update eligible labels and translations. Values supplied by a person, a source
            or a routing rule stay in place.
          </p>
        )}
      </section>
    </>
  )
}

function Result({ data, reports, open }) {
  const evidence = (e) => (
    <div key={e.id} className="ar-evidence">
      <blockquote dir="auto">{e.quote}</blockquote>
      <ReportLink report={reports.get(e.id)} open={open}>
        Open report
      </ReportLink>
    </div>
  )
  return (
    <>
      {data.draft && (
        <Draft draft={data.draft} status={data.item.status} report={reports.get(data.item.ids[0])} />
      )}
      {data.groups?.length === 0 && <p>No groups had enough supporting evidence.</p>}
      {data.groups?.map((group, i) => (
        <section key={i}>
          <h3>{group.title}</h3>
          <p>{group.description}</p>
          {group.evidence.map(evidence)}
        </section>
      ))}
      {data.findings?.length === 0 && <p>No findings were supported by these excerpts.</p>}
      {data.findings?.map((f) => (
        <section key={f.id}>
          <h3>{f.finding}</h3>
          {evidence(f)}
        </section>
      ))}
    </>
  )
}

function Disclosure({ input, reasons }) {
  return (
    <section>
      <h3>Data to share</h3>
      <p>
        Check the exact request below. Masking can miss sensitive details. Dismiss this request if anything
        should stay in Heard Often.
      </p>
      {!!reasons?.length && <p className="ar-support">{reasons.join(' · ')}</p>}
      <div className="ar-payload">
        <b>Question or task</b>
        <p dir="auto">{input.question}</p>
        {input.excerpts.map((e) => (
          <div key={e.id}>
            <b>{e.id}</b>
            <p dir="auto">{e.text}</p>
          </div>
        ))}
      </div>
    </section>
  )
}

function RequestDetail({ id, reports, close, refreshList }) {
  const { admin, auth, members, openFeedback, refresh, toast } = useApp()
  const [action, setAction] = useState('')
  const [consent, setConsent] = useState(null)
  const [problem, setProblem] = useState('')
  const submitting = useRef(false)
  const { data, loading, error, reload } = useQueue(itemPath(id), !action)
  const item = data?.item
  const demo = !!auth.demo
  const approval = item?.status === 'approval'
  const mayApprove = admin && approval && !!data?.input?.excerpts?.length
  const mayApply = item?.status === 'review' && item.purpose === 'triage' && !!data.draft
  const mayRetry = admin && item?.status === 'failed'
  const mayDismiss = ['review', 'failed', 'pending'].includes(item?.status) || (admin && approval)
  const disabled = !!action || loading || !!error
  const signature = mayApprove ? JSON.stringify([item.version, item.provider, item.model, data.input]) : null
  const checked = !!signature && consent === signature
  const open = (reportId) => {
    if (submitting.current) return
    close()
    openFeedback(reportId)
  }
  async function submit(next) {
    if (submitting.current || disabled || (next === 'approve' && !checked)) return
    submitting.current = true
    setAction(next)
    setProblem('')
    setConsent(null)
    try {
      await api(itemPath(item.id), { version: item.version, action: next, confirmed: true })
      toast(messages[next])
      close()
      refreshList()
      refresh()
    } catch (e) {
      setProblem(e.message)
      await reload()
      refreshList()
      if ([401, 403, 409].includes(e.status)) refresh()
    } finally {
      submitting.current = false
      setAction('')
    }
  }
  return (
    <Modal
      drawer
      title={item ? purposes[item.purpose] : 'Request details'}
      className="ar-drawer"
      onClose={() => {
        if (!submitting.current) close()
      }}
    >
      <div className="detailbody">
        {demo && <Simulation />}
        {loading && !item && <p role="status">Loading request…</p>}
        <ErrorBox error={error} />
        {error && (
          <Btn kind="small" className="fit" icon={RefreshCw} onClick={() => reload()} busy={loading}>
            Refresh request
          </Btn>
        )}
        {item && (
          <>
            <div className="ar-state">
              <Badge status={item.status} />
              {item.confidence != null && <span>{item.confidence}% agreement with local checks</span>}
            </div>
            {item.reason && <p className="ar-note">{item.reason}</p>}
            <dl className="ar-meta">
              <dt>Provider</dt>
              <dd>
                {[providers[item.provider] || item.provider, item.model].filter(Boolean).join(' · ') ||
                  'Local'}
              </dd>
              <dt>Requested by</dt>
              <dd>{requester(item, members)}</dd>
              <dt>Source</dt>
              <dd>{item.source || 'Multiple sources'}</dd>
              <dt>Updated</dt>
              <dd>{timeLabel(item.updatedAt || item.createdAt)}</dd>
            </dl>
            {approval && !admin && (
              <div className="notice">An administrator needs to check this request before processing.</div>
            )}
            {admin && approval && data.input && <Disclosure input={data.input} reasons={data.reasons} />}
            {admin && approval && !mayApprove && (
              <p>There is no current preview to approve. Refresh this request to check its status.</p>
            )}
            {!approval && <Result data={data} reports={reports} open={open} />}
            {!!item.ids.length && (
              <section className="ar-reports">
                <h3>{item.ids.length === 1 ? 'Source report' : 'Source reports'}</h3>
                {item.ids.map((r, i) => (
                  <div key={r}>
                    {item.ids.length > 1 && <b>E{i + 1}</b>}
                    <ReportLink report={reports.get(r)} open={open} />
                  </div>
                ))}
              </section>
            )}
            {mayRetry && !demo && (
              <p className="ar-support">
                Retrying queues another attempt under the current policy. A provider may have already charged
                for the first attempt.
              </p>
            )}
            {mayApprove && (
              <label className="ar-approval">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => setConsent(e.target.checked ? signature : null)}
                  disabled={disabled}
                />
                <span>
                  {demo
                    ? 'I’ve checked the preview and approve this simulation.'
                    : 'I’ve checked the masked text and approve sharing it with this provider. Usage may incur charges.'}
                </span>
              </label>
            )}
          </>
        )}
      </div>
      {problem && <ErrorBox error={problem} />}
      <footer className="foot">
        {mayDismiss && (
          <Btn kind="text" busy={action === 'dismiss'} disabled={disabled} onClick={() => submit('dismiss')}>
            Dismiss
          </Btn>
        )}
        <div className="grow" />
        {mayApprove ? (
          <Btn
            kind="primary"
            icon={ShieldCheck}
            busy={action === 'approve'}
            disabled={disabled || !checked}
            onClick={() => submit('approve')}
          >
            Approve &amp; queue
          </Btn>
        ) : mayApply ? (
          <Btn
            kind="primary"
            icon={Check}
            busy={action === 'apply'}
            disabled={disabled}
            onClick={() => submit('apply')}
          >
            Apply draft
          </Btn>
        ) : mayRetry ? (
          <Btn
            kind="primary"
            icon={RotateCcw}
            busy={action === 'retry'}
            disabled={disabled}
            onClick={() => submit('retry')}
          >
            Retry
          </Btn>
        ) : (
          <Btn disabled={!!action} onClick={close}>
            Done
          </Btn>
        )}
      </footer>
    </Modal>
  )
}

function RequestRow({ item, report, actor, onOpen }) {
  const count = item.ids.length
  const title = item.status === 'approval' || count > 1 ? '' : report?.title || report?.suggestedTitle
  const source = item.source || report?.source
  return (
    <button className="ar-row" onClick={onOpen}>
      <span className="ar-origin">
        <SourceIcon name={source} size={22} />
      </span>
      <span className="ar-subject">
        <b>{title || purposes[item.purpose]}</b>
        <span>
          {[source, count > 1 && fmt(count) + ' reports', title && purposes[item.purpose], actor]
            .filter(Boolean)
            .join(' · ')}
        </span>
        {item.reason && <span>{item.reason}</span>}
      </span>
      <span className="ar-state">
        <Badge status={item.status} />
        {item.confidence != null && <span>{item.confidence}% agreement</span>}
      </span>
      <time title={timeLabel(item.updatedAt || item.createdAt)}>{ago(item.updatedAt || item.createdAt)}</time>
      <ChevronRight size={17} />
    </button>
  )
}
const shortcuts = { all: 'All requests', approval: 'Needs approval', review: 'Drafts', failed: 'Failed' }
export function AiReview() {
  const { edit, go } = useApp()
  if (!edit)
    return (
      <>
        <Header title="AI review" />
        <div className="panel">
          <Empty
            title="Editor access required"
            icon={ShieldCheck}
            action={<Btn onClick={() => go('feedback')}>Open feedback</Btn>}
          >
            Editors and administrators can review AI results.
          </Empty>
        </div>
      </>
    )
  return <Queue />
}
function Queue() {
  const { all, admin, auth, members, go, filters, setFilters } = useApp()
  const status = Object.hasOwn(states, filters.tab) ? filters.tab : 'all'
  const [chosen, select] = useState(null)
  const [offset, setOffset] = useState(0)
  useEffect(() => setOffset(0), [status])
  const { data, loading, error, reload } = useQueue(
    path + '?offset=' + offset + (status === 'all' ? '' : '&status=' + status),
    !chosen,
  )
  const reports = useMemo(() => new Map(all.map((f) => [f.id, f])), [all])
  const totals = data?.counts || {}
  const total = Object.keys(states).reduce((n, key) => n + (totals[key] || 0), 0)
  const shown = data?.items || []
  const matches = status === 'all' ? total : totals[status] || 0
  useEffect(() => {
    if (data && offset && offset >= matches) setOffset(Math.max(0, Math.ceil(matches / 25) - 1) * 25)
  }, [offset, matches, data])
  const filter = (value) => {
    setOffset(0)
    setFilters(value === 'all' ? {} : { tab: value })
  }
  return (
    <>
      <Header
        title="AI review"
        sub={
          admin
            ? 'Review sensitive requests and check drafts before they change a report.'
            : 'Check suggested labels and track your requests.'
        }
      >
        <Btn icon={RefreshCw} busy={loading} onClick={() => reload()}>
          Refresh
        </Btn>
        {admin && (
          <Btn icon={Settings2} onClick={() => go('automation')}>
            AI settings
          </Btn>
        )}
      </Header>
      <div className="ar-queue">
        {auth.demo && <Simulation />}
        <ErrorBox error={error} />
        <section className="panel" aria-label="AI requests">
          <div className="ar-filters">
            <div role="group" aria-label="Quick filters">
              {Object.entries(shortcuts).map(([key, label]) => (
                <button key={key} aria-pressed={status === key} onClick={() => filter(key)}>
                  {label} <span>{data ? fmt(key === 'all' ? total : totals[key] || 0) : '–'}</span>
                </button>
              ))}
            </div>
            <Select
              aria-label="Filter by status"
              value={status}
              options={[
                { value: 'all', label: 'All statuses' },
                ...Object.entries(states).map(([value, [name]]) => ({
                  value,
                  label: name + ' (' + fmt(totals[value] || 0) + ')',
                })),
              ]}
              onChange={(e) => filter(e.target.value)}
            />
          </div>
          {!data && loading && (
            <p className="ar-loading" role="status">
              Loading requests…
            </p>
          )}
          {data && !shown.length && (
            <Empty
              icon={status === 'all' ? Clock3 : CircleCheck}
              title={status === 'all' ? 'No AI requests yet' : 'Nothing in this view'}
              action={
                status !== 'all' ? (
                  <Btn onClick={() => filter('all')}>Show all requests</Btn>
                ) : admin ? (
                  <Btn icon={ArrowRight} onClick={() => go('automation')}>
                    Review policy
                  </Btn>
                ) : null
              }
            >
              {status !== 'all'
                ? 'New matches will appear here automatically.'
                : data.mode === 'local'
                  ? 'Local processing is active. It does not create external analysis requests.'
                  : 'Requests will appear here when an eligible report arrives or a teammate requests analysis.'}
            </Empty>
          )}
          {shown.map((item) => (
            <RequestRow
              key={item.id}
              item={item}
              actor={requester(item, members)}
              report={reports.get(item.ids[0])}
              onOpen={() => select(item.id)}
            />
          ))}
          {data && matches > 25 && (
            <div className="ar-more">
              <Btn kind="small" disabled={!offset} onClick={() => setOffset((n) => n - 25)}>
                Previous
              </Btn>
              <span aria-live="polite">
                {' '}
                {fmt(offset + 1)}–{fmt(offset + shown.length)} of {fmt(matches)}{' '}
              </span>
              <Btn
                kind="small"
                disabled={offset + shown.length >= matches}
                onClick={() => setOffset((n) => n + 25)}
              >
                Next
              </Btn>
            </div>
          )}
        </section>
        {data && (
          <div className="ar-summary">
            <span>{modes[data.mode]}</span>
            <span>
              {fmt(totals.pending || 0)} queued · {fmt(totals.processing || 0)} processing
            </span>
          </div>
        )}
      </div>
      {chosen && (
        <RequestDetail
          key={chosen}
          id={chosen}
          reports={reports}
          close={() => select(null)}
          refreshList={() => reload()}
        />
      )}
    </>
  )
}
