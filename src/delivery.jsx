import { useEffect, useState } from 'react'
import {
  ArrowUpRight,
  ExternalLink,
  TicketPlus,
  Pause,
  Play,
  ArrowLeft,
  ShieldCheck,
  Link2,
} from 'lucide-react'
import {
  Btn,
  Modal,
  ErrorBox,
  Field,
  Select,
  api,
  useApp,
  useJob,
  CopyButton,
  group,
  timeLabel,
} from './ui.jsx'
import { totalPeople } from '../shared/model.js'
import { maskContacts } from '../shared/transcript.js'
import './delivery.css'
const kinds = { github: 'GitHub', linear: 'Linear', jira: 'Jira Cloud' }
const fields = {
  github: [
    ['repository', 'Repository', 'owner/repository'],
    ['token', 'Fine-grained token', 'Issues write access'],
  ],
  jira: [
    ['subdomain', 'Site subdomain', 'acme in acme.atlassian.net'],
    ['project', 'Project key', 'PROJ'],
    ['type', 'Issue type ID', '10001'],
    ['clientId', 'Service account client ID', 'OAuth client ID'],
    ['token', 'Service account secret', 'OAuth client secret'],
  ],
  linear: [
    ['teamId', 'Linear team UUID', 'Copy model UUID from the team'],
    ['token', 'Personal API key', 'Issue creation permission'],
  ],
}
function Form({ row, back, load }) {
  const { run, error, busy } = useJob()
  const [provider, select] = useState(row?.provider || 'github')
  const [editors, allow] = useState(row?.editors || false)
  const [confirmed, check] = useState(false)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const config = Object.fromEntries(new FormData(e.currentTarget))
        run(async () => {
          if (row)
            await api(
              '/delivery/targets/' + row.id,
              { config, editors, enabled: row.enabled, version: row.version },
              'PATCH',
            )
          else await api('/delivery/targets', { provider, editors, confirmed, config })
          await load()
          back()
        })
      }}
    >
      <div className="formbody">
        <p>
          Use credentials limited to issue creation in the intended project. Intake credentials stay separate.
          No test ticket will be created.
        </p>
        {row ? (
          <b>{row.label}</b>
        ) : (
          <Field label="Tracker">
            <Select
              value={provider}
              onChange={(e) => {
                select(e.target.value)
                check(false)
              }}
              options={Object.entries(kinds).map(([value, label]) => ({ value, label }))}
            />
          </Field>
        )}
        <div key={provider} className="stack">
          {fields[provider].map(([name, label, placeholder]) => (
            <Field key={name} label={label}>
              <input
                name={name}
                type={name === 'token' ? 'password' : 'text'}
                required
                autoComplete="off"
                placeholder={placeholder}
                onChange={() => check(false)}
              />
            </Field>
          ))}
        </div>
        <label className="checkrow">
          <input
            type="checkbox"
            checked={editors}
            onChange={(e) => {
              allow(e.target.checked)
              check(false)
            }}
          />
          Allow editors to create tickets here
        </label>
        <label className="checkrow">
          <input type="checkbox" required checked={confirmed} onChange={(e) => check(e.target.checked)} />
          I’ve verified the destination and who can create tickets.
        </label>
        <ErrorBox error={error} />
      </div>
      <footer className="foot">
        <Btn icon={ArrowLeft} onClick={back}>
          Back
        </Btn>
        <Btn type="submit" disabled={!confirmed} busy={busy} kind="primary">
          {row ? 'Update credentials' : 'Add destination'}
        </Btn>
      </footer>
    </form>
  )
}
function DestinationList({ close }) {
  const { auth } = useApp()
  const { run, busy, error } = useJob()
  const [targets, set] = useState([])
  const [form, edit] = useState(null)
  const load = async () => set((await api('/delivery/targets')).targets)
  useEffect(() => {
    run(load)
  }, [])
  return (
    <Modal title={form ? 'Configure tracker' : 'Ticket destinations'} onClose={close}>
      {form ? (
        <Form row={form.id ? form : null} back={() => edit(null)} load={load} />
      ) : (
        <>
          <div className="formbody">
            <p>
              Prepare a ticket from a theme and review the exact title, description and destination before
              creating it in GitHub, Jira Cloud or Linear.
            </p>
            {auth.demo ? (
              <div className="notice">
                The demo supports drafts and copying. Use a private team server to enable ticket creation.
              </div>
            ) : (
              <p>
                Only admins can send by default. A tracker may notify other people or make a ticket public.
                Use a private project for internal work.
              </p>
            )}
            {targets.map((t) => (
              <div className="delivery-target" key={t.id}>
                <b>{t.label}</b>
                <p>
                  {t.enabled ? 'Enabled' : 'Paused'} · {t.editors ? 'Admins and editors' : 'Admins only'}
                </p>
                <div className="row">
                  <Btn
                    kind="small"
                    busy={busy}
                    icon={t.enabled ? Pause : Play}
                    onClick={() =>
                      run(async () => {
                        await api(
                          '/delivery/targets/' + t.id,
                          { enabled: !t.enabled, editors: t.editors, version: t.version },
                          'PATCH',
                        )
                        await load()
                      })
                    }
                  >
                    {t.enabled ? 'Pause' : 'Resume'}
                  </Btn>
                  <Btn kind="small" onClick={() => edit(t)}>
                    Credentials & access
                  </Btn>
                </div>
              </div>
            ))}
            <ErrorBox error={error} />
          </div>
          <footer className="foot">
            <Btn onClick={close}>Close</Btn>
            {!auth.demo && (
              <Btn icon={Link2} kind="primary" onClick={() => edit({})}>
                Add destination
              </Btn>
            )}
          </footer>
        </>
      )}
    </Modal>
  )
}
export function Destinations() {
  const [open, toggle] = useState(false)
  return (
    <>
      <Btn icon={TicketPlus} onClick={() => toggle(true)}>
        Ticket destinations
      </Btn>
      {open && <DestinationList close={() => toggle(false)} />}
    </>
  )
}
function initialCopy(theme, items) {
  const problems = items.filter((f) => f.urgency === 'High' || f.urgency === 'Critical').length
  const title = maskContacts(theme.title)
    .replace(/\s+/g, ' ')
    .replace(/https?:\/\/\S+/gi, '[link]')
  return {
    title,
    description: [
      'Customer problem',
      title,
      '',
      'Evidence in Heard Often',
      items.length +
        ' reports from ' +
        totalPeople(items) +
        ' identified customers across ' +
        group(items, 'source').length +
        ' sources. ' +
        problems +
        ' high or critical.',
      '',
      'Desired outcome',
      theme.outcomeGoal
        ? maskContacts(theme.outcomeGoal).replace(/https?:\/\/\S+/gi, '[link]')
        : 'Resolve the reported issue and verify the change with affected customers.',
      '',
      'Validation',
      'Revisit the linked feedback after release and compare new reports against the previous period.',
    ].join('\n'),
  }
}
export function Delivery({ theme, items }) {
  const { admin, auth, edit, save, show } = useApp()
  const [open, toggle] = useState(false)
  if (!edit) return null
  return (
    <>
      <Btn icon={TicketPlus} kind="small" onClick={() => toggle(true)}>
        {theme.issueUrl ? 'Ticket details' : 'Prepare ticket'}
      </Btn>
      {open && (
        <Draft theme={theme} items={items} close={() => toggle(false)} {...{ admin, auth, save, show }} />
      )}
    </>
  )
}
function Draft({ theme, items, close, admin, auth, save }) {
  const url = '/delivery/themes/' + theme.id
  const { run, busy, error, setError } = useJob()
  const [draft, change] = useState(() => ({ ...initialCopy(theme, items), version: theme.version }))
  const [targets, set] = useState([])
  const [attempt, status] = useState(null)
  const [target, choose] = useState('')
  const [confirm, check] = useState(false)
  const [review, preview] = useState(false)
  const [attached, linked] = useState(true)
  const destination = targets.find((t) => t.id === target)
  const stale = draft.version !== theme.version
  async function load() {
    const result = await api(url)
    set(result.targets)
    status(result.attempt)
    choose(result.targets[0]?.id || '')
  }
  useEffect(() => {
    run(load)
  }, [])
  const update = (patch) => {
    change({ ...draft, ...patch })
    check(false)
  }
  const send = () =>
    run(async () => {
      try {
        const result = await save(url, {
          ...draft,
          target,
          targetVersion: destination.version,
          confirmed: confirm,
        })
        linked(result.attached)
        status({ state: 'created', url: result.url, destination: destination.label })
        preview(false)
      } catch (e) {
        check(false)
        preview(false)
        await load()
        throw e
      }
    })
  const made = attempt?.state === 'created'
  const pending = ['sending', 'uncertain'].includes(attempt?.state)
  const allow =
    !!destination && !theme.issueUrl && !attempt && !stale && draft.title.trim() && draft.description.trim()
  const link = made ? attempt.url : theme.issueUrl
  const title = made
    ? 'Ticket created'
    : review
      ? 'Review ticket'
      : pending
        ? 'Check delivery'
        : 'Prepare ticket'
  return (
    <Modal title={title} wide onClose={close} className="ticket-dialog">
      <div className="formbody">
        {!!link && (
          <div className="ticket-linked">
            <b>{made ? attempt.destination : 'Linked issue'}</b>
            <a href={link} target="_blank" rel="noreferrer">
              {link} <ExternalLink size={14} />
            </a>
            {(!attached || (made && theme.issueUrl !== link)) && (
              <p>The existing link was preserved. Check both issues before updating the theme.</p>
            )}
          </div>
        )}
        {pending && (
          <>
            <p>
              {attempt.destination} · {timeLabel(attempt.at)}
            </p>
            <p>
              {attempt.state === 'sending'
                ? 'A request is already in progress. Refresh to see the result.'
                : 'The tracker may have created an issue. Check the project first. If you find it, add its link through Edit theme.'}
            </p>
            <Btn onClick={() => run(load)} busy={busy}>
              Refresh status
            </Btn>
            {attempt.state === 'uncertain' && admin && !theme.issueUrl && (
              <>
                <label className="checkrow">
                  <input type="checkbox" checked={confirm} onChange={(e) => check(e.target.checked)} />I
                  checked the tracker and confirmed no issue was created.
                </label>
                <Btn
                  disabled={!confirm}
                  busy={busy}
                  onClick={() =>
                    run(async () => {
                      await api(url + '/clear', { attempt: attempt.id, confirmed: confirm })
                      check(false)
                      await load()
                    })
                  }
                >
                  Allow a new draft
                </Btn>
              </>
            )}
          </>
        )}
        {!made &&
          !pending &&
          (review ? (
            <div className="ticket-review">
              <h3>{destination.label}</h3>
              <article>
                <h3>{draft.title.trim()}</h3>
                <p>{draft.description.trim()}</p>
              </article>
              <p>
                The tracker may notify people or make this issue public. Check for private details, links and
                mentions.
              </p>
              <label className="checkrow">
                <input type="checkbox" checked={confirm} onChange={(e) => check(e.target.checked)} />I approve
                creating this issue in the selected project.
              </label>
            </div>
          ) : (
            <>
              <p>
                Draft based on all active reports for this theme. Review for private details before sharing.
                No quotes, contact fields or revenue are added.
              </p>
              <Field label="Ticket title">
                <input
                  data-focus
                  maxLength={180}
                  value={draft.title}
                  onChange={(e) => update({ title: e.target.value })}
                />
              </Field>
              <Field label="Ticket description">
                <textarea
                  rows={10}
                  maxLength={12000}
                  value={draft.description}
                  onChange={(e) => update({ description: e.target.value })}
                />
              </Field>
              {!theme.issueUrl &&
                (targets.length ? (
                  <Field label="Destination">
                    <Select
                      value={target}
                      onChange={(e) => {
                        choose(e.target.value)
                        check(false)
                      }}
                      options={targets.map((t) => ({ value: t.id, label: t.label }))}
                    />
                  </Field>
                ) : (
                  <p className="notice">
                    {auth.demo
                      ? 'Draft only in this demo. Configure ticket destinations in your private workspace.'
                      : admin
                        ? 'To create an issue directly, set up a ticket destination in Integrations.'
                        : 'Ask your admin to enable a ticket destination for editors.'}
                  </p>
                ))}
            </>
          ))}
        {stale && !made && !pending && (
          <p className="notice">This theme changed. Reopen the draft to use the latest version.</p>
        )}
        <ErrorBox error={error} />
      </div>
      <footer className="foot">
        {review ? (
          <>
            <Btn
              disabled={busy}
              onClick={() => {
                preview(false)
                check(false)
                setError('')
              }}
            >
              Back
            </Btn>
            <Btn icon={ArrowUpRight} busy={busy} disabled={!confirm || !allow} kind="primary" onClick={send}>
              Create issue
            </Btn>
          </>
        ) : (
          <>
            <Btn onClick={close}>{made ? 'Done' : 'Close'}</Btn>
            {!pending && !made && (
              <CopyButton value={draft.title.trim() + '\n\n' + draft.description.trim()}>
                Copy draft
              </CopyButton>
            )}
            {!pending && !made && !!targets.length && !theme.issueUrl && (
              <Btn
                kind="primary"
                icon={ShieldCheck}
                disabled={!allow}
                onClick={() => {
                  setError('')
                  preview(true)
                }}
              >
                Review ticket
              </Btn>
            )}
          </>
        )}
      </footer>
    </Modal>
  )
}
