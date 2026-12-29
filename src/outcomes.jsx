import { useState } from 'react'
import { ArrowUpRight, CalendarCheck2, CalendarDays, Check, Pencil, Target } from 'lucide-react'
import {
  useApp,
  useJob,
  Btn,
  Empty,
  Field,
  ThemeIcon,
  Select,
  ErrorBox,
  dateLabel,
  fmt,
  Status,
} from './ui.jsx'
import { dayKey, filterItems } from '../shared/model.js'
import { launchWindows, outcome, indexThemes } from '../shared/outcomes.js'
import './outcomes.css'

const short = (iso) => dateLabel(iso + 'T12:00:00')
const periodLabel = (p) =>
  p.days.length === 1 ? short(p.days[0]) : short(p.days[0]) + ' – ' + short(p.days.at(-1))
function Window({ span, set }) {
  return (
    <Select
      aria-label="Comparison window"
      value={span}
      options={launchWindows.map((n) => ({ value: n, label: n + ' days each side' }))}
      onChange={(e) => set(+e.target.value)}
    />
  )
}
function Rate({ result }) {
  const { difference, small } = result
  if (small) return <span className="outcome-small">Small sample</span>
  return (
    <span className={'outcome-delta ' + (difference > 0 ? 'worse' : difference < 0 ? 'better' : '')}>
      {difference > 0 ? '+' : ''}
      {difference} pts
    </span>
  )
}
function Result({ result, theme }) {
  const { go } = useApp()
  const { before, after, n, span } = result
  if (!n)
    return (
      <div className="notice">
        There’s no full day after this release yet. Check back after the next complete day.
      </div>
    )
  const open = (side, patch = {}) => go('feedback', { themeId: [theme.id], date: side.days, ...patch })
  return (
    <>
      <div className="outcome-sub">
        <b>
          {n} of {span} complete days each side
        </b>
        <p>The launch day and today are excluded. Counts use all active reports linked to this theme.</p>
      </div>
      <div className="outcome-columns">
        <div className="outcome-row labels">
          <span>Compare</span>
          {[before, after].map((p, i) => (
            <span key={i}>
              <b>{i === 0 ? 'Before' : 'After'}</b>
              <small>{periodLabel(p)}</small>
            </span>
          ))}
        </div>
        {[
          ['Reports', 'total', {}],
          ['Customers', 'customers', { identity: ['Customers'] }],
          ['High or critical', 'urgent', { urgency: ['High', 'Critical'] }],
          ['Negative', 'negative', { sentiment: ['Negative'] }],
          ['Negative share', 'rate', { sentiment: ['Negative'] }],
        ].map(([label, k, patch]) => (
          <div className="outcome-row" key={k}>
            <span>{label}</span>
            {[before, after].map((p, i) => (
              <button disabled={!p[k]} key={i} onClick={() => open(p, patch)}>
                {p[k] == null ? '—' : fmt(p[k]) + (k === 'rate' ? '%' : '')}{' '}
                {!!p[k] && <ArrowUpRight size={13} />}
              </button>
            ))}
          </div>
        ))}
      </div>
      <p className="outcome-explain">
        {result.small ? (
          'Fewer than five reports in at least one period. The sample is too small for a reliable comparison.'
        ) : (
          <>
            Change in negative share <Rate result={result} />. Other changes in customer mix or source
            coverage can affect the result.
          </>
        )}
      </p>
    </>
  )
}

function FeedbackChecks({ rows }) {
  const { go } = useApp()
  const checks = rows.filter((f) => f.portalCheck && !f.archived)
  if (!checks.length) return null
  const count = (key) => checks.filter((f) => f.portalCheck === key).length
  return (
    <section className="notice">
      <b>Latest customer confirmations</b>
      <p>
        {count('Confirmed fixed')} confirmed fixed · {count('Still affected')} still affected ·{' '}
        {count('Awaiting confirmation')} awaiting confirmation
      </p>
      <p>Across linked private receipts, independent of release dates.</p>
      <Btn kind="small" onClick={() => go('collect', { tab: 'private' })}>
        View conversations
      </Btn>
    </section>
  )
}
export function ThemeOutcome({ theme, rows }) {
  const { edit, save, go } = useApp()
  const [span, setSpan] = useState(14)
  const [editing, setEdit] = useState(false)
  const [initial, pin] = useState(null)
  const { busy, error, run } = useJob()
  const data = outcome(theme, rows, span)
  return (
    <section className="outcome-detail">
      <FeedbackChecks rows={rows} />
      <div className="row spread">
        <h3>Release outcome</h3>
        {edit && !editing && (
          <Btn
            kind="small"
            icon={Pencil}
            onClick={() => {
              pin(theme)
              setEdit(true)
            }}
          >
            {data ? 'Edit release' : 'Set release date'}
          </Btn>
        )}
      </div>
      {editing ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const patch = Object.fromEntries(new FormData(e.currentTarget))
            run(async () => {
              await save(
                '/themes/' + theme.id,
                { ...patch, version: initial.version },
                'Release details saved',
                'PATCH',
              )
              setEdit(false)
            })
          }}
        >
          <Field
            label="Release date"
            help="The release date is internal. Editing it won’t change the theme status or post an update."
          >
            <input
              type="date"
              name="releaseDate"
              min="1900-01-01"
              max={dayKey(Date.now())}
              required
              defaultValue={initial.releaseDate || dayKey(Date.now())}
            />
          </Field>
          <Field label="Expected outcome">
            <textarea
              name="outcomeGoal"
              maxLength={1500}
              rows={3}
              defaultValue={initial.outcomeGoal || ''}
              placeholder="What change should customers notice?"
            />
          </Field>
          <ErrorBox error={error} />
          <div className="row">
            <Btn type="submit" busy={busy} kind="primary" icon={Check}>
              Save release
            </Btn>
            <Btn onClick={() => setEdit(false)}>Cancel</Btn>
          </div>
        </form>
      ) : data ? (
        <>
          {theme.outcomeGoal && (
            <div className="notice">
              <b>Expected outcome</b>
              <p>{theme.outcomeGoal}</p>
            </div>
          )}
          <div className="outcome-bar">
            <span>
              <CalendarCheck2 size={16} />
              {dateLabel(data.launch + 'T12:00:00', true)}
            </span>
            <Window span={span} set={setSpan} />
          </div>
          <Result result={data} theme={theme} />
          {data.follow > 0 && (
            <Btn
              className="fit"
              onClick={() => go('feedback', { themeId: [theme.id], followUp: ['Requested'] })}
            >
              Open {fmt(data.follow)} follow-ups <ArrowUpRight />
            </Btn>
          )}
        </>
      ) : (
        <p>
          Set a release date to compare feedback before and after a change. Marking this theme Shipped will
          record the release automatically.
        </p>
      )}
    </section>
  )
}

export function Outcomes() {
  const { themes, feedback, go } = useApp()
  const [span, set] = useState(14)
  const index = indexThemes(feedback)
  const releases = themes
    .filter((t) => t.releaseDate)
    .sort((a, b) => b.releaseDate.localeCompare(a.releaseDate))
  return (
    <>
      <div className="outcome-bar">
        <h2>After release</h2>
        <Window span={span} set={set} />
      </div>
      <p className="note">
        Each comparison uses the same number of full days before and after release, up to the selected window.
        The launch day and today are excluded. Changes alone don’t establish cause.
      </p>
      {!releases.length ? (
        <Empty
          icon={Target}
          title="No release dates recorded"
          action={<Btn onClick={() => go('themes')}>View themes</Btn>}
        >
          Mark a theme Shipped or add a date in its Outcome tab.
        </Empty>
      ) : (
        <div className="release-grid">
          {releases.map((t) => {
            const result = outcome(t, index.get(t.id) || [], span)
            const { before, after, n } = result
            return (
              <button
                className="panel release-card"
                key={t.id}
                onClick={() => go('themes', { tab: 'outcome' }, ['themes', t.id])}
              >
                <div className="row">
                  <ThemeIcon theme={t} size={30} />
                  <h3>{t.title}</h3>
                  <ArrowUpRight size={18} />
                </div>
                <div className="release-mid">
                  <span>{dateLabel(t.releaseDate + 'T12:00:00', true)}</span>
                  <Status value={t.status} />
                </div>
                {t.outcomeGoal && <p>{t.outcomeGoal}</p>}
                {n > 0 ? (
                  <div className="release-stats">
                    <span>
                      Reports{' '}
                      <b>
                        {before.total} → {after.total}
                      </b>
                    </span>
                    <span>
                      High or critical{' '}
                      <b>
                        {before.urgent} → {after.urgent}
                      </b>
                    </span>
                    <span>
                      Negative share{' '}
                      <b>
                        {before.rate == null ? '—' : before.rate + '%'} →{' '}
                        {after.rate == null ? '—' : after.rate + '%'}
                      </b>
                    </span>
                  </div>
                ) : (
                  <p>Waiting for a complete day after release.</p>
                )}
                <div className="release-bottom">
                  <span>
                    {n} of {span} days each side
                  </span>
                  {n > 0 && <Rate result={result} />}
                </div>
              </button>
            )
          })}
        </div>
      )}
    </>
  )
}
