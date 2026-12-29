import { useMemo, useState } from 'react'
import {
  Building2,
  Plus,
  Pencil,
  Upload,
  FileDown,
  ArrowUpRight,
  ExternalLink,
  CalendarDays,
  Check,
  SlidersHorizontal,
  ChevronDown,
  X,
  MessagesSquare,
  Wallet,
} from 'lucide-react'
import {
  Btn,
  IconBtn,
  CopyButton,
  Empty,
  ErrorBox,
  Field,
  Avatar,
  Select,
  Modal,
  Menu,
  Option,
  ThemeIcon,
  SourceIcon,
  Sentiment,
  sentimentColors,
  useApp,
  useJob,
  formData,
  fmt,
  ago,
  memberOptions,
  dateLabel,
  timeLabel,
} from './ui.jsx'
import {
  accountImpact,
  accountIndex,
  accountKey,
  currencies,
  formatARR,
  groupCompanies,
  planAccountImport,
  readAccountCsv,
  renewalDays,
} from '../shared/accounts.js'
import { fields, filterItems, keyText, totalPeople } from '../shared/model.js'
import './accounts.css'

const dueSoon = (days) => days != null && days >= 0 && days <= 30
const requested = (f) => f.followUp === 'Requested'
const ownerName = (members, id) => members.find((m) => m.id === id)?.name || 'Unassigned'
const calendar = (date) => (date ? dateLabel(date + 'T12:00:00', true) : '—')
function Renewal({ date }) {
  const days = renewalDays(date)
  if (days == null) return '—'
  return (
    <span className="co-renewal">
      <time dateTime={date} aria-label={'Renewal ' + calendar(date)}>
        {calendar(date)}
      </time>
      {dueSoon(days) && (
        <small>
          <CalendarDays size={12} /> {days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : 'In ' + days + ' days'}
        </small>
      )}
      {days < 0 && <small>Past date</small>}
    </span>
  )
}

function SentimentMix({ items }) {
  if (!items.length) return null
  const mix = Object.entries(sentimentColors)
    .map(([name, color]) => ({
      name,
      color,
      count: items.filter((f) => f.sentiment === name).length,
    }))
    .filter((s) => s.count)
  const label = mix.map((s) => s.count + ' ' + s.name.toLowerCase()).join(' · ')
  return (
    <span className="co-mix" role="img" aria-label={label} title={label}>
      {mix.map((s) => (
        <i key={s.name} style={{ flex: s.count, background: s.color }} />
      ))}
    </span>
  )
}

function ProfileForm({ profile, initialName, onClose, onSaved }) {
  const { accounts, members, feedback, save } = useApp()
  const { busy, error, run } = useJob()
  const [name, setName] = useState(initialName || '')
  const [currency, setCurrency] = useState(profile?.currency || 'USD')
  const [arr, setArr] = useState(profile?.arr ?? '')
  const [aliases, setAliases] = useState(profile?.aliases || [])
  const [pending, setPending] = useState('')
  const [keepName, setKeepName] = useState(true)
  const changedName = !!initialName && accountKey(name) !== accountKey(initialName)
  const changedUnit = !!profile && profile.arr != null && currency !== profile.currency
  const proposed = aliases.concat(
    pending.trim() ? [pending.trim()] : [],
    changedName && keepName ? [initialName] : [],
  )
  const keys = new Set([name, ...proposed].map(accountKey).filter(Boolean))
  const available = useMemo(
    () => groupCompanies(feedback, accounts).filter((g) => !g.profile),
    [feedback, accounts],
  )
  const matches = feedback.filter((f) => keys.has(accountKey(f.company)))
  const owners = memberOptions(members)
  if (profile?.ownerId && !owners.some((o) => o.value === profile.ownerId))
    owners.push({ value: profile.ownerId, label: ownerName(members, profile.ownerId) + ' (inactive)' })
  const addAlias = () => {
    const value = pending.trim()
    if (value && ![name, ...aliases].some((n) => accountKey(n) === accountKey(value)))
      setAliases([...aliases, value])
    setPending('')
  }
  function submit(e) {
    e.preventDefault()
    const data = { ...formData(e), name, aliases: proposed, currency, arr: arr === '' ? null : arr }
    run(async () => {
      const result = profile
        ? await save(
            '/accounts/' + profile.id,
            { ...data, version: profile.version },
            'Company updated',
            'PATCH',
          )
        : await save('/accounts', data, 'Company added')
      onSaved(result)
    })
  }
  return (
    <Modal title={profile ? 'Edit company' : 'Add company'} onClose={onClose} wide>
      <form onSubmit={submit}>
        <div className="formbody">
          <Field label="Company name">
            <input
              data-focus
              required
              maxLength={300}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Company or account name"
            />
          </Field>
          {changedName && (
            <label className="checkrow">
              <input type="checkbox" checked={keepName} onChange={(e) => setKeepName(e.target.checked)} />
              Keep “{initialName}” as an alias
            </label>
          )}
          <div className="formgrid">
            <Field label="Annual recurring revenue">
              <input
                inputMode="decimal"
                value={arr}
                required={changedUnit}
                onChange={(e) => setArr(e.target.value)}
                placeholder="Leave blank if unknown"
              />
            </Field>
            <Field label="Currency">
              <Select
                options={currencies}
                aria-label="Currency"
                value={currency}
                onChange={(e) => {
                  setCurrency(e.target.value)
                  if (profile?.arr != null) setArr(e.target.value === profile.currency ? profile.arr : '')
                }}
              />
            </Field>
            {changedUnit && (
              <div className="notice full">
                Enter the annual amount in {currency}. Heard Often does not convert currencies.
              </div>
            )}
            <Field label="Renewal date">
              <input type="date" name="renewal" defaultValue={profile?.renewal || ''} />
            </Field>
            <Field label="Account owner">
              <Select
                options={owners}
                aria-label="Account owner"
                empty="Unassigned"
                name="ownerId"
                defaultValue={profile?.ownerId || ''}
              />
            </Field>
            <Field wide label="CRM link">
              <input
                type="url"
                name="crmUrl"
                maxLength={2048}
                defaultValue={profile?.crmUrl || ''}
                placeholder="https://…"
              />
            </Field>
          </div>
          <div className="co-aliases">
            <div className="row">
              <Field label="Company aliases">
                <input
                  value={pending}
                  maxLength={300}
                  list="co-choices"
                  placeholder="Add another name used in feedback"
                  onChange={(e) => setPending(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      addAlias()
                    }
                  }}
                />
                <datalist id="co-choices">
                  {available
                    .filter((g) => !keys.has(g.key))
                    .map((g) => (
                      <option key={g.key} value={g.name} />
                    ))}
                </datalist>
              </Field>
              <Btn onClick={addAlias} disabled={!pending.trim()} icon={Plus}>
                Add alias
              </Btn>
            </div>
            {!!aliases.length && (
              <div className="co-chips">
                {aliases.map((v) => (
                  <span key={v}>
                    {v}
                    <IconBtn
                      icon={X}
                      label={'Remove alias ' + v}
                      onClick={() => setAliases(aliases.filter((n) => n !== v))}
                    />
                  </span>
                ))}
              </div>
            )}
            <p className="muted">
              {fmt(matches.length)} matching reports. Names and aliases group feedback across tools without
              changing the original text.
            </p>
          </div>
          <ErrorBox error={error} />
        </div>
        <footer className="foot">
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn type="submit" kind="primary" icon={Check} busy={busy}>
            {profile ? 'Save changes' : 'Add company'}
          </Btn>
        </footer>
      </form>
    </Modal>
  )
}

function previewValues(entry, members) {
  const { before, fields: next, changes } = entry
  const values = []
  const show = (name, format) => {
    const current = format(next) || '—'
    if (!before && current === '—') return
    values.push(
      <div key={name}>
        <b>{name}</b> {before && <>{format(before) || '—'} → </>}
        {current}
      </div>,
    )
  }
  if (changes.includes('arr') || changes.includes('currency'))
    show('ARR', (p) => formatARR(p.arr, p.currency))
  if (changes.includes('renewal')) show('Renewal', (p) => calendar(p.renewal))
  if (changes.includes('ownerId')) show('Owner', (p) => p.ownerId && ownerName(members, p.ownerId))
  if (changes.includes('aliases')) show('Aliases', (p) => p.aliases.join(', '))
  if (changes.includes('crmUrl')) show('CRM', (p) => p.crmUrl)
  return values
}

function ImportCompanies({ onClose }) {
  const { save, accounts, members } = useApp()
  const { busy, error, run, setError } = useJob()
  const [file, setFile] = useState(null)
  const [draft, setDraft] = useState(null)
  const [limit, limitTo] = useState(20)
  function preview(next) {
    setDraft(null)
    setFile(next)
    setError('')
    limitTo(20)
    if (!next) return
    run(async () => {
      if (next.size > 3000000) throw Error('Choose a CSV file under 3 MB.')
      const { rows, ignored } = readAccountCsv(await next.text())
      const plan = planAccountImport(rows, accounts, members)
      if (new Blob([JSON.stringify({ rows, expected: plan.expected })]).size > 3000000)
        throw Error('Import a smaller batch of companies.')
      setDraft({ rows, ignored, ...plan })
    })
  }
  function submit() {
    run(async () => {
      const { created, updated } = await save(
        '/accounts/import',
        { rows: draft.rows, expected: draft.expected },
        'Companies imported · ' + draft.created + ' added, ' + draft.updated + ' updated',
      )
      if (created + updated > 0) onClose()
    })
  }
  const changed = draft ? draft.created + draft.updated : 0
  return (
    <Modal title="Import companies" wide onClose={onClose}>
      <div className="formbody">
        <p>
          Match up to 500 companies by name or alias. Filled cells update matching profiles. Blank cells keep
          the current values. Imported aliases are added to existing ones.
        </p>
        <div className="co-template">
          <a
            download="heardoften-companies.csv"
            href="data:text/csv;charset=utf-8,company%2Caliases%2Carr%2Ccurrency%2CrenewalDate%2CownerEmail%2CcrmUrl%0D%0A"
          >
            <FileDown size={15} />
            Download CSV template
          </a>
          <p className="muted">
            Include a currency such as USD or INR with new ARR values. Use YYYY-MM-DD dates and a teammate’s
            email. Separate aliases with a vertical bar ( | ).
          </p>
        </div>
        <Field label="Company CSV file">
          <input
            disabled={busy}
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => preview(e.target.files[0])}
          />
        </Field>
        {draft && (
          <>
            {!!draft.ignored.length && <p className="notice">Ignored columns · {draft.ignored.join(', ')}</p>}
            <p role="status">
              <b>{draft.created} new</b> · {draft.updated} to update · {draft.unchanged} unchanged
            </p>
            <div className="co-preview">
              {draft.entries.slice(0, limit).map((entry, i) => (
                <div key={entry.fields.name}>
                  <div className="row">
                    <b className="grow">{entry.fields.name}</b>
                    <span>{{ create: 'New', update: 'Update', keep: 'No change' }[entry.action]}</span>
                  </div>
                  {entry.fields.name !== draft.rows[i].name && <div>Matched “{draft.rows[i].name}”</div>}
                  {previewValues(entry, members)}
                </div>
              ))}
              {draft.entries.length > limit && (
                <Btn kind="text" onClick={() => limitTo(limit + 50)}>
                  Show more companies
                </Btn>
              )}
            </div>
          </>
        )}
        <ErrorBox error={error} />
        {file && error && (
          <Btn disabled={busy} onClick={() => preview(file)}>
            Refresh preview
          </Btn>
        )}
      </div>
      <footer className="foot">
        <Btn onClick={onClose}>Cancel</Btn>
        <Btn kind="primary" busy={busy} disabled={!!error || !changed} onClick={submit}>
          Import {changed || ''} {changed === 1 ? 'company' : 'companies'}
        </Btn>
      </footer>
    </Modal>
  )
}

function CompanyDetail({ group, onClose, onEdit, open }) {
  const { name, items, profile } = group
  const { members, edit, byId } = useApp()
  const [limit, more] = useState(10)
  const [showAllThemes, expand] = useState(false)
  const [tab, filter] = useState('Feedback')
  const requests = items.filter(requested)
  const sections = {
    Feedback: items,
    'Follow-up': requests,
    Negative: items.filter((f) => f.sentiment === 'Negative'),
  }
  const reports = sections[tab]
  const related = new Map()
  for (const f of items) {
    for (const id of new Set([f.themeId, ...(f.otherThemes || [])])) {
      if (id && byId[id] && !byId[id].mergedInto) related.set(id, (related.get(id) || 0) + 1)
    }
  }
  const customers = totalPeople(items)
  return (
    <Modal
      drawer
      title="Company"
      onClose={onClose}
      extra={
        edit && (
          <Btn kind="small" icon={profile ? Pencil : Plus} onClick={onEdit}>
            {profile ? 'Edit company' : 'Add profile'}
          </Btn>
        )
      }
    >
      <div className="detailbody co-drawer">
        <div className="identity">
          <Avatar name={name} size={42} />
          <div className="grow">
            <h2>{name}</h2>
            <p>
              {[
                items[0]?.segment,
                customers + (customers === 1 ? ' customer' : ' customers'),
                items.length + (items.length === 1 ? ' report' : ' reports'),
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
        </div>
        {profile ? (
          <>
            <dl className="co-summary">
              <div>
                <dt>Annual recurring revenue</dt>
                <dd>{formatARR(profile.arr, profile.currency)}</dd>
              </div>
              <div>
                <dt>Renewal date</dt>
                <dd>
                  <Renewal date={profile.renewal} />
                </dd>
              </div>
              <div>
                <dt>Account owner</dt>
                <dd>{ownerName(members, profile.ownerId)}</dd>
              </div>
              <div>
                <dt>Company aliases</dt>
                <dd>{profile.aliases.join(', ') || '—'}</dd>
              </div>
            </dl>
            <div className="row co-share">
              <CopyButton
                kind="small"
                value={
                  location.origin +
                  location.pathname +
                  '#/customers?tab=companies&accountId=' +
                  encodeURIComponent(profile.id)
                }
              >
                Copy team link
              </CopyButton>
              {profile.crmUrl && (
                <a href={profile.crmUrl} rel="noopener noreferrer" target="_blank">
                  Open in CRM <ExternalLink size={14} />
                </a>
              )}
              {profile.sample && <span className="muted">Sample company</span>}
            </div>
          </>
        ) : (
          edit && (
            <p className="notice">
              Add a company profile to track annual revenue, upcoming renewals and account ownership.
            </p>
          )
        )}
        {!!related.size && (
          <div className="co-themes">
            <h3>Related themes</h3>
            {[...related]
              .sort((a, b) => b[1] - a[1])
              .slice(0, showAllThemes ? related.size : 3)
              .map(([id, n]) => (
                <div className="linked" key={id}>
                  <button onClick={() => open('themes', id)}>
                    <ThemeIcon theme={byId[id]} />
                    <b className="grow">{byId[id].title}</b>
                    {n}
                    <ArrowUpRight size={15} />
                  </button>
                </div>
              ))}
            {related.size > 3 && (
              <Btn kind="text" aria-expanded={showAllThemes} onClick={() => expand(!showAllThemes)}>
                {showAllThemes ? 'Show fewer themes' : 'Show all ' + related.size + ' themes'}
              </Btn>
            )}
          </div>
        )}
        <div>
          <div className="tabs">
            {Object.entries(sections).map(([name, rows]) => (
              <button
                key={name}
                aria-pressed={tab === name}
                className={tab === name ? 'active' : ''}
                onClick={() => filter(name)}
              >
                {name} ({rows.length})
              </button>
            ))}
          </div>
          <div className="evidence">
            {reports.slice(0, limit).map((f) => (
              <button key={f.id} onClick={() => open('feedback', f.id)}>
                <span className="row">
                  <SourceIcon name={f.source} size={17} />
                  <b className="grow">{f.person || f.email || 'Anonymous'}</b>
                  <span>{f.source}</span>
                  <time title={timeLabel(f.createdAt)}>{ago(f.createdAt)}</time>
                </span>
                <p>{f.text}</p>
                <span className="row">
                  <Sentiment value={f.sentiment} />
                  <span>{f.category}</span>
                  {requested(f) && <span>Follow-up requested</span>}
                </span>
              </button>
            ))}
            {!reports.length && (
              <Empty
                icon={MessagesSquare}
                title={tab === 'Follow-up' ? 'No follow-up requested' : 'No matching feedback'}
              />
            )}
            {reports.length > limit && (
              <Btn kind="text" onClick={() => more(limit + 15)}>
                Show more reports ({reports.length - limit})
              </Btn>
            )}
          </div>
        </div>
      </div>
    </Modal>
  )
}

function groupSearch(groups, query, members, byId, userId) {
  const terms = keyText(query).split(' ').filter(Boolean)
  if (!terms.length) return groups
  return groups.flatMap((g) => {
    const names = keyText(
      [
        g.name,
        ...(g.profile?.aliases || []),
        g.profile?.ownerId && ownerName(members, g.profile.ownerId),
      ].join(' '),
    )
    const q = terms.filter((word) => !names.includes(word)).join(' ')
    if (!q) return [g]
    const items = filterItems(g.items, { q }, byId, userId)
    return items.length ? [{ ...g, items }] : []
  })
}
function sortCompanies(a, b, order) {
  if (order === 'name') return a.name.localeCompare(b.name)
  if (order === 'negative' && a.negative !== b.negative) return b.negative - a.negative
  if (order === 'renewal') {
    const deadline = (g) =>
      g.profile?.renewal && renewalDays(g.profile.renewal) >= 0 ? g.profile.renewal : '9999-12-31'
    const diff = deadline(a).localeCompare(deadline(b))
    if (diff) return diff
  }
  if (order === 'latest') {
    const diff = (b.items[0]?.createdAt || '').localeCompare(a.items[0]?.createdAt || '')
    if (diff) return diff
  }
  if (order.startsWith('arr-')) {
    const amount = (g) => (g.profile?.currency === order.slice(4) ? (g.profile.arr ?? -1) : -1)
    const diff = amount(b) - amount(a)
    if (diff) return diff
  }
  return b.items.length - a.items.length || a.name.localeCompare(b.name)
}

export function Companies({ rows, query = '' }) {
  const { accounts = [], members, user, edit, filters, setFilters, byId, go } = useApp()
  const [scope, setScope] = useState('all')
  const [order, setOrder] = useState('volume')
  const [editing, setEditing] = useState(null)
  const [upload, setUpload] = useState(false)
  const [localKey, pick] = useState('')
  const [limit, more] = useState(40)
  const hasFilter = Object.keys(filters).some(
    (key) => Object.hasOwn(fields, key) && key !== 'q' && filters[key],
  )
  const index = useMemo(() => accountIndex(accounts), [accounts])
  const base = groupCompanies(rows, index, !hasFilter)
  const matched = groupSearch(base, query, members, byId, user.id).map((g) => ({
    ...g,
    negative: g.items.filter((f) => f.sentiment === 'Negative').length,
  }))
  const scopes = [
    ['all', 'All companies', () => true],
    ['mine', 'My companies', (g) => g.profile?.ownerId === user.id],
    ['soon', 'Renewing in 30 days', (g) => dueSoon(renewalDays(g.profile?.renewal))],
    ['follow', 'Follow-up requested', (g) => g.items.some(requested)],
    ['missing', 'Missing ARR', (g) => g.profile?.arr == null],
  ]
  const selectedScope = scopes.find(([key]) => key === scope)
  const currenciesInUse = [...new Set(accounts.filter((p) => p.arr != null).map((p) => p.currency))].sort()
  const sorts = [
    { value: 'volume', label: 'Most feedback' },
    { value: 'negative', label: 'Most negatives' },
    { value: 'name', label: 'Company name' },
    { value: 'latest', label: 'Last heard' },
    { value: 'renewal', label: 'Next renewal' },
    ...currenciesInUse.map((currency) => ({ value: 'arr-' + currency, label: 'Highest ARR · ' + currency })),
  ]
  const list = matched.filter(selectedScope[2]).sort((a, b) => sortCompanies(a, b, order))
  const impact = accountImpact(
    list.flatMap((g) => g.items),
    index,
  )
  const selected = matched.find((g) =>
    filters.accountId ? g.profile?.id === filters.accountId : g.key === localKey,
  )
  const linked = filters.accountId && accounts.find((a) => a.id === filters.accountId)
  const group = selected || (linked && { profile: linked, name: linked.name, items: [] })
  const close = () => {
    pick('')
    if (filters.accountId) setFilters({ ...filters, accountId: '' })
  }
  const focus = (account) => {
    pick('')
    setEditing(null)
    setFilters({ ...filters, tab: 'companies', accountId: account.id })
  }
  return (
    <section className="companies" aria-label="Company profiles">
      <div className="co-bar">
        <div className="co-impact" title={impact.detail}>
          <span>
            <Wallet size={18} />
          </span>
          <div>
            <b>
              {impact.label} <span>ARR represented</span>
            </b>
            <p>
              {impact.companies
                ? impact.companies +
                  (impact.companies === 1 ? ' reporting company' : ' reporting companies') +
                  ' · ' +
                  impact.valued +
                  ' with ARR'
                : 'Link feedback to companies to see annual revenue'}
            </p>
          </div>
        </div>
        <div className="actions">
          <Menu
            trigger={(props) => (
              <Btn kind="small" icon={SlidersHorizontal} {...props}>
                {selectedScope[1]}
                <ChevronDown size={14} />
              </Btn>
            )}
            align="start"
          >
            {scopes.map(([key, label, test]) => (
              <Option
                key={key}
                active={scope === key}
                onClick={() => {
                  setScope(key)
                  more(40)
                }}
              >
                {label} · {matched.filter(test).length}
              </Option>
            ))}
          </Menu>
          <Select
            aria-label="Sort companies"
            options={sorts}
            value={order}
            onChange={(e) => setOrder(e.target.value)}
          />
          {edit && (
            <>
              <Btn kind="small" icon={Upload} onClick={() => setUpload(true)}>
                Import companies
              </Btn>
              <Btn kind="small primary" icon={Plus} onClick={() => setEditing({})}>
                Add company
              </Btn>
            </>
          )}
        </div>
      </div>
      {list.length ? (
        <div className="panel datatable">
          <div className="co-row heading" aria-hidden="true">
            <span>Company</span>
            <span>Feedback</span>
            <span title="Annual recurring revenue">ARR</span>
            <span>Renewal</span>
            <span>Owner</span>
          </div>
          {list.slice(0, limit).map((g) => {
            const { name, profile, items } = g
            const owner = ownerName(members, profile?.ownerId)
            const n = totalPeople(items)
            const follow = items.filter(requested).length
            return (
              <button className="co-row" key={g.key} onClick={() => (profile ? focus(profile) : pick(g.key))}>
                <div className="themename">
                  <Avatar name={name} size={34} />
                  <div>
                    <b>{name}</b>
                    <p>
                      {[items[0]?.segment, n + (n === 1 ? ' customer' : ' customers')]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                </div>
                <span className="co-count">
                  {fmt(items.length)}
                  <span className="co-report-label">{items.length === 1 ? ' report' : ' reports'}</span>
                  <SentimentMix items={items} />
                  {!!follow && (
                    <small>
                      {follow} follow-up{follow > 1 ? 's' : ''}
                    </small>
                  )}
                </span>
                <span className="co-arr" title={formatARR(profile?.arr, profile?.currency)}>
                  <span>ARR </span>
                  {formatARR(profile?.arr, profile?.currency, true)}
                </span>
                <span className="co-date" title="Renewal date">
                  <Renewal date={profile?.renewal} />
                </span>
                <span className="co-owner">
                  {profile?.ownerId && <Avatar name={owner} size={24} />}
                  <span>{owner}</span>
                </span>
              </button>
            )
          })}
        </div>
      ) : (
        <Empty
          title="No matching companies"
          icon={Building2}
          action={scope !== 'all' && <Btn onClick={() => setScope('all')}>All companies</Btn>}
        >
          Companies appear here when feedback includes a company name or a teammate creates a profile.
        </Empty>
      )}
      {list.length > limit && (
        <div className="pagination">
          <Btn onClick={() => more(limit + 40)}>Load more companies</Btn>
        </div>
      )}
      {editing ? (
        <ProfileForm {...editing} onClose={() => setEditing(null)} onSaved={focus} />
      ) : group ? (
        <CompanyDetail
          key={group.key || group.name}
          group={group}
          onClose={close}
          onEdit={() => setEditing({ profile: group.profile, initialName: group.name })}
          open={(page, id) => {
            pick('')
            go('customers', { ...filters, accountId: '' }, [page, id])
          }}
        />
      ) : (
        filters.accountId && (
          <Modal title="Company" onClose={close}>
            <Empty title="Company not found" icon={Building2} />
          </Modal>
        )
      )}
      {upload && <ImportCompanies onClose={() => setUpload(false)} />}
    </section>
  )
}
