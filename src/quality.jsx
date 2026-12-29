import { useState, useEffect } from 'react'
import {
  AlertTriangle,
  CopyCheck,
  Archive,
  ArrowUpRight,
  Check,
  ChevronsRight,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react'
import { filterItems, personKey, owners } from '../shared/model.js'
import { repeatGroups, canConsolidate } from '../shared/repeats.js'
import {
  SourceIcon,
  Panel,
  Empty,
  Btn,
  Select,
  ErrorBox,
  ago,
  timeLabel,
  fmt,
  group,
  useJob,
  useApp,
  api,
} from './ui.jsx'
import './quality.css'

const percent = (n, total) => (total ? Math.round((100 * n) / total) + '%' : '—')
const metrics = [
  'No identity',
  'Missing company',
  'Missing segment',
  'Unassigned',
  'Unlinked comment',
  'Score only',
  'No source link',
]

function ComparePair({ pair, rows }) {
  const { original: a, repeat: b, reason } = pair
  const [swap, toggle] = useState(!canConsolidate(b) && canConsolidate(a))
  const { byId, openFeedback, edit, save } = useApp()
  const { busy, run, error } = useJob()
  const [primary, copy] = swap ? [b, a] : [a, b]
  const ref = (f) => ({ id: f.id, version: f.version })
  const decide = (decision) =>
    run(() =>
      save(
        '/repeats',
        { original: ref(primary), repeat: ref(copy), decision },
        decision === 'archive' ? 'Copy archived · restore from Feedback' : 'Reports will count separately',
      ),
    )
  return (
    <article className="qa-pair">
      <div className="qa-reason">{reason}</div>
      <blockquote>{a.text}</blockquote>
      <div className="qa-choice">
        {[a, b].map((f, i) => (
          <div key={f.id}>
            {edit && (
              <label>
                <input
                  type="radio"
                  name={'keep-' + a.id + b.id}
                  checked={primary === f}
                  onChange={() => toggle(!!i)}
                />{' '}
                Keep this report
              </label>
            )}
            <button onClick={() => openFeedback(f.id)}>
              <b>
                <SourceIcon name={f.source} size={16} />
                {f.source}
                <ArrowUpRight size={15} />
              </b>
              <span>{[f.person || f.email || 'Anonymous', f.company].filter(Boolean).join(' · ')}</span>
              <span>{timeLabel(f.createdAt)}</span>
              <span>
                {byId[f.themeId]?.title || 'No theme'}
                {f.followUp === 'Requested' ? ' · Follow-up requested' : ''}
              </span>
            </button>
          </div>
        ))}
      </div>
      {edit && (
        <>
          {!canConsolidate(copy) && <p>Keep rated responses, portal messages and open follow-ups active.</p>}
          <div className="qa-buttons">
            <Btn kind="small" onClick={() => decide('separate')} busy={busy} icon={Check}>
              Keep separate
            </Btn>
            <Btn
              kind="small"
              icon={Archive}
              disabled={!canConsolidate(copy)}
              busy={busy}
              onClick={() => decide('archive')}
            >
              Archive other copy
            </Btn>
          </div>
        </>
      )}
      <ErrorBox error={error} />
    </article>
  )
}
function Health() {
  const { go } = useApp()
  const [list, set] = useState(null)
  const [problem, warn] = useState('')
  useEffect(() => {
    let here = true
    function update() {
      api('/sources')
        .then((data) => {
          if (here) {
            set(data.connections)
            warn('')
          }
        })
        .catch((e) => {
          if (here) warn(e.message)
        })
    }
    update()
    const timer = setInterval(update, 30000)
    return () => {
      here = false
      clearInterval(timer)
    }
  }, [])
  return (
    <Panel
      title="Connection health"
      action={
        <Btn kind="text" onClick={() => go('integrations')}>
          Manage <ArrowUpRight />
        </Btn>
      }
    >
      <ErrorBox error={problem} />
      {!list && !problem && <p>Checking connections…</p>}
      {list?.map((c) => (
        <button key={c.id} className="qa-health" onClick={() => go('integrations')}>
          <SourceIcon name={c.provider} />
          <span>
            <b>{c.name}</b>
            <small>
              {c.error ||
                (!c.enabled
                  ? 'Paused'
                  : c.lastAt
                    ? 'Last attempt ' + ago(c.lastAt)
                    : 'Waiting for first report')}
            </small>
          </span>
          <b className={!c.enabled ? '' : c.error ? 'has-error' : 'enabled'}>
            {!c.enabled
              ? 'Paused'
              : c.error
                ? 'Check'
                : c.busy
                  ? 'Syncing'
                  : c.provider === 'api'
                    ? 'Listening'
                    : c.lastAt
                      ? 'Synced'
                      : 'Queued'}
          </b>
        </button>
      ))}
      {list?.length === 0 ? (
        <p>No live connections. Imports and manual entries still appear in coverage.</p>
      ) : (
        <p>Current connection status across the workspace. Filters apply to the reports below.</p>
      )}
    </Panel>
  )
}
export function Quality({ rows, settings }) {
  const { go, byId, user, edit } = useApp()
  const [limit, more] = useState(5)
  const pairs = repeatGroups(rows)
  const grouped = group(rows, 'source')
  const { tab, sort, breakdown, coverage, ...scope } = settings
  const drill = (patch) => go('feedback', { ...scope, ...patch })
  return (
    <div className="qa-grid">
      <Panel title="Missing context">
        <p>
          Check where reports are missing details before comparing groups. Anonymous feedback is still
          counted.
        </p>
        <div className="qa-list">
          {metrics.map((k) => {
            const n = filterItems(rows, { coverage: [k] }, byId, user.id).length
            return (
              <button key={k} disabled={!n} onClick={() => drill({ coverage: [k] })}>
                <span>{k}</span>
                <div>
                  <i style={{ width: (n * 100) / Math.max(1, rows.length) + '%' }} />
                </div>
                <b>{fmt(n)}</b>
                <small>{percent(n, rows.length)}</small>
                <ArrowUpRight size={15} />
              </button>
            )
          })}
        </div>
      </Panel>
      <Health />
      <Panel title="Coverage by source" className="qa-wide">
        <div className="qa-scroll">
          <table>
            <thead>
              <tr>
                {[
                  'Source',
                  'Reports',
                  'Identified',
                  'Company known',
                  'Theme linked',
                  'Reviewed',
                  'Last report',
                ].map((col) => (
                  <th scope="col" key={col}>
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {grouped.map(([source, items]) => (
                <tr key={source}>
                  <th scope="row">
                    <button onClick={() => drill({ source: [source], coverage })}>
                      <SourceIcon name={source} size={19} />
                      {source}
                    </button>
                  </th>
                  <td>{fmt(items.length)}</td>
                  {[personKey, (f) => f.company, (f) => f.themeId, (f) => f.reviewed].map((check, i) => (
                    <td key={i}>{percent(items.filter(check).length, items.length)}</td>
                  ))}
                  <td>{ago(items[0].createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          Percentages use reports in the selected period. A low percentage may reflect the channel’s design.
        </p>
      </Panel>
      <Panel title={'Possible repeated reports · ' + pairs.length} className="qa-wide">
        <p>
          Heard Often checks for matching words from the same customer or source link. An archived copy keeps its
          original details and can be restored. Different people can independently support the same theme.
        </p>
        {!pairs.length && <Empty title="No likely copies in this view" icon={CopyCheck} />}
        {pairs.slice(0, limit).map((pair) => (
          <ComparePair key={pair.original.id + pair.repeat.id} pair={pair} />
        ))}
        {pairs.length > limit && <Btn onClick={() => more(limit + 10)}>Show more</Btn>}
      </Panel>
    </div>
  )
}
