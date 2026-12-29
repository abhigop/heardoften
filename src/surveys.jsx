import { QRButton } from './qr.jsx'
import { useEffect, useId, useMemo, useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  ArrowUp,
  ArrowDown,
  ChartColumn,
  CheckCheck,
  ChevronRight,
  CircleCheck,
  Copy,
  ExternalLink,
  Eye,
  Link2,
  Mail,
  MessageSquareText,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Star,
  X,
} from 'lucide-react'
import { dateWindow } from '../shared/model.js'
import { scales as maxima, summarizeRatings, ratingSentiment } from '../shared/ratings.js'
import {
  api,
  useApp,
  useJob,
  Btn,
  Empty,
  ErrorBox,
  Field,
  Header,
  IconBtn,
  Logo,
  Modal,
  Panel,
  Select,
  ago,
  fmt,
  timeLabel,
} from './ui.jsx'
import './surveys.css'

const scales = {
  NPS: {
    name: 'Net Promoter Score',
    question: 'How likely are you to recommend us to a friend or colleague?',
    kind: 'NPS',
    min: 0,
    max: maxima.NPS,
    labels: ['Not at all likely', 'Extremely likely'],
    groups: ['Detractors', 'Passives', 'Promoters'],
    method: 'Share of promoters minus share of detractors, in percentage points.',
  },
  CSAT: {
    name: 'Customer satisfaction',
    question: 'How satisfied are you with your experience?',
    kind: 'CSAT',
    min: 1,
    max: maxima.CSAT,
    labels: ['Very dissatisfied', 'Very satisfied'],
    groups: ['Dissatisfied', 'Neutral', 'Satisfied'],
    method: 'Percentage of customers who chose 4 or 5.',
  },
  CES: {
    name: 'Customer effort',
    question: 'How easy was it to complete your task today?',
    kind: 'CES',
    min: 1,
    max: maxima.CES,
    labels: ['Very difficult', 'Very easy'],
    groups: ['Difficult', 'Neutral', 'Easy'],
    method: 'Average score from 1 to 7. Higher means less effort.',
  },
  Stars: {
    name: 'Star rating',
    question: 'How would you rate your experience?',
    kind: 'Stars',
    min: 1,
    max: maxima.Stars,
    labels: ['Poor', 'Excellent'],
    groups: ['Low', 'Neutral', 'High'],
    method: 'Average rating from 1 to 5 stars.',
  },
}
const defaultPrompts = {
  negativeQuestion: 'What could we do better?',
  neutralQuestion: 'What would make this experience better?',
  positiveQuestion: 'What worked well for you?',
  thanks: 'Your feedback helps us decide what to improve next.',
}
const choices = ['negative', 'neutral', 'positive']
const values = (scale) => Array.from({ length: scale.max - scale.min + 1 }, (_, i) => i + scale.min)
const band = (s, value) => ratingSentiment({ kind: s.kind, max: s.max, value }).toLowerCase()
const groupRanges = (s) =>
  choices.map((tone) => {
    const group = values(s).filter((n) => band(s, n) === tone)
    return range(group[0], group.at(-1))
  })
function range(a, b) {
  return a === b ? String(a) : a + '–' + b
}

function ScoreChoices({ kind, value, choose, labelId, disabled }) {
  const scale = scales[kind]
  const name = useId()
  return (
    <fieldset className={'sv-scale sv-' + kind} aria-labelledby={labelId} disabled={disabled}>
      <div className="sv-steps">
        {values(scale).map((n) => {
          const anchor = n === scale.min ? scale.labels[0] : n === scale.max ? scale.labels[1] : ''
          return (
            <label key={n} className={'sv-step' + (value === n ? ' sv-picked' : '')}>
              <input
                type="radio"
                name={name}
                value={n}
                required
                checked={value === n}
                aria-label={n + ' out of ' + scale.max + (anchor ? ', ' + anchor : '')}
                onChange={() => choose(n)}
              />
              {kind === 'Stars' ? <Star aria-hidden="true" fill={value >= n ? 'currentColor' : 'none'} /> : n}
            </label>
          )
        })}
      </div>
      <div className="sv-anchors">
        <span>{scale.labels[0]}</span>
        <span>{scale.labels[1]}</span>
      </div>
    </fieldset>
  )
}

function Questionnaire({ survey, preview, onSend, busy, error }) {
  const [value, choose] = useState(null)
  const [contact, request] = useState(false)
  const titleId = useId()
  const Heading = preview ? 'h3' : 'h1'
  const question = survey.question.trim() || scales[survey.kind].question
  const next = value === null ? '' : band(scales[survey.kind], value) + 'Question'
  return (
    <form
      className="sv-sheet"
      onSubmit={(e) => {
        e.preventDefault()
        if (preview || busy || value === null) return
        const data = new FormData(e.currentTarget)
        onSend({
          value,
          text: data.get('text'),
          followUp: contact,
          email: contact ? data.get('email') : '',
          website: data.get('website'),
        })
      }}
    >
      <div className="sv-publisher">
        <span className="sv-signal" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
          <i />
        </span>
        {survey.displayName.trim() || 'Feedback survey'}
      </div>
      <Heading id={titleId}>{question}</Heading>
      <ScoreChoices kind={survey.kind} value={value} choose={choose} labelId={titleId} disabled={busy} />
      <div aria-live="polite">
        {next && (
          <Field
            label={
              <>
                {survey[next].trim() || defaultPrompts[next]} <small>Optional</small>
              </>
            }
          >
            <textarea
              name="text"
              rows={3}
              placeholder="Share a detail or an example…"
              maxLength={4000}
              disabled={busy}
            />
          </Field>
        )}
      </div>
      {!preview && (
        <label className="sv-trap" aria-hidden="true">
          Website
          <input name="website" tabIndex={-1} autoComplete="off" />
        </label>
      )}
      <label className="sv-optin">
        <input
          type="checkbox"
          checked={contact}
          onChange={(e) => request(e.target.checked)}
          disabled={busy}
        />
        I’d like the team to follow up by email
      </label>
      {contact && (
        <Field label="Email for a reply" help="The team will see your email alongside your feedback.">
          <input
            type="email"
            name="email"
            placeholder="you@example.com"
            autoComplete={preview ? 'off' : 'email'}
            maxLength={254}
            required
            disabled={busy || preview}
          />
        </Field>
      )}
      <ErrorBox error={error} />
      <Btn kind="primary" type="submit" busy={busy} disabled={preview || value === null}>
        Send feedback {!busy && <ArrowRight aria-hidden="true" />}
      </Btn>
      <div className="sv-privacy">
        <ShieldCheck size={15} aria-hidden="true" />
        <span>
          {contact
            ? 'Your email lets the team contact you about this feedback.'
            : 'No sign-in or email needed. Please leave out personal details.'}
        </span>
      </div>
    </form>
  )
}

// Persist only a random per-campaign browser key and a completion flag. Private
// browsing can deny localStorage, in which case retries in this tab still work.
function receipt(key) {
  const storageKey = 'sonora-survey-' + key
  let stored
  try {
    stored = localStorage.getItem(storageKey)
  } catch {}
  const nonce = /^[a-f0-9]{32}$/.test(stored)
    ? stored
    : Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('')
  const remember = (value) => {
    try {
      localStorage.setItem(storageKey, value)
    } catch {}
  }
  if (stored !== 'sent') remember(nonce)
  return { nonce, sent: stored === 'sent', markSent: () => remember('sent') }
}

function PublicSurvey({ token }) {
  const [survey, setSurvey] = useState(null)
  const [ticket, setTicket] = useState(null)
  const [sent, setSent] = useState(false)
  const [failure, setFailure] = useState('')
  const [reload, retry] = useState(0)
  const { run, busy, error } = useJob()
  useEffect(() => {
    let stopped = false
    setFailure('')
    api('/survey/read', { token })
      .then((data) => {
        if (stopped) return
        const ticket = receipt(data.receiptKey)
        setTicket(ticket)
        setSurvey(data)
        setSent(ticket.sent)
      })
      .catch((e) => {
        if (!stopped) setFailure(e.message)
      })
    return () => {
      stopped = true
    }
  }, [token, reload])
  const submit = (data) =>
    run(async () => {
      const response = await api('/survey/respond', { ...data, token, nonce: ticket.nonce })
      if (!response.accepted) throw Error('Please try sending your feedback again.')
      ticket.markSent()
      setSent(true)
    })
  return (
    <main className="sv-public">
      <div className="sv-paper">
        {failure ? (
          <div className="sv-finish" role="alert">
            <h1>Can’t open this survey</h1>
            <p>{failure}</p>
            <Btn icon={RefreshCw} onClick={() => retry(reload + 1)}>
              Try again
            </Btn>
          </div>
        ) : !survey ? (
          <p className="sv-finish" role="status">
            Opening survey…
          </p>
        ) : sent ? (
          <div className="sv-finish" role="status">
            <CircleCheck size={46} aria-hidden="true" />
            <h1>Thank you for sharing.</h1>
            <p>{survey.thanks}</p>
            <span>You can close this page.</span>
          </div>
        ) : (
          <Questionnaire survey={survey} onSend={submit} busy={busy} error={error} />
        )}
      </div>
      <div className="sv-powered">
        Powered by <Logo />
      </div>
    </main>
  )
}
export function SurveyForm({ token }) {
  return <PublicSurvey token={token} key={token} />
}

function SurveyPreview({ campaign, onClose, onCopy }) {
  const { edit } = useApp()
  return (
    <Modal title="Survey preview" onClose={onClose} wide>
      <div className="sv-preview">
        <header>
          Try a score <span>Answers in this preview are never recorded.</span>
        </header>
        <div className="sv-paper">
          <Questionnaire survey={campaign} preview />
        </div>
        <p className="sv-thanks">
          <b>After submission</b> {campaign.thanks}
        </p>
      </div>
      <footer className="foot">
        <Btn onClick={onClose}>Close</Btn>
        {edit && (
          <Btn kind="primary" icon={Copy} onClick={onCopy}>
            Use as template
          </Btn>
        )}
      </footer>
    </Modal>
  )
}

function NewSurvey({ template, onClose, onCreated }) {
  const { save } = useApp()
  const [draft, setDraft] = useState(() => {
    const initial = {
      name: '',
      displayName: '',
      kind: 'NPS',
      question: scales.NPS.question,
      ...defaultPrompts,
    }
    if (template) {
      for (const key of Object.keys(initial)) initial[key] = template[key]
      initial.name = template.name.slice(0, 75) + ' copy'
    }
    return initial
  })
  const { run, busy, error } = useJob()
  const scale = scales[draft.kind]
  const ranges = groupRanges(scale)
  const bind = (field) => ({
    value: draft[field],
    onChange: (e) => setDraft({ ...draft, [field]: e.target.value }),
  })
  const changeKind = (kind) => {
    const question =
      draft.question === scale.question || !draft.question.trim() ? scales[kind].question : draft.question
    setDraft({ ...draft, kind, question })
  }
  const submit = (e) => {
    e.preventDefault()
    run(async () => {
      const { id } = await save('/surveys', draft, 'Survey created. Your link is ready.')
      onCreated(id)
    })
  }
  return (
    <Modal title="New survey" onClose={() => !busy && onClose()} className="sv-create">
      <div className="sv-builder">
        <form onSubmit={submit} id="sv-create-form" className="formbody">
          <Field label="Survey name" help="Only your teammates can see this name.">
            <input
              data-focus
              {...bind('name')}
              maxLength={80}
              required
              placeholder="e.g. Checkout experience"
            />
          </Field>
          <fieldset className="sv-types">
            <legend>What do you want to measure?</legend>
            <div>
              {Object.entries(scales).map(([kind, s]) => (
                <button
                  key={kind}
                  type="button"
                  aria-pressed={kind === draft.kind}
                  onClick={() => changeKind(kind)}
                >
                  <b>
                    {kind}{' '}
                    <small>
                      {s.min}–{s.max}
                    </small>
                  </b>
                  <span>{s.name}</span>
                </button>
              ))}
            </div>
          </fieldset>
          <Field label="Public name (optional)" help="Shown above the question.">
            <input {...bind('displayName')} maxLength={60} placeholder="Your product or team" />
          </Field>
          <Field label="Question">
            <textarea rows={2} {...bind('question')} maxLength={240} required />
          </Field>
          <details className="sv-custom" open>
            <summary>Follow-up questions</summary>
            <p>Customers see one optional question based on their score.</p>
            {choices.map((tone, i) => (
              <Field key={tone} label={scale.groups[i] + ' · ' + ranges[i]}>
                <input
                  {...bind(tone + 'Question')}
                  maxLength={180}
                  placeholder={defaultPrompts[tone + 'Question']}
                />
              </Field>
            ))}
          </details>
          <Field label="Thank-you message">
            <textarea rows={2} {...bind('thanks')} maxLength={200} placeholder={defaultPrompts.thanks} />
          </Field>
        </form>
        <div className="sv-preview">
          <div>
            <header>
              Live preview <span>Pick a score to test the follow-up</span>
            </header>
            <div className="sv-paper">
              <Questionnaire key={draft.kind} survey={draft} preview />
            </div>
          </div>
        </div>
      </div>
      <footer className="foot">
        <ErrorBox error={error} />
        <Btn disabled={busy} onClick={onClose}>
          Cancel
        </Btn>
        <Btn kind="primary" form="sv-create-form" type="submit" busy={busy} icon={Plus}>
          Create survey
        </Btn>
      </footer>
    </Modal>
  )
}

function Sharing({ campaign, reload }) {
  const { save, toast } = useApp()
  const [show, setShow] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [copied, setCopied] = useState(false)
  const { run, busy, error, setError } = useJob()
  const { id, token, version, active } = campaign
  const url = new URL('#/survey/' + token, location.origin + location.pathname).href
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
    } catch {
      setShow(true)
      toast('Select the survey link and copy it manually.')
    }
  }
  const update = (changes, message) =>
    run(async () => {
      try {
        await save('/surveys/' + id, { version, ...changes }, message, 'PATCH')
        setConfirm(false)
        setCopied(false)
        setShow(false)
      } finally {
        reload()
      }
    })
  const copyButton = (
    <Btn icon={copied ? CheckCheck : Copy} onClick={copy} disabled={busy}>
      {copied ? 'Copied' : 'Copy link'}
    </Btn>
  )
  const manage = () => {
    setError('')
    setShow(true)
  }
  return (
    <>
      <div className="sv-share">
        {active && (
          <>
            {copyButton}
            <QRButton url={url} title={campaign.displayName || 'Customer survey'} />
            <a className="btn" href={url} target="_blank" rel="noreferrer noopener">
              <ExternalLink />
              Open survey
            </a>
          </>
        )}
        <Btn
          icon={active ? Pause : Play}
          kind={active ? '' : 'primary'}
          busy={busy}
          onClick={() =>
            update(
              { active: !active },
              active ? 'Survey paused. Existing responses are safe.' : 'Survey resumed.',
            )
          }
        >
          {active ? 'Pause' : 'Resume'}
        </Btn>
        <IconBtn icon={Link2} label="Manage survey link" onClick={manage} />
      </div>
      {!show && <ErrorBox error={error} />}
      {show && (
        <Modal
          title="Manage survey link"
          onClose={() => {
            if (!busy) {
              setShow(false)
              setConfirm(false)
            }
          }}
        >
          <div className="formbody">
            <Field
              label={campaign.name}
              help={
                active
                  ? 'Anyone with the link can respond. Share it only with your intended audience.'
                  : 'This link will work again when you resume the survey.'
              }
            >
              <input value={url} readOnly onFocus={(e) => e.target.select()} />
            </Field>
            {confirm ? (
              <p>
                Replacing the link will immediately disable the old one. Existing responses will stay in this
                survey.
              </p>
            ) : (
              <p className="note">
                If the link was shared too widely, replace it to stop new responses from that link.
              </p>
            )}
            <ErrorBox error={error} />
          </div>
          <footer className="foot">
            {confirm ? (
              <>
                <Btn disabled={busy} onClick={() => setConfirm(false)}>
                  Cancel
                </Btn>
                <Btn
                  kind="primary"
                  busy={busy}
                  onClick={() => update({ rotate: true }, 'Survey link replaced.')}
                >
                  Confirm replacement
                </Btn>
              </>
            ) : (
              <>
                <Btn kind="ghost" icon={RefreshCw} onClick={() => setConfirm(true)}>
                  Replace link
                </Btn>
                {copyButton}
              </>
            )}
          </footer>
        </Modal>
      )}
    </>
  )
}

const periods = [
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
  { value: '0', label: 'All time' },
]
const scoreSuffix = (kind) => ({ NPS: '', CSAT: '%', Stars: '/5', CES: '/7' })[kind]
function ScoreSummary({ scale, stats, previous, days, comments, requests }) {
  const { count, score } = stats
  const { kind } = scale
  const diff = previous?.count && count ? Math.round((score - previous.score) * 10) / 10 : null
  return (
    <section className="panel sv-summary">
      <h2>{scale.name}</h2>
      <div className="sv-headline">
        <strong>
          {score === null ? '—' : (kind === 'NPS' && score > 0 ? '+' : '') + score}
          {score !== null && <span>{scoreSuffix(kind)}</span>}
        </strong>
        {diff !== null && (
          <span className={'sv-change ' + (diff > 0 ? 'sv-up' : diff < 0 ? 'sv-down' : '')}>
            {diff > 0 ? <ArrowUp size={14} /> : diff < 0 ? <ArrowDown size={14} /> : null}
            {diff === 0 ? 'Unchanged' : Math.abs(diff) + (kind === 'CSAT' ? ' pp' : ' pts')}
          </span>
        )}
      </div>
      {days > 0 && count > 0 && (
        <p className="sv-prior">
          {previous.count ? (
            <>
              Previous {days} days · {previous.score}
              {scoreSuffix(kind)} from {fmt(previous.count)} {previous.count === 1 ? 'response' : 'responses'}
            </>
          ) : (
            <>No responses in the previous {days} days</>
          )}
        </p>
      )}
      <p className="sv-math">{scale.method}</p>
      <dl className="sv-counts">
        <div>
          <dt>Responses</dt>
          <dd>{fmt(count)}</dd>
        </div>
        <div>
          <dt>Comments</dt>
          <dd>{fmt(comments)}</dd>
        </div>
        <div>
          <dt>Awaiting reply</dt>
          <dd>{fmt(requests)}</dd>
        </div>
      </dl>
    </section>
  )
}

function Distribution({ scale, stats, filter, setFilter }) {
  const { count, distribution } = stats
  const maxCount = Math.max(...Object.values(distribution), 1)
  const ranges = groupRanges(scale)
  const toggle = (next) => setFilter(filter === next ? null : next)
  return (
    <Panel
      title="Score distribution"
      className="sv-distribution"
      action={
        filter !== null && (
          <Btn kind="text small" icon={X} onClick={() => setFilter(null)}>
            Clear filter
          </Btn>
        )
      }
    >
      {count ? (
        <>
          <div className="sv-plot" role="group" aria-label="Filter responses by score">
            {values(scale).map((n) => {
              const amount = distribution[n]
              const tone = band(scale, n)
              const action = 'Score ' + n + ' · ' + fmt(amount) + (amount === 1 ? ' response' : ' responses')
              return (
                <button
                  key={n}
                  title={action}
                  className={
                    'sv-column sv-tone-' +
                    tone +
                    (filter !== null && filter !== n && filter !== tone ? ' sv-dim' : '')
                  }
                  aria-pressed={filter === n}
                  disabled={!amount}
                  onClick={() => toggle(n)}
                >
                  <span className="sv-bar-space">
                    <span className="sv-bar" style={{ height: Math.max(2, (100 * amount) / maxCount) + '%' }}>
                      <span>{fmt(amount)}</span>
                    </span>
                  </span>
                  <span className="sv-for-readers">
                    {amount === 1 ? ' response at score ' : ' responses at score '}
                  </span>
                  <b>{n}</b>
                </button>
              )
            })}
          </div>
          <div className="sv-groups" role="group" aria-label="Filter responses by rating group">
            {choices.map((tone, i) => (
              <button
                key={tone}
                className={'sv-tone-' + tone}
                aria-pressed={filter === tone}
                disabled={!stats[tone]}
                onClick={() => toggle(tone)}
              >
                <span>
                  <i />
                  {scale.groups[i]} <small>{ranges[i]}</small>
                </span>
                <b>
                  {Math.round((100 * stats[tone]) / count)}% <small>· {fmt(stats[tone])}</small>
                </b>
              </button>
            ))}
          </div>
        </>
      ) : (
        <Empty icon={ChartColumn} title="No scores in this period">
          Scores will appear as customers respond.
        </Empty>
      )}
    </Panel>
  )
}

const responseTypes = [
  { value: 'all', label: 'All responses' },
  { value: 'comments', label: 'With comments' },
  { value: 'requests', label: 'Awaiting reply' },
  { value: 'ratings', label: 'Score only' },
]
function themeCounts(rows, byId) {
  const topics = new Map()
  for (const f of rows) {
    for (const id of new Set([f.themeId, ...(f.otherThemes || [])]))
      if (byId[id]) topics.set(id, (topics.get(id) || 0) + 1)
  }
  return [...topics].sort((a, b) => b[1] - a[1])
}
function Responses({ data, scale, filter, setFilter }) {
  const { byId, openFeedback, openTheme } = useApp()
  const [type, setType] = useState('all')
  const [theme, setTheme] = useState('')
  const [limit, setLimit] = useState(10)
  const byScore = data.filter(
    (f) => filter === null || filter === f.rating.value || filter === band(scale, f.rating.value),
  )
  const byType = byScore.filter(
    (f) =>
      type === 'all' ||
      (type === 'requests' ? f.followUp === 'Requested' : type === 'ratings' ? f.scoreOnly : !f.scoreOnly),
  )
  const topicOptions = themeCounts(byType, byId).map(([id, count]) => ({
    value: id,
    label: byId[id].title + ' (' + fmt(count) + ')',
  }))
  const activeTheme = topicOptions.some((o) => o.value === theme) ? theme : ''
  const lows = data.filter((f) => band(scale, f.rating.value) === 'negative')
  const [topTheme, mentions] = themeCounts(lows, byId)[0] || []
  const shown = activeTheme
    ? byType.filter((f) => f.themeId === activeTheme || f.otherThemes?.includes(activeTheme))
    : byType
  const reset = () => {
    setFilter(null)
    setType('all')
    setTheme('')
    setLimit(10)
  }
  const selected = typeof filter === 'number' ? 'Score ' + filter : scale.groups[choices.indexOf(filter)]
  return (
    <section className="panel sv-responses">
      <header>
        <div>
          <h2>
            Responses <span>{fmt(shown.length)}</span>
          </h2>
          {filter !== null && (
            <Btn kind="small tinted" icon={X} onClick={() => setFilter(null)}>
              {selected}
            </Btn>
          )}
        </div>
        <div className="sv-response-filters">
          {!!topicOptions.length && (
            <Select
              aria-label="Filter responses by theme"
              empty="All themes"
              options={topicOptions}
              value={activeTheme}
              onChange={(e) => {
                setTheme(e.target.value)
                setLimit(10)
              }}
            />
          )}
          {activeTheme && (
            <IconBtn icon={ArrowUpRight} label="Open selected theme" onClick={() => openTheme(activeTheme)} />
          )}
          <Select
            aria-label="Filter responses by content"
            value={type}
            options={responseTypes}
            onChange={(e) => {
              setType(e.target.value)
              setTheme('')
              setLimit(10)
            }}
          />
        </div>
      </header>
      {filter === null && !activeTheme && type === 'all' && mentions >= 2 && (
        <button
          className="sv-insight"
          onClick={() => {
            setFilter('negative')
            setTheme(topTheme)
            setLimit(10)
          }}
        >
          <MessageSquareText size={17} aria-hidden="true" />
          <span>
            <b>
              {fmt(mentions)} of {fmt(lows.length)}
            </b>{' '}
            low scores mention <b>{byId[topTheme].title}</b>
          </span>
          <span>
            See responses <ArrowRight size={14} aria-hidden="true" />
          </span>
        </button>
      )}
      {(filter !== null || !!activeTheme || type !== 'all') && !!shown.length && (
        <div className="sv-filter-info">
          <span>
            Showing {fmt(shown.length)} of {fmt(data.length)} responses
          </span>
          <Btn kind="text small" onClick={reset}>
            Clear filters
          </Btn>
        </div>
      )}
      {shown.length ? (
        <ul>
          {shown.slice(0, limit).map((f) => (
            <li key={f.id}>
              <button className="sv-response" onClick={() => openFeedback(f.id)}>
                <span className={'sv-score sv-tone-' + band(scale, f.rating.value)}>
                  {f.rating.value}
                  <small>/{scale.max}</small>
                </span>
                <span className="sv-content">
                  {f.scoreOnly ? (
                    <span className="sv-score-only">Score only</span>
                  ) : (
                    <span className="sv-comment">{f.text}</span>
                  )}
                  <span className="sv-meta">
                    <span>{f.person || (f.email ? 'Email provided' : 'Anonymous')}</span>
                    {byId[f.themeId] && <span>· {byId[f.themeId].title}</span>}
                    {f.followUp === 'Requested' && (
                      <b>
                        <Mail size={13} />
                        Reply requested
                      </b>
                    )}
                  </span>
                </span>
                <time title={timeLabel(f.createdAt)} dateTime={f.createdAt}>
                  {ago(f.createdAt)}
                </time>
                <ChevronRight size={17} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <Empty
          icon={MessageSquareText}
          title={data.length ? 'No matching responses' : 'No responses yet'}
          action={data.length ? <Btn onClick={reset}>Clear filters</Btn> : null}
        >
          {data.length
            ? 'Change your filters to see other responses.'
            : 'Choose another date range or share the survey link.'}
        </Empty>
      )}
      {limit < shown.length && (
        <footer>
          <Btn onClick={() => setLimit(limit + 10)}>Show {Math.min(shown.length - limit, 10)} more</Btn>
        </footer>
      )}
    </section>
  )
}

function CampaignResults({ campaign, days }) {
  const { feedback } = useApp()
  const [filter, setFilter] = useState(null)
  const { kind } = campaign
  const scale = scales[kind]
  const { data, stats, previous } = useMemo(() => {
    const ids = new Set(campaign.responses)
    const responses = feedback.filter(
      (f) => ids.has(f.id) && f.rating?.kind === kind && f.rating.max === scale.max,
    )
    function period(offset) {
      if (!days) return responses
      const [from, to] = dateWindow(days, offset)
      return responses.filter((f) => {
        const date = Date.parse(f.createdAt)
        return date >= from && date < to
      })
    }
    const summarize = (rows) =>
      summarizeRatings(
        rows.map((f) => f.rating),
        kind,
        scale.max,
      )
    const data = period(0)
    return { data, stats: summarize(data), previous: days ? summarize(period(days)) : null }
  }, [feedback, campaign, days, kind, scale.max])
  return (
    <>
      <div className="sv-results">
        <ScoreSummary
          scale={scale}
          stats={stats}
          previous={previous}
          days={days}
          comments={data.filter((f) => !f.scoreOnly).length}
          requests={data.filter((f) => f.followUp === 'Requested').length}
        />
        <Distribution scale={scale} stats={stats} filter={filter} setFilter={setFilter} />
      </div>
      <Responses data={data} scale={scale} filter={filter} setFilter={setFilter} />
    </>
  )
}

export function Surveys() {
  const { edit, feedback, refresh } = useApp()
  const [campaigns, setCampaigns] = useState(null)
  const [picked, setPicked] = useState('')
  const [creating, setCreating] = useState(false)
  const [preview, setPreview] = useState(false)
  const [days, setDays] = useState(30)
  const [error, setError] = useState('')
  const [revision, bump] = useState(0)
  const reload = () => bump((n) => n + 1)
  useEffect(() => {
    let stale = false
    api('/surveys')
      .then((data) => {
        if (!stale) {
          setCampaigns(data.campaigns)
          setError('')
        }
      })
      .catch((e) => {
        if (!stale) setError(e.message)
      })
    return () => {
      stale = true
    }
  }, [revision, feedback])
  useEffect(() => {
    const sync = () => {
      if (!document.hidden) reload()
    }
    const timer = setInterval(sync, 30000)
    window.addEventListener('focus', sync)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', sync)
    }
  }, [])
  const campaign = campaigns?.find((c) => c.id === picked) || campaigns?.[0]
  const create = edit && (
    <Btn kind="primary" icon={Plus} onClick={() => setCreating(true)}>
      New survey
    </Btn>
  )
  return (
    <div className="sv-workspace">
      <Header title="Surveys" sub="Collect ratings and hear what shaped each customer’s experience.">
        {campaign && (
          <Select
            aria-label="Date range"
            options={periods}
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          />
        )}
        {create}
      </Header>
      {error && (
        <div className="sv-retry">
          <ErrorBox error={error} />
          <Btn
            onClick={() => {
              reload()
              refresh()
            }}
            icon={RefreshCw}
          >
            Retry
          </Btn>
        </div>
      )}
      {!campaigns && !error && <p role="status">Loading surveys…</p>}
      {campaigns && !campaign && (
        <section className="panel sv-empty">
          <Empty
            icon={ChartColumn}
            title="Ask your first question"
            action={
              edit ? (
                <Btn icon={ArrowUpRight} onClick={() => setCreating(true)}>
                  Choose a survey type
                </Btn>
              ) : undefined
            }
          >
            {edit
              ? 'Start with NPS, satisfaction, effort or a star rating. Each response flows into Feedback.'
              : 'An editor or admin can create a survey. You’ll see results here as customers reply.'}
          </Empty>
        </section>
      )}
      {campaign && (
        <>
          <div className="sv-campaign">
            <div className="sv-intro">
              <div className="sv-title">
                <Select
                  aria-label="Campaign"
                  title={campaign.name}
                  value={campaign.id}
                  options={campaigns.map((c) => ({ value: c.id, label: c.name }))}
                  onChange={(e) => setPicked(e.target.value)}
                />
                <span className={'sv-state' + (campaign.active ? ' sv-live' : '')}>
                  {campaign.active ? 'Live' : 'Paused'}
                </span>
                <IconBtn icon={Eye} label="Preview survey" onClick={() => setPreview(true)} />
              </div>
              <p>
                <b>{campaign.kind}</b> {campaign.question}
              </p>
            </div>
            {edit && campaign.token && <Sharing key={campaign.id} campaign={campaign} reload={reload} />}
          </div>
          <CampaignResults key={campaign.id + ':' + days} campaign={campaign} days={days} />
        </>
      )}
      {preview && campaign && (
        <SurveyPreview
          campaign={campaign}
          onClose={() => setPreview(false)}
          onCopy={() => {
            setPreview(false)
            setCreating(campaign)
          }}
        />
      )}
      {creating && edit && (
        <NewSurvey
          template={creating === true ? null : creating}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setPicked(id)
            setCreating(false)
            reload()
          }}
        />
      )}
    </div>
  )
}
