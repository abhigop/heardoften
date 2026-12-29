import { useState } from 'react'
import { ArrowUpRight, Calculator, ChartNoAxesCombined, Check, UsersRound, X } from 'lucide-react'
import {
  useApp,
  Btn,
  CopyButton,
  IconBtn,
  Select,
  Field,
  Modal,
  ErrorBox,
  Status,
  ThemeIcon,
  fmt,
  useJob,
  dateLabel,
  Empty,
} from './ui.jsx'
import { levels, estimateProblem, rice, planStats } from '../shared/planning.js'
import { indexThemes } from '../shared/outcomes.js'
import './planning.css'
const score = (value) =>
  value == null ? '—' : value < 0.1 ? '<0.1' : Number(value.toFixed(1)).toLocaleString('en-US')
function Estimator({ theme: t, people, reports, close }) {
  const { edit, save, byId } = useApp()
  const { busy, error, run } = useJob()
  const [values, set] = useState(
    () => t.estimate || { reach: '', confidence: 80, impact: 1, effort: '', assumptions: '' },
  )
  const change = (k, v) => set({ ...values, [k]: v })
  const props = (k) => ({
    value: values[k],
    disabled: !edit,
    onChange: (e) => change(k, e.target.value === '' ? '' : Number(e.target.value)),
  })
  const problem = estimateProblem(values)
  const stale = t.version !== byId[t.id]?.version
  return (
    <Modal title="Quarterly estimate" onClose={close} wide>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          run(async () => {
            await save(
              '/themes/' + t.id + '/estimate',
              { version: t.version, estimate: values },
              'Planning estimate saved',
            )
            close()
          })
        }}
      >
        <div className="formbody">
          <div className="themename">
            <ThemeIcon theme={t} />
            <div>
              <h3>{t.title}</h3>
              <p>
                {fmt(reports)} reports from {fmt(people)} identified customers in this view
              </p>
            </div>
          </div>
          <div className="formgrid">
            <Field
              label="Quarterly reach"
              help="How many people would benefit in a quarter? Use product data to estimate reach."
            >
              <input
                type="number"
                min="1"
                max="1000000000"
                required
                placeholder="People per quarter"
                data-focus
                {...props('reach')}
              />
            </Field>
            <Field
              label="Impact per person"
              help="How much would this help one person achieve the intended outcome?"
            >
              <Select options={levels} {...props('impact')} />
            </Field>
            <Field
              label="Confidence (%)"
              help="How certain are you about the estimates? 50% is tentative, 80% is well supported."
            >
              <input type="number" min="1" max="100" required {...props('confidence')} />
            </Field>
            <Field
              label="Effort (person-months)"
              help="Include research, design, implementation and testing across the team."
            >
              <input
                type="number"
                min="0.1"
                max="10000"
                step="0.1"
                placeholder="e.g. 2.5"
                required
                {...props('effort')}
              />
            </Field>
          </div>
          <Field label="Evidence & assumptions">
            <textarea
              disabled={!edit}
              maxLength={1200}
              rows={3}
              value={values.assumptions}
              onChange={(e) => change('assumptions', e.target.value)}
              placeholder="Where do these numbers come from? Which customer outcome matters?"
            />
          </Field>
          <div className="rice-preview">
            <Calculator size={20} />
            <div>
              <b>RICE score · {score(rice(values))}</b>
              <p>
                {problem
                  ? 'Reach × impact × confidence ÷ effort'
                  : fmt(values.reach) +
                    ' × ' +
                    values.impact +
                    ' × ' +
                    values.confidence +
                    '% ÷ ' +
                    values.effort}
              </p>
            </div>
          </div>
          {t.estimate && (
            <p>
              Last saved by {t.estimate.by} · {dateLabel(t.estimate.at, true)}
            </p>
          )}
          <ErrorBox
            error={stale ? 'This theme changed. Reopen the estimate to see the latest version.' : error}
          />
        </div>
        <footer className="foot">
          <Btn onClick={close}>{edit ? 'Cancel' : 'Close'}</Btn>
          {edit && (
            <Btn type="submit" disabled={!!problem || stale} kind="primary" busy={busy} icon={Check}>
              Save estimate
            </Btn>
          )}
        </footer>
      </form>
    </Modal>
  )
}
export function Planning({ matches }) {
  const { filters, setFilters, accounts, byId, edit, openTheme, feedback } = useApp()
  const [current, review] = useState(null)
  const capacity = Number(filters.capacity)
  const valid = Number.isFinite(capacity) && capacity > 0 && capacity <= 10000
  const selected = [
    ...new Set(
      (filters.plan || '').split(',').filter((id) => id && Object.hasOwn(byId, id) && !byId[id].mergedInto),
    ),
  ].slice(0, 12)
  const saved = selected.map((id) => byId[id])
  const choose = (plan) => setFilters({ ...filters, plan: plan.join(',') })
  const toggle = (id) => choose(selected.includes(id) ? selected.filter((k) => k !== id) : [...selected, id])
  const visible = matches.filter((m) => filters.status?.length || !['Closed', 'Shipped'].includes(m.t.status))
  const sorted = [...visible].sort(
    (a, b) => (rice(b.t.estimate) ?? -1) - (rice(a.t.estimate) ?? -1) || b.people - a.people,
  )
  const best = rice(sorted[0]?.t.estimate) || 1
  const totals = planStats(saved, indexThemes(feedback), accounts)
  const used = totals.effort,
    delta = Math.round((capacity - used) * 10) / 10
  const link =
    location.origin +
    '/#/themes?layout=plan&plan=' +
    encodeURIComponent(selected.join(',')) +
    (valid ? '&capacity=' + capacity : '')
  const brief = [
    'Quarterly shortlist',
    ...saved.map(
      (t) =>
        '- ' +
        t.title +
        ' · ' +
        (t.estimate
          ? 'RICE ' + score(rice(t.estimate)) + ' · ' + t.estimate.effort + ' person-months'
          : 'Unestimated'),
    ),
    'Known effort ' +
      fmt(used) +
      ' person-months' +
      (valid ? ' of ' + fmt(capacity) : '') +
      '. ' +
      totals.unknown +
      ' unestimated themes.',
    'All-time evidence · ' +
      totals.reports +
      ' reports, ' +
      totals.people +
      ' identified customers, ' +
      totals.impact.companies +
      ' companies. Each counted once.',
    link,
  ].join('\n')
  return (
    <>
      <section className="panel plan-cap">
        <div className="plan-head">
          <div>
            <h2>Quarterly shortlist</h2>
            <p>Choose up to 12 themes to compare effort and overlapping customer evidence.</p>
          </div>
          <Field label="Capacity (person-months)">
            <input
              type="number"
              min=".1"
              max="10000"
              step=".1"
              placeholder="Optional"
              value={filters.capacity || ''}
              onChange={(e) => setFilters({ ...filters, capacity: e.target.value })}
            />
          </Field>
        </div>
        <div className="plan-totals">
          <div className={valid && delta < 0 ? 'over' : ''}>
            <b>
              {fmt(used)}
              {valid ? ' / ' + fmt(capacity) : ''}
            </b>
            <span>
              {valid
                ? fmt(Math.abs(delta)) + (delta < 0 ? ' over capacity' : ' remaining')
                : 'Known person-months'}
            </span>
          </div>
          <div>
            <b>{fmt(totals.reports)}</b>
            <span>Unique reports</span>
          </div>
          <div>
            <b>{fmt(totals.people)}</b>
            <span>Identified customers</span>
          </div>
          <div>
            <b>{fmt(totals.impact.companies)}</b>
            <span>Companies</span>
          </div>
          {totals.impact.valued > 0 && (
            <div title={totals.impact.detail}>
              <b>{totals.impact.label}</b>
              <span>ARR represented</span>
            </div>
          )}
        </div>
        {valid && (
          <div className={'plan-meter' + (delta < 0 ? ' over' : '')}>
            <i style={{ width: Math.min(100, (used * 100) / capacity) + '%' }} />
          </div>
        )}
        {!!selected.length && (
          <>
            <div className="plan-picks">
              {saved.map((t) => (
                <button key={t.id} onClick={() => toggle(t.id)} aria-label={'Remove ' + t.title}>
                  {t.title}
                  <X size={13} />
                </button>
              ))}
            </div>
            {totals.unknown > 0 && (
              <p className="plan-warn">
                {totals.unknown} selected without an effort estimate. Check these before committing capacity.
              </p>
            )}
            <div className="plan-share">
              <p>
                All-time totals across the shortlist. Counts combine overlapping evidence. Filters only affect
                the rows below.
              </p>
              <CopyButton kind="small" value={brief}>
                Copy shortlist
              </CopyButton>
            </div>
          </>
        )}
      </section>
      <div className="plan-intro">
        <ChartNoAxesCombined size={21} />
        <div>
          <h3>Ranked by RICE</h3>
          <p>
            Quarterly reach × impact × confidence ÷ effort. Estimates are shared with your team. Selecting
            themes leaves priorities unchanged.{' '}
            {filters.status?.length ? '' : 'Shipped and closed themes are hidden.'}
          </p>
        </div>
      </div>
      {sorted.length ? (
        <div className="panel plan-table">
          <div className="plan-row plan-labels">
            {['', 'Theme & evidence', 'Reach', 'Impact', 'Confidence', 'Effort', 'RICE', ''].map(
              (label, i) => (
                <span key={i}>{label}</span>
              ),
            )}
          </div>
          {sorted.map((m) => {
            const { t, people, rows } = m
            const e = t.estimate,
              value = rice(e)
            const included = selected.includes(t.id)
            return (
              <div className={'plan-row' + (included ? ' chosen' : '')} key={t.id}>
                <input
                  type="checkbox"
                  aria-label={'Shortlist ' + t.title}
                  checked={included}
                  disabled={!included && selected.length >= 12}
                  onChange={() => toggle(t.id)}
                />
                <button className="plan-theme" onClick={() => openTheme(t.id)}>
                  <ThemeIcon theme={t} size={28} />
                  <div>
                    <b>{t.title}</b>
                    <small>
                      <UsersRound size={12} />
                      {fmt(people)} customers · {fmt(rows.length)} reports
                    </small>
                  </div>
                </button>
                {e ? (
                  <>
                    <span data-title="Reach">{fmt(e.reach)}</span>
                    <span data-title="Impact">{e.impact}×</span>
                    <span data-title="Confidence">{e.confidence}%</span>
                    <span data-title="Effort" title={e.effort + ' person-months'}>
                      {e.effort} mo
                    </span>
                    <span className="plan-score" data-title="RICE">
                      <b>{score(value)}</b>
                      <i style={{ width: Math.max(2, (100 * value) / best) + '%' }} />
                    </span>
                  </>
                ) : (
                  <p>Estimate needed</p>
                )}
                {(edit || e) && (
                  <Btn kind="small" onClick={() => review({ theme: t, reports: rows.length, people })}>
                    {e ? (edit ? 'Edit' : 'View') : 'Estimate'}
                  </Btn>
                )}
              </div>
            )
          })}
        </div>
      ) : (
        <Empty icon={Calculator} title="No active themes in this view">
          Change your filters or create a theme to plan the quarter.
        </Empty>
      )}
      {current && <Estimator {...current} close={() => review(null)} />}
    </>
  )
}
