import { sheetFields, parseColumns } from '../shared/sheets.js'
import { useState, useEffect } from 'react'
import {
  Upload,
  AudioLines,
  RefreshCw,
  ExternalLink,
  KeyRound,
  Check,
  UserPlus,
  LockKeyhole,
  LogOut,
  Pause,
  Play,
  ArrowRight,
  Copy,
  History,
} from 'lucide-react'
import {
  Logo,
  Header,
  Panel,
  Btn,
  Avatar,
  SourceIcon,
  Field,
  Select,
  Modal,
  ErrorBox,
  Empty,
  TextSearch,
  CopyButton,
  formData,
  timeLabel,
  ago,
  useJob,
  useApp,
  api,
} from './ui.jsx'
import { SignalArt } from './dashboard.jsx'
import { Destinations } from './delivery.jsx'
import { Mapping, webhook } from './mapping.jsx'
const roles = [
  { value: 'viewer', label: 'Viewer' },
  { value: 'editor', label: 'Editor' },
  { value: 'admin', label: 'Admin' },
]
export function ResetPassword({ token }) {
  const { run, error, busy, setError } = useJob()
  const [finished, done] = useState(false)
  const leave = () => location.replace('/#/overview')
  return (
    <main className="loginpage">
      <div>
        <Logo />
        <form
          className="panel"
          onSubmit={(e) => {
            e.preventDefault()
            const { password, confirm } = formData(e)
            if (confirm !== password) return setError('The passwords don’t match.')
            run(async () => {
              await api('/auth/reset', { token, password })
              done(true)
            })
          }}
        >
          <h1>{finished ? 'Password updated' : 'Choose a new password'}</h1>
          {finished ? (
            <>
              <p>Your previous sessions are signed out. Use the new password to sign in.</p>
              <Btn kind="primary" onClick={leave}>
                Go to sign in
              </Btn>
            </>
          ) : (
            <>
              <p>Use at least 12 characters. Saving will sign you out on every device.</p>
              <Field label="New password">
                <input
                  type="password"
                  name="password"
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={256}
                  required
                />
              </Field>
              <Field label="Repeat password">
                <input
                  type="password"
                  name="confirm"
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={256}
                  required
                />
              </Field>
              <ErrorBox error={error} />
              <Btn kind="primary" type="submit" busy={busy}>
                Save password
              </Btn>
              <Btn kind="text" onClick={leave}>
                Back to workspace
              </Btn>
            </>
          )}
        </form>
      </div>
    </main>
  )
}
export function Login({ auth, token, session }) {
  const { run, error, busy } = useJob()
  const [invite, set] = useState(null)
  const setup = auth.needsSetup
  useEffect(() => {
    if (token) run(async () => set(await api('/auth/invite-info', { token })))
  }, [token])
  const signIn = (path, body) =>
    run(async () => {
      const result = await api('/auth/' + path, body)
      if (token || setup || !location.hash) history.replaceState(null, '', '/#/overview')
      session(result)
    })
  return (
    <main className="loginpage entry-page">
      <div className="entry-layout">
        <section className="entry-cover">
          <Logo />
          <SignalArt />
          <div>
            <h2>
              {setup
                ? 'Your team’s feedback workspace.'
                : token
                  ? 'Work together on customer feedback.'
                  : 'Welcome back.'}
            </h2>
            <p>
              {setup
                ? 'Start with a private workspace. Connect your first source and invite teammates once you’re inside.'
                : token
                  ? 'Use your own account to review customer reports and follow the themes that matter to you.'
                  : 'Pick up your reviews, check customer follow-ups and see what’s changed.'}
            </p>
          </div>
          <small>
            <LockKeyhole size={15} />
            {auth.demo ? 'Local demo with sample data' : 'Private team workspace'}
          </small>
        </section>
        <form
          className="panel"
          onSubmit={(e) => {
            e.preventDefault()
            signIn(token ? 'accept' : setup ? 'setup' : 'login', { ...formData(e), token })
          }}
        >
          <h1>
            {token
              ? 'Join ' + (invite?.workspaceName || 'workspace')
              : setup
                ? 'Create your workspace'
                : 'Sign in'}
          </h1>
          {invite && (
            <p>
              Invited as {invite.email} · {invite.role}
            </p>
          )}
          {setup && (
            <>
              <Field
                label="Setup token"
                help="On the server, open data/team/setup-token.txt or use your configured setup token."
              >
                <input required type="password" name="setupToken" autoComplete="off" />
              </Field>
              <Field label="Workspace name">
                <input name="workspaceName" required placeholder="Your company" />
              </Field>
            </>
          )}
          {(token || setup) && (
            <Field label="Full name">
              <input name="name" required autoComplete="name" />
            </Field>
          )}
          {!token && (
            <Field label="Email">
              <input name="email" type="email" required autoComplete="username" />
            </Field>
          )}
          <Field label="Password" help={token || setup ? 'Use at least 12 characters.' : ''}>
            <input
              type="password"
              name="password"
              autoComplete={setup || token ? 'new-password' : 'current-password'}
              required
              minLength={setup || token ? 12 : 1}
              maxLength={256}
            />
          </Field>
          <ErrorBox error={error} />
          <Btn kind="primary" type="submit" busy={busy} disabled={!!token && !invite}>
            {setup ? 'Create workspace' : token ? 'Accept invitation' : 'Sign in'}
          </Btn>
          {token && (
            <Btn
              kind="text"
              onClick={() => {
                location.hash = '/overview'
              }}
            >
              Back to workspace
            </Btn>
          )}
          {!token && !auth.demo && !setup && (
            <details>
              <summary>Forgot your password?</summary>
              <p className="note">
                Ask the person who runs this server for a private recovery link. It lasts 30 minutes.
              </p>
            </details>
          )}
          {!token && auth.demo && (
            <>
              <h3>Use a demo account</h3>
              {auth.demoUsers.map((u) => (
                <Btn key={u.id} onClick={() => signIn('demo', { id: u.id })}>
                  <Avatar name={u.name} size={24} />
                  {u.name}
                  <span className="grow" />
                  {u.role}
                </Btn>
              ))}
            </>
          )}
        </form>
      </div>
    </main>
  )
}
export function Account({ onClose }) {
  const { auth, user, session, go, toast } = useApp()
  const { run, busy, error } = useJob()
  const demoAccount = auth.demoUsers.some((u) => u.id === user.id)
  const sign = (path, data = {}) =>
    run(async () => {
      const result = await api('/auth/' + path, data)
      onClose()
      session(result)
    })
  return (
    <Modal title="Your account" onClose={onClose}>
      <div className="formbody">
        <div className="identity">
          <Avatar name={user.name} size={40} />
          <div>
            <h3>{user.name}</h3>
            <p>
              {user.email} · {user.role}
            </p>
          </div>
        </div>
        {auth.demo && (
          <>
            <div className="notice">
              Local demo · {auth.workspace.name}. Use the private team server for company data.
            </div>
            <h3>Switch demo account</h3>
            <div className="stack">
              {auth.demoUsers.map((u) => (
                <Btn
                  key={u.id}
                  disabled={user.id === u.id || busy}
                  onClick={() => sign('demo', { id: u.id })}
                >
                  <Avatar name={u.name} size={26} />
                  {u.name}
                  <span className="grow" />
                  {u.role}
                  {user.id === u.id && <Check />}
                </Btn>
              ))}
            </div>
          </>
        )}
        {!demoAccount && (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const data = formData(e)
              run(async () => {
                await api('/auth/password', data)
                toast('Password changed')
                onClose()
              })
            }}
          >
            <h3>Change password</h3>
            <Field label="Current password">
              <input type="password" name="currentPassword" required autoComplete="current-password" />
            </Field>
            <Field label="New password" help="At least 12 characters">
              <input
                type="password"
                name="newPassword"
                required
                autoComplete="new-password"
                minLength={12}
                maxLength={256}
              />
            </Field>
            <Btn type="submit" busy={busy} icon={LockKeyhole}>
              Change password
            </Btn>
          </form>
        )}
        <ErrorBox error={error} />
      </div>
      <footer className="foot">
        <Btn icon={LogOut} onClick={() => sign('logout')}>
          Sign out
        </Btn>
        <div className="grow" />
        <Btn onClick={onClose}>Done</Btn>
      </footer>
    </Modal>
  )
}
function Invite({ onClose, load }) {
  const { busy, error, run } = useJob()
  const [link, set] = useState('')
  return (
    <Modal title="Invite a teammate" onClose={onClose}>
      {link ? (
        <>
          <div className="formbody">
            <p>
              Share this private link with your teammate. It works once and expires in 72 hours. No email was
              sent.
            </p>
            <textarea
              aria-label="Invitation link"
              rows={3}
              readOnly
              value={link}
              onFocus={(e) => e.target.select()}
            />
            <CopyButton value={link}>Copy invitation link</CopyButton>
          </div>
          <footer className="foot">
            <Btn onClick={onClose}>Done</Btn>
          </footer>
        </>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const data = formData(e)
            run(async () => {
              const { path } = await api('/auth/invites', data)
              set(location.origin + '/' + path)
              load()
            })
          }}
        >
          <div className="formbody">
            <Field label="Email">
              <input type="email" name="email" data-focus required placeholder="teammate@company.com" />
            </Field>
            <Field label="Role">
              <Select name="role" options={roles} defaultValue="editor" />
            </Field>
            <p>
              All roles can see customer details. Editors can change feedback and themes. Admins can also
              manage sources and people.
            </p>
            <ErrorBox error={error} />
          </div>
          <footer className="foot">
            <Btn onClick={onClose}>Cancel</Btn>
            <Btn type="submit" kind="primary" busy={busy}>
              Create invite link
            </Btn>
          </footer>
        </form>
      )}
    </Modal>
  )
}
export function Team() {
  const { auth, user, admin, members, save, refresh, show } = useApp()
  const { run, error, busy } = useJob()
  const [invites, set] = useState([]),
    [open, toggle] = useState(false)
  const load = () => api('/auth/members').then((r) => set(r.invites))
  useEffect(() => {
    run(load)
  }, [])
  const change = (id, patch) =>
    run(async () => {
      await save('/auth/members/' + id, patch, 'Team access updated', 'PATCH')
      await load()
    })
  return (
    <>
      <Header title="Team" sub={auth.workspace.name + (auth.demo ? ' · Demo workspace' : '')}>
        {admin && (
          <Btn kind="primary" icon={UserPlus} onClick={() => toggle(true)}>
            Invite teammate
          </Btn>
        )}
      </Header>
      <ErrorBox error={error} />
      <Panel title="Workspace members" className="memberpanel">
        {members.map((m) => (
          <div className="member" key={m.id}>
            <Avatar name={m.name} size={36} />
            <div className="grow">
              <b>
                {m.name}
                {m.id === user.id ? ' (you)' : ''}
              </b>
              <p>{m.email}</p>
            </div>
            {admin && m.id !== user.id ? (
              <>
                <Select
                  aria-label={m.name + ' role'}
                  options={roles}
                  value={m.role}
                  onChange={(e) => change(m.id, { role: e.target.value })}
                  disabled={busy || !m.active}
                />
                <Btn kind="small" disabled={busy} onClick={() => change(m.id, { active: !m.active })}>
                  {m.active ? 'Disable' : 'Enable'}
                </Btn>
              </>
            ) : (
              <span>
                {m.role}
                {m.active ? '' : ' · Disabled'}
              </span>
            )}
          </div>
        ))}
      </Panel>
      {admin && !!invites.length && (
        <Panel title="Pending invitations" className="memberpanel">
          {invites.map((v) => (
            <div className="member" key={v.id}>
              <div className="grow">
                <b>{v.email}</b>
                <p>
                  {v.role} · Expires {timeLabel(v.expiresAt)}
                </p>
              </div>
              <Btn
                kind="small"
                onClick={() =>
                  run(async () => {
                    await api('/auth/invites/' + v.id + '/revoke', {})
                    await load()
                  })
                }
              >
                Revoke
              </Btn>
            </div>
          ))}
        </Panel>
      )}
      <p className="note">
        Viewers can read all reports, export data and save personal views. Editors can also manage feedback
        and themes. Admins control access and integrations.
      </p>
      {open && <Invite load={load} onClose={() => toggle(false)} />}
    </>
  )
}
const apiProvider = {
  id: 'api',
  name: 'Feedback API',
  description: 'Send feedback from a form, CRM or custom app with a source-specific key.',
  fields: [],
}
function Token({ token, onClose, mapped = false }) {
  const url = location.origin + '/api/v1/feedback'
  const example = JSON.stringify(
    { externalId: 'report-123', text: 'Please add a PDF export.', person: 'Sam Taylor', company: 'Example' },
    null,
    2,
  )
  return (
    <Modal title="Feedback API key" onClose={onClose}>
      <div className="formbody">
        <p>
          Copy this key now. It is shown only once. Use it from your server and keep it out of client code.
        </p>
        <textarea rows={2} readOnly aria-label="API key" onFocus={(e) => e.target.select()} value={token} />
        <CopyButton value={token}>Copy key</CopyButton>
        <h3>Post JSON to</h3>
        <code>{url}</code>
        <pre>
          {'Authorization: Bearer <your key>\nContent-Type: application/json\n\n' +
            (mapped ? 'Send the original event in the format you mapped.' : example)}
        </pre>
        <p>Use a stable external ID for each report. For batches, send an array of up to 100 records.</p>
      </div>
      <footer className="foot">
        <Btn kind="primary" onClick={onClose}>
          Done
        </Btn>
      </footer>
    </Modal>
  )
}
function SheetColumns() {
  const [map, change] = useState({ externalId: 'A', text: 'B' })
  const columns = Object.entries(map)
    .filter(([, v]) => v)
    .map(([key, v]) => key + '=' + v)
    .join(',')
  let problem = ''
  try {
    parseColumns(columns)
  } catch (e) {
    problem = e.publicMessage
  }
  return (
    <fieldset className="sheet-fields">
      <legend>Map column letters</legend>
      <p className="muted">
        IDs must be unique and permanent. Use plain text for IDs and ISO dates. Separate tags with commas.
      </p>
      <div className="sheet-grid">
        {Object.entries(sheetFields).map(([k, label]) => (
          <Field key={k} label={label}>
            <input
              aria-label={label + ' column'}
              maxLength={2}
              value={map[k] || ''}
              required={k === 'externalId'}
              pattern="[A-Za-z]{1,2}"
              placeholder="Skip"
              onChange={(e) => change({ ...map, [k]: e.target.value.trim().toUpperCase() })}
            />
          </Field>
        ))}
      </div>
      <input type="hidden" name="columns" value={columns} />
      <ErrorBox error={problem} />
    </fieldset>
  )
}
function Connect({ provider, connection, onClose, load, token }) {
  const { auth, toast } = useApp()
  const { busy, error, run } = useJob()
  const push = provider.id === 'api'
  return (
    <Modal title={(connection ? 'Update ' : 'Connect ') + provider.name} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const { name, ...config } = formData(e)
          run(async () => {
            const result = connection
              ? await api('/sources/' + connection.id, { config }, 'PATCH')
              : await api('/sources', { provider: provider.id, name, config })
            if (push) token(result.token)
            else if (connection && !connection.enabled)
              toast('Credentials updated. Resume to import reports.')
            else {
              try {
                const r = await api('/sources/' + (connection?.id || result.id) + '/sync', {})
                toast(r.created + ' reports imported · ' + r.duplicates + ' duplicates')
              } catch (e) {
                toast('Connection saved. ' + e.message)
              }
            }
            onClose()
            load()
          })
        }}
      >
        <div className="formbody">
          <p>{provider.description}</p>
          {auth.demo && (
            <div className="notice">
              This demo is accessible to local users. Use the team server for real customer data and private
              tokens.
            </div>
          )}
          {!connection && (
            <Field label="Source name" help="Identifies this feed in filters and reports.">
              <input
                required
                name="name"
                data-focus
                maxLength={80}
                defaultValue={push ? '' : provider.name}
                placeholder="e.g. Website feedback"
              />
            </Field>
          )}
          {connection && (
            <p>
              Re-enter the same source and updated credentials. Use a new connection for a different channel,
              repository or account.
            </p>
          )}
          {provider.fields.map((f) =>
            f.name === 'columns' ? (
              <SheetColumns key={f.name} />
            ) : (
              <Field key={f.name} label={f.label + (f.optional ? ' (optional)' : '')} help={f.help}>
                <input
                  name={f.name}
                  placeholder={f.placeholder}
                  type={f.secret ? 'password' : 'text'}
                  autoComplete="off"
                  required={!f.optional}
                />
              </Field>
            ),
          )}
          {!push ? (
            <>
              <p>
                {provider.id === 'googlesheets'
                  ? 'Initial sync starts at row 2, up to 100 rows per pass.'
                  : 'Initial sync covers the last ' + (provider.lookbackDays || 30) + ' days.'}{' '}
                New reports sync every 15 minutes after backfill.
              </p>
              <a href={provider.docsUrl} target="_blank" rel="noreferrer">
                Provider documentation <ExternalLink size={14} />
              </a>
            </>
          ) : (
            <p>After creating the key, you’ll see the endpoint and an example request.</p>
          )}
          <ErrorBox error={error} />
        </div>
        <footer className="foot">
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn type="submit" kind="primary" busy={busy}>
            {push
              ? 'Create API key'
              : connection && !connection.enabled
                ? 'Save credentials'
                : 'Save and sync'}
          </Btn>
        </footer>
      </form>
    </Modal>
  )
}
function HistoryModal({ connection, onClose }) {
  const [rows, set] = useState([])
  const { run, error } = useJob()
  useEffect(() => {
    run(async () => set(await api('/sources/' + connection.id + '/history')))
  }, [])
  return (
    <Modal title={connection.name + ' history'} onClose={onClose}>
      <div className="formbody">
        <ErrorBox error={error} />
        {!rows.length && <Empty title="No deliveries yet" />}
        {rows.map((r) => (
          <div className="receipt" key={r.n}>
            <b>{timeLabel(r.at)}</b>
            {r.error ? (
              <ErrorBox error={r.error} />
            ) : (
              <p>
                {r.created} added · {r.duplicates} duplicates skipped
              </p>
            )}
          </div>
        ))}
      </div>
    </Modal>
  )
}
const collections = {
  Support: ['intercom', 'freshdesk', 'zendesk', 'slack'],
  Research: ['typeform', 'hubspot', 'googlesheets'],
  'App reviews': ['appstore', 'googleplay'],
  Development: ['github', 'jira', 'linear'],
  Custom: ['api', 'webhook', 'csv', 'transcript'],
}
const catalog = ['All sources', ...Object.keys(collections)]
const sectionOf = (id) => Object.keys(collections).find((c) => collections[c].includes(id))
export function Integrations() {
  const { admin, edit, show, refresh, toast, auth } = useApp()
  const { busy, error, run } = useJob()
  const [state, set] = useState({ connections: [], providers: [] })
  const [query, search] = useState('')
  const [section, chooseSection] = useState('All sources')
  const visible = (provider) =>
    (section === 'All sources' || sectionOf(provider.id) === section) &&
    [provider.name, sectionOf(provider.id), provider.description]
      .join(' ')
      .toLowerCase()
      .includes(query.toLowerCase().trim())
  const shown = [
    ...state.providers,
    apiProvider,
    webhook,
    ...(edit
      ? [
          { id: 'csv', name: 'CSV import', description: 'Spreadsheet help desk' },
          { id: 'transcript', name: 'Transcript', description: 'Interview recording text sales calls' },
        ]
      : []),
  ].filter(visible)
  const [connection, connect] = useState(null),
    [history, inspect] = useState(null),
    [token, key] = useState(''),
    [rotate, choose] = useState(null)
  const load = async () => {
    set(await api('/sources'))
    await refresh()
  }
  useEffect(() => {
    run(load)
    const timer = setInterval(
      () =>
        api('/sources')
          .then(set)
          .catch(() => {}),
      20000,
    )
    return () => clearInterval(timer)
  }, [])
  const action = (c, fn) =>
    run(async () => {
      try {
        if (fn === 'sync') {
          const r = await api('/sources/' + c.id + '/sync', {})
          toast(r.created + ' added · ' + r.duplicates + ' duplicates skipped')
        } else if (fn === 'rotate') {
          const result = await api('/sources/' + c.id + '/rotate', {})
          key(c.mapped ? { token: result.token, mapped: true } : result.token)
          choose(null)
        } else await api('/sources/' + c.id, { enabled: !c.enabled }, 'PATCH')
      } finally {
        await load()
      }
    })
  return (
    <>
      <Header title="Integrations" sub="Bring support, sales and research feedback into one inbox.">
        {admin && <Destinations />}
        {edit && (
          <Btn icon={AudioLines} onClick={() => show('transcript')}>
            Import transcript
          </Btn>
        )}
        {edit && (
          <Btn icon={Upload} onClick={() => show('import')}>
            Import CSV
          </Btn>
        )}
      </Header>
      <ErrorBox error={error} />
      {!!state.connections.length && (
        <Panel title="Your connections" className="connections">
          {state.connections.map((c) => (
            <div className="connection" key={c.id}>
              <div className="row">
                <SourceIcon name={c.provider} size={25} />
                <div className="grow">
                  <h3>{c.name}</h3>
                  <p>
                    {!c.enabled
                      ? 'Paused'
                      : c.busy
                        ? 'Syncing…'
                        : c.lastAt
                          ? 'Last attempt ' + ago(c.lastAt)
                          : 'Awaiting first delivery'}{' '}
                    · {c.total} added
                  </p>
                </div>
              </div>
              <div className="actions">
                <Btn kind="small" icon={History} onClick={() => inspect(c)}>
                  History
                </Btn>
                {admin && (
                  <>
                    {c.provider !== 'api' ? (
                      <>
                        <Btn
                          kind="small"
                          icon={RefreshCw}
                          disabled={busy || c.busy || !c.enabled}
                          onClick={() => action(c, 'sync')}
                        >
                          Sync now
                        </Btn>
                        <Btn
                          kind="small"
                          onClick={() =>
                            connect({
                              provider: state.providers.find((p) => p.id === c.provider),
                              connection: c,
                            })
                          }
                        >
                          Credentials
                        </Btn>
                      </>
                    ) : (
                      <>
                        {c.mapped && (
                          <Btn kind="small" onClick={() => connect({ provider: webhook, connection: c })}>
                            Mapping
                          </Btn>
                        )}
                        <Btn kind="small" icon={KeyRound} onClick={() => choose(c)}>
                          Rotate key
                        </Btn>
                      </>
                    )}
                    <Btn
                      kind="small"
                      icon={c.enabled ? Pause : Play}
                      disabled={busy}
                      onClick={() => action(c, 'toggle')}
                    >
                      {c.enabled ? 'Pause' : 'Resume'}
                    </Btn>
                  </>
                )}
              </div>
              {c.error && <ErrorBox error={c.error} />}
            </div>
          ))}
        </Panel>
      )}
      {auth.demo && (
        <p className="note">
          This is a shared demo. Use fictional feedback and test keys only. Add private connections on the
          team server.
        </p>
      )}
      <div className="directory">
        <div className="directory-top">
          <h2>Source library</h2>
          <TextSearch value={query} onChange={search} placeholder="Search integrations…" />
        </div>
        <div className="tabs">
          {catalog.map((label) => (
            <button
              key={label}
              className={label === section ? 'active' : ''}
              onClick={() => chooseSection(label)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {!shown.length && (
        <Empty
          title="No matching sources"
          action={
            <Btn
              onClick={() => {
                search('')
                chooseSection('All sources')
              }}
            >
              Clear search
            </Btn>
          }
        >
          The Feedback API also accepts requests from other tools.
        </Empty>
      )}
      <div className="providers">
        {shown
          .filter((p) => !['csv', 'transcript'].includes(p.id))
          .map((p) => (
            <section key={p.id} className="panel provider">
              <div className="provider-brand">
                <SourceIcon name={p.name} size={30} />
                <h2>{p.name}</h2>
              </div>
              <p>{p.description}</p>
              {admin ? (
                <Btn onClick={() => connect({ provider: p })}>
                  {p.id === 'api' ? 'Create source' : 'Connect'}
                  <ArrowRight />
                </Btn>
              ) : (
                <span className="muted">Admin access required</span>
              )}
            </section>
          ))}
        {shown.some((p) => p.id === 'transcript') && (
          <section className="panel provider">
            <div className="provider-brand">
              <SourceIcon name="Interview" size={30} />
              <h2>Interview transcript</h2>
            </div>
            <p>Review a meeting transcript, choose customer speakers and import selected quotes.</p>
            <Btn onClick={() => show('transcript')}>
              Choose quotes <ArrowRight />
            </Btn>
          </section>
        )}
        {shown.some((p) => p.id === 'csv') && (
          <section className="panel provider">
            <div className="provider-brand">
              <SourceIcon name="File" size={30} />
              <h2>CSV import</h2>
            </div>
            <p>Map the columns of a spreadsheet or help desk export and check the first row.</p>
            <Btn onClick={() => show('import')}>
              Import CSV
              <ArrowRight />
            </Btn>
          </section>
        )}
      </div>
      {connection?.provider.id === 'webhook' ? (
        <Mapping {...connection} token={key} load={load} onClose={() => connect(null)} />
      ) : (
        connection && <Connect {...connection} token={key} load={load} onClose={() => connect(null)} />
      )}
      {token && <Token token={token.token || token} mapped={token.mapped} onClose={() => key('')} />}
      {history && <HistoryModal connection={history} onClose={() => inspect(null)} />}
      {rotate && (
        <Modal title="Rotate API key?" onClose={() => choose(null)}>
          <div className="formbody">
            <p>
              The current key for {rotate.name} will stop working immediately. Update your sender with the
              replacement.
            </p>
            <ErrorBox error={error} />
          </div>
          <footer className="foot">
            <Btn onClick={() => choose(null)}>Cancel</Btn>
            <Btn kind="primary" busy={busy} onClick={() => action(rotate, 'rotate')}>
              Rotate key
            </Btn>
          </footer>
        </Modal>
      )}
    </>
  )
}
export function Help({ onClose }) {
  const { go, auth } = useApp()
  return (
    <Modal title="Using Heard Often" onClose={onClose}>
      <div className="formbody help">
        {auth.demo && (
          <div className="notice">
            You’re in a local demo with fictional customer feedback. Use the separate team server for real
            data.
          </div>
        )}
        <h3>Bring feedback together</h3>
        <p>
          Connect a dedicated channel, use the API, import CSV or add a single quote. Repeated deliveries with
          the same source ID are counted once.
        </p>
        <h3>Review the suggestions</h3>
        <p>
          Local English keyword and phrase rules suggest fields and group similar reports. Review uncertain
          matches in Feedback. Use No theme to find unlinked reports or select Find related reports in Themes
          to look for patterns.
        </p>
        <h3>Find the right reports</h3>
        <p>
          Try <b>source:Slack -login</b> or <b>“slow reports” OR timeout</b>. Open Advanced search for custom
          dates. Share a search from Feedback actions or save a personal view to track new matches.
        </p>
        <h3>Decide what to work on</h3>
        <p>
          Look for distinct customers and sources. Link one report to multiple themes, add notes, assign an
          owner and compare estimates in Plan. Use Prepare ticket to draft a handoff. Save and print a
          decision brief from Insights.
        </p>
        <h3>Follow up</h3>
        <p>
          Set a due date and open My work to prepare a reply, log contact or schedule another check-in. Portal
          customers can confirm a fix on their private receipt. Heard Often sends no email.
        </p>
        <h3>Listen directly</h3>
        <p>
          Publish selected ideas in Customer portal or share an NPS, CSAT, effort or star rating survey. Use
          the transcript importer to capture selected interview quotes.
        </p>
        <h3>Ask and verify</h3>
        <p>
          Ask Heard Often searches written evidence and shows the original quotes. In Insights, compare groups or
          check data quality. In My work, track your due dates, mentions and followed themes.
        </p>
        <h3>Shortcuts</h3>
        <p>
          Ctrl or ⌘ + K to search reports or jump to actions · Arrow keys and Enter to open · N to add
          feedback · J and K to move through a filtered inbox report by report · Escape to close
        </p>
        <h3>About Heard Often</h3>
        <p>
          <a href="https://heardoften.com/" target="_blank" rel="noopener noreferrer">
            Product website
          </a>{' '}
          ·{' '}
          <a href="https://github.com/abhigop/heardoften" target="_blank" rel="noopener noreferrer">
            Source code and documentation on GitHub
          </a>
        </p>
      </div>
      <footer className="foot">
        <Btn onClick={onClose}>Close</Btn>
        <Btn
          kind="primary"
          onClick={() => {
            onClose()
            go('integrations')
          }}
        >
          View integrations
        </Btn>
      </footer>
    </Modal>
  )
}
