import { useEffect, useState } from 'react'
import {
  Activity,
  Bot,
  Check,
  ClipboardCheck,
  Gauge,
  HardDrive,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Zap,
} from 'lucide-react'
import {
  api,
  Btn,
  Empty,
  ErrorBox,
  Field,
  fmt,
  Header,
  Panel,
  Select,
  SourceIcon,
  TextSearch,
  timeLabel,
  useApp,
  useJob,
} from './ui.jsx'
import './ai-policy.css'

const modes = [
  ['local', 'Local only', HardDrive, 'Keep all analysis on this server. No reports go to a provider.'],
  ['automatic', 'Automatic AI', Zap, 'Send eligible, masked reports without waiting for an admin.'],
  [
    'restricted',
    'Restricted AI',
    ShieldCheck,
    'Hold sensitive requests for admin approval. Other eligible requests go through.',
  ],
]
const money = (cents) => (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })
const names = {
  'mini-codex': 'Mini · Codex',
  'mini-claude': 'Mini · Claude',
  openrouter: 'OpenRouter',
  simulator: 'Demo simulator',
}
const providerName = (id) => names[id] || id
const modeName = (mode) => modes.find(([id]) => mode === id)?.[1]
const providerKey = (p) => (p.provider ? p.provider + '/' + p.model : '')
const title = (label) =>
  String(label || '')
    .replace(/[_-]+/g, ' ')
    .replace(/^./, (c) => c.toUpperCase())
const cents = (dollars) => Math.round(Number(dollars) * 100)
const initial = (policy) => ({
  ...policy,
  masks: policy.masks.join('\n'),
  monthlyBudgetCents: (policy.monthlyBudgetCents / 100).toFixed(2),
  reserveCents: (policy.reserveCents / 100).toFixed(2),
})
const serialize = (form) => ({
  ...form,
  monthlyLimit: Number(form.monthlyLimit),
  monthlyBudgetCents: cents(form.monthlyBudgetCents),
  reserveCents: cents(form.reserveCents),
  threshold: Number(form.threshold),
  masks: form.masks
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean),
})

function Usage({ usage, simulation }) {
  const { month, calls, limit, spentCents, budgetCents } = usage
  const date = new Date(month + '-01T00:00:00Z').toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
  return (
    <div className="aip-usage">
      <div>
        <h2>
          <Gauge aria-hidden="true" size={19} /> {simulation ? 'Simulated usage' : 'Workspace usage'}
        </h2>
        <p>{date} · UTC</p>
      </div>
      {[
        ['Requests', calls, limit, fmt],
        ['Reserved', spentCents, budgetCents, money],
      ].map(([label, value, cap, format]) => (
        <div key={label} className="aip-meter">
          <div>
            <span>{label}</span>
            <span>
              <b>{format(value)}</b> / {format(cap)}
            </span>
          </div>
          <progress
            aria-label={label}
            aria-valuetext={format(value) + ' of ' + format(cap)}
            value={Math.min(value, cap)}
            max={cap}
          />
        </div>
      ))}
    </div>
  )
}

function ActivityLog({ activity }) {
  const { members } = useApp()
  const [search, find] = useState('')
  const [status, choose] = useState('')
  const [purpose, filter] = useState('')
  const actor = (id) =>
    id === 'automation' ? 'Automation' : members.find((m) => m.id === id)?.name || id || 'System'
  const options = (key) =>
    [...new Set(activity.map((row) => row[key]))]
      .filter(Boolean)
      .sort()
      .map((value) => ({ value, label: title(value) }))
  const rows = activity.filter(
    (item) =>
      (!status || item.status === status) &&
      (!purpose || item.purpose === purpose) &&
      [actor(item.actor), item.detail, providerName(item.provider), item.status, item.purpose]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  )
  return (
    <Panel className="aip-box" title="Recent activity">
      {!activity.length ? (
        <Empty icon={Activity} title="No activity yet">
          Policy changes and provider requests will appear here.
        </Empty>
      ) : (
        <>
          <div className="aip-filters">
            <TextSearch placeholder="Search activity" value={search} onChange={find} />
            <Select
              aria-label="Activity type"
              empty="All activities"
              options={options('purpose')}
              value={purpose}
              onChange={(e) => filter(e.target.value)}
            />
            <Select
              aria-label="Activity status"
              empty="All statuses"
              options={options('status')}
              value={status}
              onChange={(e) => choose(e.target.value)}
            />
          </div>
          <p className="aip-log-note" role="status">
            {fmt(rows.length)} of {fmt(activity.length)} recent events. Times are local. Amounts are
            reservations, not invoices.
          </p>
          {!rows.length && (
            <Empty
              title="No matching events"
              action={
                <Btn
                  onClick={() => {
                    find('')
                    filter('')
                    choose('')
                  }}
                >
                  Clear filters
                </Btn>
              }
            />
          )}
          <ul className="aip-log">
            {rows.map((item) => (
              <li key={item.id}>
                <div className="aip-event">
                  <div>
                    <b>{title(item.purpose)}</b>
                    <span className="aip-status" data-state={item.status}>
                      {title(item.status)}
                    </span>
                  </div>
                  {item.detail && <p>{item.detail}</p>}
                  <small>
                    {[
                      actor(item.actor),
                      providerName(item.provider),
                      item.count > 0 ? fmt(item.count) + (item.count === 1 ? ' report' : ' reports') : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </div>
                <div className="aip-event-meta">
                  <time dateTime={item.at}>{timeLabel(item.at)}</time>
                  {item.cents > 0 && <b>{money(item.cents)}</b>}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  )
}

function Modes({ mode, choose, available }) {
  return (
    <fieldset className="aip-modes" aria-label="Processing mode">
      {modes.map(([id, label, Icon, description]) => (
        <label key={id}>
          <span>
            <Icon aria-hidden="true" size={19} />
            <b>{label}</b>
            <input
              type="radio"
              name="mode"
              value={id}
              aria-label={label}
              checked={mode === id}
              disabled={!available && id !== 'local'}
              onChange={() => choose(id)}
            />
          </span>
          <span>{description}</span>
        </label>
      ))}
    </fieldset>
  )
}

function Sources({ list, selected, change, masks, setMasks }) {
  const [query, search] = useState('')
  const display = list.filter(({ label }) => label.toLowerCase().includes(query.trim().toLowerCase()))
  const missing = selected.filter((id) => !list.some((source) => source.id === id))
  return (
    <Panel className="aip-box" title="Approved sources" action={<small>{selected.length} selected</small>}>
      <p>Only these sources can use the provider. New connections stay local until you approve them.</p>
      {list.length > 8 && <TextSearch placeholder="Find a source" value={query} onChange={search} />}
      {missing.length > 0 && (
        <p className="aip-warning">
          {missing.length} selected sources are unavailable.{' '}
          <button type="button" onClick={() => change(selected.filter((id) => !missing.includes(id)))}>
            Remove from selection
          </button>
        </p>
      )}
      <div className="aip-sources" role="group" aria-label="Approved sources">
        {display.map(({ id, label }) => (
          <label key={id}>
            <input
              type="checkbox"
              checked={selected.includes(id)}
              onChange={(e) =>
                change(e.target.checked ? [...selected, id] : selected.filter((value) => value !== id))
              }
            />
            <SourceIcon name={label} size={17} />
            <span>{label}</span>
          </label>
        ))}
      </div>
      {!display.length && <p>{query ? 'No sources match your search.' : 'No sources available.'}</p>}
      <Field
        label="Extra phrases to mask"
        help="One phrase per line. Matching ignores case. Use up to 50 phrases of 160 characters each."
      >
        <textarea
          rows={3}
          name="masks"
          value={masks}
          onChange={(e) => setMasks(e.target.value)}
          placeholder="Project name or account code"
          spellCheck={false}
        />
      </Field>
    </Panel>
  )
}

function Limits({ draft, change }) {
  const policy = serialize(draft)
  const possible = policy.reserveCents > 0 ? Math.floor(policy.monthlyBudgetCents / policy.reserveCents) : 0
  return (
    <Panel title="Monthly limits" className="aip-box">
      <p>
        Requests stop when the next call would exceed either limit. Limits reset on the first day of each
        month at 00:00 UTC.
      </p>
      <div className="aip-fields">
        {[
          ['monthlyLimit', 'Monthly requests', 1, 100000],
          ['monthlyBudgetCents', 'Monthly budget (USD)', 0.01, 100000],
          ['reserveCents', 'Reserve per request (USD)', 0.01, 100000],
        ].map(([key, label, step, max]) => (
          <Field key={key} label={label}>
            <input
              type="number"
              required
              min={step}
              max={max}
              step={step}
              value={draft[key]}
              onChange={(e) => change({ [key]: e.target.value })}
            />
          </Field>
        ))}
      </div>
      {possible > 0 && policy.monthlyLimit > 0 && (
        <b className="aip-cap">Up to {fmt(Math.min(policy.monthlyLimit, possible))} requests per month</b>
      )}
      <p>
        Heard Often reserves the same amount for every attempt. Actual provider charges can differ. Set a spending
        cap with your provider too.
      </p>
    </Panel>
  )
}

function PolicyForm({ snapshot, reload, saving, error, submit }) {
  const { policy, providers, sources, usage } = snapshot
  const [draft, setDraft] = useState(null)
  const [confirmed, confirm] = useState(false)
  const form = draft || initial(policy)
  const value = serialize(form)
  const local = form.mode === 'local'
  const simulation = providers[0]?.provider === 'simulator'
  const legacy = !policy.version && policy.mode === 'restricted'
  const selected = providers.find((p) => providerKey(p) === providerKey(form))
  const stale = draft && policy.version !== draft.version
  const hasChanges =
    draft &&
    (local ? policy.mode !== 'local' : JSON.stringify(initial(value)) !== JSON.stringify(initial(policy)))
  const change = (patch) => {
    setDraft({ ...form, ...patch })
    confirm(false)
  }
  const chooseMode = (mode) => {
    const firstEnable = !draft && (legacy || policy.mode === 'local')
    change({
      mode,
      ...((firstEnable || form.mode === 'local') && mode !== 'local' && !selected && providers.length === 1
        ? providers[0]
        : {}),
      ...((firstEnable || (form.mode === 'local' && policy.mode === 'local')) && mode !== 'local'
        ? { autoTriage: true }
        : {}),
    })
  }
  const discard = () => {
    setDraft(null)
    confirm(false)
    reload()
  }
  const guard = stale
    ? 'Another admin changed this policy. Discard your edits to load the latest settings.'
    : local
      ? ''
      : !selected
        ? 'Choose an available provider and model.'
        : !form.sources.length
          ? 'Select at least one source to allow provider requests.'
          : form.sources.some((id) => !sources.some((s) => s.id === id))
            ? 'Remove unavailable sources before saving.'
            : value.masks.length > 50 || value.masks.some((s) => s.length > 160)
              ? 'Use up to 50 phrases with 160 characters each.'
              : value.reserveCents > value.monthlyBudgetCents
                ? 'The reserve per request cannot exceed the monthly budget.'
                : ''
  const authorized = local || confirmed
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        if (guard || !hasChanges || !authorized || saving) return
        const ok = await submit(
          local ? { ...policy, mode: 'local', autoTriage: false, allowEditors: false } : value,
          confirmed,
        )
        if (ok) {
          setDraft(null)
          confirm(false)
        }
      }}
    >
      <fieldset className="aip-form" disabled={saving} aria-label="Workspace AI policy">
        <Panel
          title="Processing mode"
          className="aip-box"
          action={
            <span className="aip-current">
              {legacy ? 'Active · Admin confirmation' : 'Active · ' + modeName(policy.mode)}
            </span>
          }
        >
          {simulation && (
            <div className="aip-sim">
              <Bot size={20} aria-hidden="true" />
              <p>
                <b>Demo simulator</b> · Try any policy with sample data. No external requests or charges.
              </p>
            </div>
          )}
          {legacy && (
            <p>
              Until you save a policy, only admins can use the provider. Each request needs confirmation.
              Automatic AI is the suggested starting point for ongoing triage.
            </p>
          )}
          <Modes mode={form.mode} choose={chooseMode} available={providers.length > 0} />
          {!providers.length && (
            <p>
              External modes are unavailable. Ask your server operator to configure a provider and restart
              Heard Often.
            </p>
          )}
          {local && (
            <p>
              Classification, matching, search and <a href="#/insights?tab=digest">weekly summaries</a> still
              work locally. No AI subscription is needed.
            </p>
          )}
          {!local && (
            <div className="aip-processing">
              <Field label="Provider and model">
                <Select
                  value={selected ? providerKey(selected) : ''}
                  empty="Choose a provider"
                  onChange={(e) =>
                    change(
                      providers.find((p) => providerKey(p) === e.target.value) || { provider: '', model: '' },
                    )
                  }
                  options={providers.map((p) => ({
                    value: providerKey(p),
                    label: providerName(p.provider) + ' · ' + p.model,
                  }))}
                />
              </Field>
              <label className="aip-check">
                <input
                  type="checkbox"
                  checked={form.allowEditors}
                  onChange={(e) => change({ allowEditors: e.target.checked })}
                />
                <span>
                  <b>Allow editors to request analysis</b>
                  <small>Admins already have access. Viewers can use local research.</small>
                </span>
              </label>
            </div>
          )}
        </Panel>
        {!local && (
          <>
            <div className="aip-columns">
              <Sources
                list={sources}
                selected={form.sources}
                change={(next) => change({ sources: next })}
                masks={form.masks}
                setMasks={(text) => change({ masks: text })}
              />
              <Panel title="New feedback" className="aip-box">
                <label className="aip-check">
                  <input
                    type="checkbox"
                    checked={form.autoTriage}
                    onChange={(e) => change({ autoTriage: e.target.checked })}
                  />
                  <span>
                    <b>Automatically triage new reports</b>
                    <small>
                      Process new, unreviewed written feedback from approved sources. Keep original text and
                      supplied labels.
                    </small>
                  </span>
                </label>
                {form.autoTriage ? (
                  <>
                    <Field label="Confidence threshold (%)">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="1"
                        required
                        value={form.threshold}
                        onChange={(e) => change({ threshold: e.target.value })}
                      />
                    </Field>
                    <p>
                      The score measures agreement with local checks. It is not a probability. Safe, verified
                      labels and translations that meet the threshold can be applied automatically. Other
                      drafts go to <a href="#/ai-review">AI review</a>.
                    </p>
                  </>
                ) : (
                  <p>
                    Only requests initiated by authorized teammates use this provider. New feedback still gets
                    local labels.
                  </p>
                )}
                <p>
                  <a href="#/routing">Routing rules</a> assign product areas and owners.
                </p>
              </Panel>
            </div>
            <Limits draft={form} change={change} />
            {value.monthlyLimit <= usage.calls ||
            value.monthlyBudgetCents < usage.spentCents + value.reserveCents ? (
              <p className="aip-warning">These limits leave no room for another request this month.</p>
            ) : null}
          </>
        )}
        {(hasChanges || !local || error) && (
          <div className="panel aip-apply">
            {!local && (
              <>
                <p>
                  <b>
                    {form.mode === 'restricted'
                      ? 'Sensitive requests need admin approval.'
                      : 'Eligible reports go through without admin review.'}
                  </b>{' '}
                  Heard Often masks known names, contact details and your chosen phrases. It can miss sensitive
                  information.
                  {form.mode === 'restricted' && ' A match on your phrases also triggers review.'}
                </p>
                <label className="aip-check">
                  <input
                    type="checkbox"
                    required
                    checked={confirmed}
                    onChange={(e) => confirm(e.target.checked)}
                    disabled={!hasChanges || !!guard}
                  />
                  <span>
                    <b>I approve this policy for the workspace.</b>{' '}
                    {simulation
                      ? 'Use simulated requests only.'
                      : 'The provider may receive customer data and charge for use.'}
                    {form.autoTriage &&
                      (form.mode === 'restricted'
                        ? ' Eligible new reports are sent automatically unless flagged for administrator review.'
                        : ' Eligible new reports are sent automatically, including masked reports flagged as sensitive.')}
                  </span>
                </label>
              </>
            )}
            {local && (
              <p>
                Saving local only stops new requests to the provider. Previous requests cannot be recalled.
              </p>
            )}
            {hasChanges && policy.version > 0 && (
              <p className="aip-warning">
                Saving a new policy closes outstanding requests and unapplied drafts. Existing feedback stays intact.
              </p>
            )}
            {guard && (
              <p role="status" className="aip-warning">
                {guard}
              </p>
            )}
            <ErrorBox error={error} />
            <div className="aip-actions">
              <Btn disabled={!draft} onClick={discard}>
                Discard changes
              </Btn>
              <Btn
                busy={saving}
                type="submit"
                kind="primary"
                icon={Check}
                disabled={!hasChanges || !authorized || !!guard}
              >
                Save policy
              </Btn>
            </div>
          </div>
        )}
      </fieldset>
    </form>
  )
}

export function AiPolicy() {
  const { admin, user, save, go, refresh } = useApp()
  const [data, set] = useState(null)
  const [log, show] = useState(false)
  const { run, busy, error, setError } = useJob()
  const load = () =>
    run(async () => {
      set(await api('/ai/policy'))
    })
  useEffect(() => {
    if (admin) load()
  }, [admin, user.id])
  const submit = (policy, confirmed) =>
    run(async () => {
      const next = await save('/ai/policy', { policy, confirmed }, 'AI policy saved', 'PUT')
      set(next)
      return true
    })
  const rehearsal = () =>
    run(async () => {
      await api('/ai/examples', { version: data.policy.version })
      await refresh()
      go('ai-review')
    })
  return (
    <>
      <Header
        title="AI policy"
        sub="Choose which reports can leave the workspace and when a person needs to review them."
      >
        {admin && (
          <Btn icon={RefreshCw} onClick={load} disabled={busy}>
            Refresh
          </Btn>
        )}
        <Btn icon={ClipboardCheck} onClick={() => go('ai-review')}>
          Review queue
        </Btn>
      </Header>
      {!admin ? (
        <Empty icon={ShieldCheck} title="Administrator access required">
          Only admins can view the workspace policy and activity log.
        </Empty>
      ) : !data ? (
        error ? (
          <ErrorBox error={error} />
        ) : (
          <p role="status">Loading policy…</p>
        )
      ) : (
        <div className="aip">
          <div className="tabs" role="group" aria-label="AI policy views">
            {[
              [false, 'Settings', Settings2],
              [true, 'Activity log', Activity],
            ].map(([active, label, Icon]) => (
              <button
                type="button"
                key={label}
                className={active === log ? 'active' : ''}
                aria-pressed={active === log}
                onClick={() => {
                  show(active)
                  setError('')
                  if (active) load()
                }}
              >
                <Icon size={16} aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
          <Usage usage={data.usage} simulation={data.providers[0]?.provider === 'simulator'} />
          {log && (
            <>
              <ErrorBox error={error} />
              <ActivityLog activity={data.activity} />
            </>
          )}
          <div hidden={log}>
            {data.providers[0]?.provider === 'simulator' &&
              data.policy.autoTriage &&
              data.policy.sources.includes('manual') && (
                <div className="panel aip-trial">
                  <div>
                    <b>Test the saved policy</b>
                    <p>
                      Add a mobile crash report and a payroll request with a fictional email. Compare their
                      outcomes in AI review.
                    </p>
                  </div>
                  <Btn kind="primary" disabled={busy} onClick={rehearsal}>
                    Add two sample reports
                  </Btn>
                </div>
              )}
            <PolicyForm snapshot={data} reload={load} saving={busy} error={error} submit={submit} />
          </div>
        </div>
      )}
    </>
  )
}
