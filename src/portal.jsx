import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronRight,
  CircleCheck,
  Clipboard,
  Code2,
  ExternalLink,
  EyeOff,
  Globe2,
  Lightbulb,
  Link2,
  LockKeyhole,
  Map as MapIcon,
  Megaphone,
  MessageCircle,
  MessagesSquare,
  PencilLine,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings2,
  Unlink,
} from 'lucide-react'
import {
  api,
  useApp,
  useJob,
  Btn,
  Header,
  Modal,
  Field,
  Select,
  ErrorBox,
  CopyButton,
  Empty,
  dateLabel,
  timeLabel,
  ago,
  fmt,
  themeOptions,
  TextSearch,
} from './ui.jsx'
import { useFollowing, FollowIdea, Following, DownloadReceipt } from './following.jsx'
import { scales } from '../shared/ratings.js'
import { createMatcher } from '../server/engine.js'
import './portal.css'

const stages = ['Gathering feedback', 'Planned', 'In progress', 'Released', 'Not planned']
const surveys = {
  CSAT: ['How satisfied are you with your experience?', 'Very dissatisfied', 'Very satisfied'],
  NPS: ['How likely are you to recommend us to a colleague?', 'Not at all likely', 'Extremely likely'],
  CES: ['How easy was it to do what you needed?', 'Very difficult', 'Very easy'],
}
function portalLink(token, options = {}) {
  const query = new URLSearchParams(options)
  return location.origin + '/#/portal/' + encodeURIComponent(token) + (query.size ? '?' + query : '')
}
function readPage() {
  return Object.fromEntries(new URLSearchParams(location.hash.split('?')[1]))
}
function secret() {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')
}
// Never persist a receipt. A pseudonymous vote identifier is saved only after a vote.
function voter(token) {
  const key = 'sonora-vote:' + token
  try {
    const saved = localStorage.getItem(key)
    if (/^[\w-]{43}$/.test(saved || '')) return saved
  } catch {}
  return secret()
}
async function visit(token, route, body) {
  const response = await fetch('/api/portal/public/' + route, {
    method: 'POST',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, token }),
  }).catch(() => {
    throw Error('Couldn’t reach the portal. Check your connection and try again.')
  })
  const result = await response.json().catch(() => null)
  if (!response.ok || !result)
    throw Object.assign(Error(result?.error || 'Unable to connect. Please try again.'), {
      status: response.status,
    })
  return result
}
function Stage({ value }) {
  return <span className={'vp-stage vp-stage-' + stages.indexOf(value)}>{value}</span>
}
function Planet() {
  return (
    <svg className="vp-planet" viewBox="0 0 276 182" aria-hidden="true" fill="none">
      <g transform="rotate(-22 137 91)">
        <ellipse
          cx="137"
          cy="91"
          rx="135"
          ry="57"
          stroke="currentColor"
          strokeOpacity=".35"
          strokeDasharray="3 5"
        />
        <ellipse cx="137" cy="91" rx="112" ry="35" stroke="currentColor" strokeWidth="2" />
        <circle cx="137" cy="91" r="70" fill="currentColor" />
        <path d="M68 80a70 70 0 0 1 136-9c-23 37-116 38-136 9Z" fill="#ffffff" opacity=".13" />
        <path d="M67 90c-51 0-71 36 70 36s121-36 70-36" stroke="currentColor" strokeWidth="2" />
        <path d="M72 119c35 10 92 10 130 0" stroke="#fff" strokeWidth="2.7" />
        <circle cx="31" cy="113" r="10" fill="#f79f6d" stroke="#fff" strokeWidth="3" />
        <circle cx="226" cy="49" r="6" fill="#76c6ae" stroke="#fff" strokeWidth="2" />
      </g>
      <g transform="translate(103 54) rotate(8 30 24)">
        <path
          d="M14 0h37c9 0 14 5 14 14v19c0 9-5 14-14 14H34L17 60V47h-3C5 47 0 42 0 33V14C0 5 5 0 14 0Z"
          fill="#fff"
        />
        <path
          d="M19 21v-4m26 4v-4M23 29c6 8 14 8 19 0"
          stroke="currentColor"
          strokeWidth="3.8"
          strokeLinecap="round"
        />
      </g>
      <path
        d="M69 18v18m9-9H60m165 95v24m12-12h-24"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <circle cx="92" cy="161" r="4" fill="#ed9466" />
      <circle cx="251" cy="101" r="3" fill="currentColor" />
    </svg>
  )
}
function Banner({ portal, compact = false }) {
  return (
    <section className={'vp-banner' + (compact ? ' vp-mini' : '')} data-tone={portal.accent}>
      <div>
        {compact ? <h2>{portal.title}</h2> : <h1>{portal.title}</h1>}
        <p>{portal.welcome}</p>
      </div>
      <Planet />
    </section>
  )
}
function CopyLink({ value, label = 'Copy link' }) {
  const [state, set] = useState('')
  return (
    <div className="vp-copy">
      <button
        type="button"
        className="vp-btn"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value)
            set('copied')
            setTimeout(() => set(''), 2200)
          } catch {
            set('manual')
          }
        }}
      >
        {state === 'copied' ? <Check /> : <Clipboard />}
        <span aria-live="polite">{state === 'copied' ? 'Copied' : label}</span>
      </button>
      {state === 'manual' && (
        <Field label="Select and copy this link">
          <input readOnly value={value} onFocus={(e) => e.currentTarget.select()} />
        </Field>
      )}
    </div>
  )
}
function VoteButton({ idea, onVote }) {
  const job = useJob()
  return (
    <div className="vp-vote-wrap">
      <button
        type="button"
        className="vp-vote"
        aria-label={
          (idea.voted ? 'Remove vote for ' : 'Vote for ') + idea.title + ' · ' + fmt(idea.votes) + ' votes'
        }
        aria-pressed={idea.voted}
        disabled={job.busy}
        onClick={() => job.run(() => onVote(idea))}
      >
        {idea.voted ? <Check size={18} /> : <ArrowUp size={18} />}
        <span aria-live="polite">{fmt(idea.votes)}</span>
      </button>
      <ErrorBox error={job.error} />
    </div>
  )
}
function IdeaCard({ idea, token, onVote, watch, detail = false }) {
  return (
    <article className={'vp-idea' + (detail ? ' vp-idea-detail' : '')}>
      <VoteButton idea={idea} onVote={onVote} />
      <div className="vp-idea-info">
        <Stage value={idea.stage} />
        {detail ? (
          <h1>{idea.title}</h1>
        ) : (
          <h2>
            <a href={portalLink(token, { idea: idea.id })}>{idea.title}</a>
          </h2>
        )}
        <p>{idea.description}</p>
        {!detail && (
          <div className="vp-caption">
            {idea.updates.length > 0 && (
              <span>
                <Megaphone size={14} />
                {idea.updates.length} {idea.updates.length === 1 ? 'update' : 'updates'}
              </span>
            )}
            <time dateTime={idea.updatedAt}>Updated {dateLabel(idea.updatedAt, true)}</time>
          </div>
        )}
        {detail && (
          <div className="vp-actions">
            <a className="vp-btn vp-solid" href={portalLink(token, { share: 1, idea: idea.id })}>
              <LockKeyhole />
              Add private feedback
            </a>
            <CopyLink value={portalLink(token, { idea: idea.id })} />
          </div>
        )}
        {detail && watch && <FollowIdea {...{ idea, watch }} />}
      </div>
      {!detail && <ChevronRight className="vp-next" size={19} aria-hidden="true" />}
    </article>
  )
}
function Updates({ ideas, token, detail = false }) {
  const updates = ideas
    .flatMap((idea) => idea.updates.map((u) => ({ ...u, idea })))
    .sort((a, b) => b.at.localeCompare(a.at))
  return updates.length ? (
    <div className="vp-updates">
      {updates.map(({ at, body, stage, idea }, i) => (
        <article key={i}>
          <div className="vp-caption">
            <time dateTime={at}>{dateLabel(at, true)}</time>
            <Stage value={stage} />
          </div>
          {!detail && (
            <h2>
              <a href={portalLink(token, { idea: idea.id, updates: 1 })}>
                {idea.title}
                <ArrowUpRight size={15} />
              </a>
            </h2>
          )}
          <p>{body || 'The team changed the milestone to ' + stage.toLowerCase() + '.'}</p>
        </article>
      ))}
    </div>
  ) : (
    <p className="vp-note">The team hasn’t posted any updates yet.</p>
  )
}
function UpdateFeed({ ideas, token }) {
  const [following, filter] = useState(false)
  const voted = ideas.filter((i) => i.voted)
  return (
    <>
      <div className="vp-road-tools">
        <label className="vp-check">
          <input type="checkbox" checked={following} onChange={(e) => filter(e.target.checked)} />
          Only ideas I voted for on this browser ({voted.length})
        </label>
        <CopyLink label="Copy updates link" value={portalLink(token, { updates: 1 })} />
      </div>
      {following && !voted.length ? (
        <Empty
          title="No votes on this browser"
          icon={Lightbulb}
          action={
            <a className="vp-btn" href={portalLink(token)}>
              Browse ideas
            </a>
          }
        >
          Vote for an idea to follow its updates here.
        </Empty>
      ) : (
        <Updates ideas={following ? voted : ideas} token={token} />
      )}
    </>
  )
}
const roadmapStages = ['Planned', 'In progress', 'Released']
function Roadmap({ ideas, token, onVote }) {
  const [stage, filter] = useState('')
  const visible = roadmapStages.filter((name) => !stage || stage === name)
  return (
    <>
      <div className="vp-road-tools">
        <Select
          aria-label="Roadmap milestone"
          value={stage}
          onChange={(e) => filter(e.target.value)}
          empty="All milestones"
          options={roadmapStages}
        />
        <CopyLink label="Copy roadmap link" value={portalLink(token, { roadmap: 1 })} />
      </div>
      <div className={'vp-roadmap' + (stage ? ' vp-single' : '')}>
        {visible.map((name) => {
          const list = ideas
            .filter((idea) => idea.stage === name)
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          const id = 'vp-milestone-' + roadmapStages.indexOf(name)
          return (
            <section key={name} aria-labelledby={id} className="vp-lane">
              <h2 id={id}>
                <Stage value={name} />
                <span>{list.length}</span>
              </h2>
              {!list.length && <p className="vp-no-milestones">No public ideas in this stage yet.</p>}
              {list.map((idea) => {
                const latest = idea.updates.find((update) => update.stage === idea.stage)
                return (
                  <article key={idea.id} className="vp-road-card">
                    <h3>
                      <a href={portalLink(token, { idea: idea.id, roadmap: 1 })}>
                        {idea.title}
                        <ArrowUpRight size={16} aria-hidden="true" />
                      </a>
                    </h3>
                    <p>{idea.description}</p>
                    {latest && (
                      <div className="vp-road-update">
                        <div>
                          <Megaphone size={13} />
                          <time dateTime={latest.at}>{dateLabel(latest.at, true)}</time>
                        </div>
                        <p>{latest.body || 'Moved to ' + latest.stage.toLowerCase() + '.'}</p>
                      </div>
                    )}
                    <div className="vp-road-foot">
                      <VoteButton idea={idea} onVote={onVote} />
                      <span>
                        {idea.updates.length
                          ? idea.updates.length + (idea.updates.length === 1 ? ' update' : ' updates')
                          : 'View idea'}
                        <ChevronRight size={14} />
                      </span>
                    </div>
                  </article>
                )
              })}
            </section>
          )
        })}
      </div>
    </>
  )
}
function Board({ portal, ideas, token, onVote, watch, updates, roadmap }) {
  const [search, find] = useState('')
  const [stage, filter] = useState('')
  const [sort, order] = useState('Most votes')
  const visible = ideas
    .filter(
      (i) =>
        (!stage || i.stage === stage) &&
        (sort !== 'Your votes' || i.voted) &&
        [i.title, i.description, ...i.updates.map((u) => u.body)]
          .join(' ')
          .toLocaleLowerCase()
          .includes(search.trim().toLocaleLowerCase()),
    )
    .sort((a, b) =>
      sort === 'Newest'
        ? b.createdAt.localeCompare(a.createdAt)
        : sort === 'Most votes'
          ? b.votes - a.votes
          : b.updatedAt.localeCompare(a.updatedAt),
    )
  return (
    <>
      <Banner
        portal={
          roadmap
            ? {
                ...portal,
                title: 'Product roadmap',
                welcome:
                  'See what we’re planning, what’s in progress and what you can use today. Open an idea to read its full history.',
              }
            : updates
              ? {
                  ...portal,
                  title: 'Product updates',
                  welcome: 'Catch up on new releases and changes to the ideas you voted for.',
                }
              : portal
        }
      />
      <nav className="vp-nav" aria-label="Feedback board">
        <a href={portalLink(token)} aria-current={!updates && !roadmap ? 'page' : undefined}>
          <Lightbulb size={18} />
          Ideas <span>{ideas.length}</span>
        </a>
        <a href={portalLink(token, { roadmap: 1 })} aria-current={roadmap ? 'page' : undefined}>
          <MapIcon size={18} />
          Roadmap
        </a>
        <a href={portalLink(token, { updates: 1 })} aria-current={updates ? 'page' : undefined}>
          <Megaphone size={18} />
          Updates
        </a>
      </nav>
      <Following watch={watch} link={(idea) => portalLink(token, { idea })} />
      {roadmap ? (
        <Roadmap {...{ ideas, token, onVote }} />
      ) : updates ? (
        <UpdateFeed ideas={ideas} token={token} />
      ) : (
        <>
          {!!ideas.length && (
            <div className="vp-tools">
              <TextSearch value={search} onChange={find} placeholder="Search ideas…" />
              <Select
                aria-label="Filter by milestone"
                value={stage}
                onChange={(e) => filter(e.target.value)}
                empty="All milestones"
                options={stages.filter((value) => ideas.some((i) => i.stage === value))}
              />
              <Select
                aria-label="Order ideas"
                value={sort}
                onChange={(e) => order(e.target.value)}
                options={['Most votes', 'Newest', 'Recently updated', 'Your votes']}
              />
            </div>
          )}
          <div className="vp-ideas">
            <span className="vp-sr" aria-live="polite">
              {visible.length} ideas
            </span>
            {visible.map((idea) => (
              <IdeaCard key={idea.id} {...{ idea, token, onVote }} />
            ))}
            {!visible.length && (
              <Empty
                icon={Lightbulb}
                title={ideas.length ? 'No matching ideas' : 'Be the first to share an idea'}
                action={
                  ideas.length ? (
                    <Btn
                      onClick={() => {
                        filter('')
                        find('')
                        order('Most votes')
                      }}
                    >
                      Clear filters
                    </Btn>
                  ) : (
                    <a className="vp-btn vp-solid" href={portalLink(token, { share: 1 })}>
                      Share feedback
                    </a>
                  )
                }
              >
                {ideas.length
                  ? 'Try another search or tell the team what you need.'
                  : 'Your feedback goes directly to the team for review.'}
              </Empty>
            )}
          </div>
        </>
      )}
    </>
  )
}
function Survey({ kind, value, change, required }) {
  const [prompt, low, high] = surveys[kind]
  const start = kind === 'NPS' ? 0 : 1
  const scores = Array.from({ length: scales[kind] - start + 1 }, (_, i) => i + start)
  return (
    <fieldset className="vp-rating">
      <legend>
        {prompt}
        {!required && <span> · Optional</span>}
      </legend>
      <div className="vp-scale">
        {scores.map((score) => (
          <button
            key={score}
            type="button"
            aria-pressed={value === score}
            onClick={() => change(value === score ? null : score)}
          >
            {score}
          </button>
        ))}
      </div>
      <div className="vp-scale-labels">
        <span>{low}</span>
        <span>{high}</span>
      </div>
    </fieldset>
  )
}
function ShareForm({ token, portal, ideas, page }) {
  const [text, setText] = useState(''),
    [score, setScore] = useState(null),
    [contact, setContact] = useState(false)
  const [link, choose] = useState(page.idea || '')
  const [receipt] = useState(secret)
  const [includeContact, include] = useState(false)
  const [received, acknowledge] = useState(false)
  useEffect(() => setScore(null), [portal.survey])
  const job = useJob()
  const directSurvey = !!page.survey && portal.survey !== 'Off'
  const selected = ideas.find((idea) => idea.id === link)
  // Reuse the offline matcher against the published text alone. Suppress
  // ambiguous candidates and weak overlaps. The visitor always chooses.
  const match = useMemo(() => createMatcher(), [ideas])
  const draft = useDeferredValue(text)
  const suggestion = useMemo(() => {
    if (selected || draft.trim().length < 4) return null
    const { themeId } = match({ text: draft }, ideas)
    return themeId && ideas.find((i) => i.id === themeId)
  }, [draft, ideas, match, selected])
  function submit(e) {
    e.preventDefault()
    // A collapsed section always submits anonymously, even after browser autofill.
    const sharing = includeContact && e.currentTarget.querySelector('.vp-contact').open
    const form = sharing ? Object.fromEntries(new FormData(e.currentTarget)) : {}
    job.run(async () => {
      if (directSurvey && score == null) throw Error('Choose a rating before sending.')
      if (!text.trim() && score == null) throw Error('Please tell us a little more.')
      try {
        await visit(token, 'submit', {
          ...form,
          text,
          contact: sharing && contact,
          receipt,
          ideaId: selected?.id,
          ...(score != null ? { rating: { kind: portal.survey, value: score } } : {}),
        })
      } catch (error) {
        // A previous POST may have succeeded even if its response was lost.
        // Keep an edited draft on screen and offer the customer the original link.
        if (error.status === 409 || !error.status) {
          const existing = await visit(token, 'receipt', { receipt }).catch(() => null)
          if (existing) {
            acknowledge(true)
            throw Error(
              'We received your earlier submission. Copy any new details and add them to the receipt.',
            )
          }
        }
        throw error
      }
      location.replace(portalLink(token, { receipt }))
    })
  }
  const scale = portal.survey !== 'Off' && (
    <Survey kind={portal.survey} value={score} change={setScore} required={directSurvey} />
  )
  return (
    <form
      onSubmit={submit}
      onInvalid={(e) => e.target.closest('details')?.setAttribute('open', '')}
      className="vp-panel vp-form"
    >
      <div>
        <h1>{directSurvey ? 'Rate your experience' : 'Share feedback'}</h1>
        <p className="vp-note">
          <LockKeyhole size={15} />
          Only the {portal.brand} team sees your submission. You’ll get a private link for updates.
        </p>
      </div>
      {directSurvey && scale}
      <Field
        label={directSurvey ? 'What influenced your rating? · Optional' : 'What would you like us to know?'}
      >
        <textarea
          rows={5}
          maxLength={6000}
          required={score == null && !directSurvey}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="What were you trying to do? Tell us what helped or got in your way."
        />
      </Field>
      {selected ? (
        <div className="vp-match">
          <span>
            <Link2 size={16} />
            Linked to <b>{selected.title}</b>
          </span>
          <button type="button" onClick={() => choose('')}>
            <Unlink size={15} />
            Unlink
          </button>
        </div>
      ) : (
        suggestion &&
        draft === text && (
          <div className="vp-suggest">
            <b>Is this about an existing idea?</b>
            <button type="button" onClick={() => choose(suggestion.id)}>
              <Link2 size={15} />
              {suggestion.title}
            </button>
          </div>
        )
      )}
      {!directSurvey && scale}
      <details className="vp-contact" onToggle={(event) => include(event.currentTarget.open)}>
        <summary>
          Add contact details <span>· Optional</span>
        </summary>
        <div className="vp-contact-fields">
          <Field label="Name">
            <input name="person" autoComplete="name" maxLength={100} disabled={!includeContact} />
          </Field>
          <Field label="Company">
            <input name="company" autoComplete="organization" maxLength={120} disabled={!includeContact} />
          </Field>
        </div>
        <Field label="Email">
          <input
            name="email"
            type="email"
            autoComplete="email"
            maxLength={254}
            required={contact}
            disabled={!includeContact}
          />
        </Field>
        <label className="vp-check">
          <input type="checkbox" checked={contact} onChange={(e) => setContact(e.target.checked)} />
          The team may contact me by email about this feedback.
        </label>
        <p>Close this section to leave out your contact details.</p>
      </details>
      <ErrorBox error={job.error} />
      {received && (
        <a className="vp-back" href={portalLink(token, { receipt })}>
          Open your private receipt <ChevronRight size={15} />
        </a>
      )}
      <div className="vp-actions">
        <button type="submit" className="vp-btn vp-solid" disabled={job.busy || received}>
          <Send />
          {job.busy ? 'Sending…' : 'Send feedback'}
        </button>
        <a className="vp-back" href={portalLink(token, selected ? { idea: selected.id } : {})}>
          Cancel
        </a>
      </div>
    </form>
  )
}

function Thread({ thread, team = false }) {
  return (
    <div className="vp-thread">
      <div className="vp-caption">
        <CircleCheck size={15} />
        Received <time dateTime={thread.createdAt}>{timeLabel(thread.createdAt)}</time>
      </div>
      {thread.messages.map(({ side, status, body, at }, i) => (
        <article key={i} className={side === 'customer' ? 'vp-from-customer' : ''}>
          <div className="vp-caption">
            <b>{side === 'team' ? 'Product team' : team ? 'Customer' : 'You'}</b>
            <time dateTime={at}>{timeLabel(at)}</time>
          </div>
          <p>{body}</p>
          {side === 'team' && <span>{status}</span>}
        </article>
      ))}
    </div>
  )
}

function Receipt({ token, receipt }) {
  const [thread, set] = useState(null)
  const [error, warn] = useState('')
  const [body, write] = useState('')
  const [nonce, renew] = useState(secret)
  const job = useJob()
  const request = useRef(0)
  async function latest() {
    const id = ++request.current
    try {
      const result = await visit(token, 'receipt', { receipt })
      if (id === request.current) {
        set(result)
        warn('')
      }
    } catch (e) {
      if (id === request.current) {
        if (e.status === 404) set(null)
        warn(e.message)
      }
    }
  }
  useEffect(() => {
    latest()
    const check = () => {
      if (!document.hidden) latest()
    }
    const timer = setInterval(check, 30000)
    window.addEventListener('focus', check)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', check)
      request.current++
    }
  }, [])
  return (
    <div className="vp-panel vp-form">
      <div className="vp-receipt-head">
        <LockKeyhole size={20} />
        <span>Private receipt</span>
        {thread && <b>{thread.status}</b>}
      </div>
      <h1>{thread ? 'Thanks for your feedback' : 'Your feedback'}</h1>
      <ErrorBox error={error} />
      {!thread && !error && <p role="status">Looking up your receipt…</p>}
      {!thread && error && (
        <button type="button" className="vp-btn" onClick={latest}>
          Try again
        </button>
      )}
      {thread && (
        <>
          <div className="vp-keep">
            <p>
              <b>Save this link to check for updates.</b> Anyone with it can read or add replies. Your
              original submission and contact details stay hidden. No email is sent.
            </p>
            <div className="vp-actions">
              <CopyLink label="Copy private link" value={portalLink(token, { receipt })} />
              <DownloadReceipt url={portalLink(token, { receipt })} />
            </div>
          </div>
          {thread.idea && (
            <section className="vp-progress">
              <div className="vp-subhead">
                <h2>Linked idea</h2>
                <Stage value={thread.idea.stage} />
              </div>
              <a href={portalLink(token, { idea: thread.idea.id })} target="_blank" rel="noopener noreferrer">
                {thread.idea.title}
                <ArrowUpRight size={16} />
              </a>
              {thread.idea.latest && <p>{thread.idea.latest}</p>}
            </section>
          )}
          <div className="vp-subhead">
            <h2>Conversation</h2>
            <button type="button" onClick={latest}>
              <RefreshCw size={14} />
              Refresh
            </button>
          </div>
          <Thread thread={thread} />
          {!!thread.confirmation && (
            <section className="vp-result">
              {thread.confirmation.state === 'Awaiting confirmation' ? (
                <>
                  <h2>Did this fix your issue?</h2>
                  <p>
                    Tell the product team on this private receipt. If you’re still affected, we’ll put your
                    report back under review.
                  </p>
                  <div>
                    {['Confirmed fixed', 'Still affected'].map((answer) => (
                      <button
                        key={answer}
                        type="button"
                        className="vp-btn"
                        disabled={job.busy}
                        onClick={() =>
                          job.run(async () => {
                            const result = await visit(token, 'confirmation', {
                              receipt,
                              version: thread.confirmation.version,
                              answer,
                            })
                            request.current++
                            set(result)
                            warn('')
                          })
                        }
                      >
                        {answer === 'Confirmed fixed' ? 'Yes, it’s fixed' : 'I’m still affected'}
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <p role="status">
                  {thread.confirmation.state === 'Confirmed fixed'
                    ? 'Thanks for confirming the fix.'
                    : 'Your report is back under review. You can add details below.'}
                </p>
              )}
            </section>
          )}
          <form
            className="vp-form"
            onSubmit={(e) => {
              e.preventDefault()
              job.run(async () => {
                const result = await visit(token, 'reply', { receipt, body, nonce })
                request.current++
                set(result)
                write('')
                renew(secret())
                warn('')
              })
            }}
          >
            <Field label="Add a detail or question">
              <textarea
                rows={3}
                maxLength={2000}
                required
                value={body}
                onChange={(e) => write(e.target.value)}
                placeholder="Leave a message for the team. Avoid sensitive information."
              />
            </Field>
            <ErrorBox error={job.error} />
            <div className="vp-actions">
              <button type="submit" className="vp-btn vp-solid" disabled={job.busy || !body.trim()}>
                <Send />
                Send message
              </button>
            </div>
          </form>
        </>
      )}
    </div>
  )
}

export function CustomerPortal({ token }) {
  return <CustomerSession key={token} token={token} />
}
function CustomerSession({ token }) {
  const [visitor] = useState(() => voter(token))
  const [board, set] = useState(null)
  const [page, route] = useState(readPage)
  const [error, warn] = useState('')
  const main = useRef(null)
  const version = useRef(0)
  const loaded = useRef(0)
  const { portal, ideas = [] } = board || {}
  const watch = useFollowing(token, ideas, page.receipt || page.share || page.survey ? null : page.idea)
  async function reload() {
    const current = ++version.current
    try {
      const result = await visit(token, 'board', { visitor })
      if (current === version.current) {
        set(result)
        warn('')
        loaded.current = Date.now()
      }
    } catch (e) {
      if (current === version.current) {
        if (e.status === 404) set(null)
        warn(e.message)
      }
    }
  }
  useEffect(() => {
    const read = () => {
      route(readPage())
      window.scrollTo(0, 0)
      main.current?.focus({ preventScroll: true })
    }
    const refresh = () => {
      if (Date.now() - loaded.current > 15000) reload()
    }
    window.addEventListener('hashchange', read)
    window.addEventListener('focus', refresh)
    reload()
    return () => {
      version.current++
      window.removeEventListener('hashchange', read)
      window.removeEventListener('focus', refresh)
    }
  }, [token])
  useEffect(() => {
    document.title = portal ? portal.brand + ' · Feedback' : 'Feedback'
  }, [portal?.brand])
  async function onVote(idea) {
    const updated = await visit(token, 'vote', { visitor, ideaId: idea.id, voted: !idea.voted })
    try {
      localStorage.setItem('sonora-vote:' + token, visitor)
    } catch {}
    version.current++
    set(
      (old) => old && { ...old, ideas: old.ideas.map((i) => (i.id === idea.id ? { ...i, ...updated } : i)) },
    )
  }
  if (!portal)
    return (
      <div className="vp-root">
        <div className="vp-loading" role="main">
          {error ? (
            <>
              <h1>Feedback portal unavailable</h1>
              <ErrorBox error={error} />
              <Btn icon={RefreshCw} onClick={reload}>
                Try again
              </Btn>
            </>
          ) : (
            <p role="status">Loading feedback…</p>
          )}
        </div>
      </div>
    )
  const active = ideas.find((i) => i.id === page.idea)
  const form = page.share || page.survey
  const subpage = form || page.receipt || page.idea
  return (
    <div className="vp-root" data-tone={portal.accent}>
      <div className="vp-sheet">
        <header className="vp-header">
          <a href={portalLink(token)} className="vp-brand">
            <span aria-hidden="true">{[...portal.brand][0]?.toUpperCase()}</span>
            {portal.brand}
          </a>
          {!form && !page.receipt && (
            <a className="vp-btn vp-solid" href={portalLink(token, { share: 1 })}>
              <Plus />
              Share feedback
            </a>
          )}
        </header>
        {portal.demo && (
          <p className="vp-demo">Demo with sample ideas and votes. Use fictional details only.</p>
        )}
        <div role="main" ref={main} tabIndex={-1} className={subpage ? 'vp-inner' : 'vp-content'}>
          {subpage && (
            <a
              className="vp-back"
              href={portalLink(token, page.roadmap ? { roadmap: 1 } : page.updates ? { updates: 1 } : {})}
            >
              <ArrowLeft size={16} />
              {page.roadmap ? 'Back to roadmap' : page.updates ? 'Back to updates' : 'All ideas'}
            </a>
          )}
          <ErrorBox error={error} />
          {page.receipt ? (
            <Receipt key={page.receipt} token={token} receipt={page.receipt} />
          ) : form ? (
            <ShareForm key={page.idea + ':' + form} {...{ page, portal, token, ideas }} />
          ) : page.idea ? (
            active ? (
              <div className="vp-details">
                <IdeaCard idea={active} token={token} watch={watch} detail onVote={onVote} />
                <h2>Updates from the team</h2>
                <Updates ideas={[active]} token={token} detail />
              </div>
            ) : (
              <Empty title="Idea unavailable">Choose another idea from the board.</Empty>
            )
          ) : (
            <Board
              {...{ portal, ideas, token, onVote, watch }}
              updates={!!page.updates && !page.roadmap}
              roadmap={!!page.roadmap}
            />
          )}
        </div>
        <footer className="vp-footer">
          <img src="/heardoften.svg" width="17" height="17" alt="" />
          Feedback powered by Heard Often
        </footer>
      </div>
    </div>
  )
}

// The portal workspace is authenticated. Public pages above never mount the team session.
function Confirm({ checked, change, children }) {
  return (
    <label className="vp-check vp-confirm">
      <input type="checkbox" required checked={checked} onChange={(e) => change(e.target.checked)} />
      <span>{children}</span>
    </label>
  )
}
function FormFooter({ job, onClose, label, disabled = false }) {
  return (
    <div className="foot">
      <Btn onClick={onClose} disabled={job.busy}>
        Cancel
      </Btn>
      <Btn type="submit" kind="primary" busy={job.busy} disabled={disabled}>
        {label}
      </Btn>
    </div>
  )
}
function Settings({ data, close, submit }) {
  const [value, set] = useState(data.portal)
  const [ready, confirm] = useState(false)
  const job = useJob()
  const change = (patch) => {
    set({ ...value, ...patch })
    confirm(false)
  }
  const bind = (key) => ({ value: value[key], onChange: (e) => change({ [key]: e.target.value }) })
  return (
    <Modal title="Portal settings" onClose={close} wide>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          job.run(() =>
            submit(
              '/portal',
              { ...value, reviewed: ready },
              value.enabled ? 'Portal settings published' : 'Portal paused',
              'PATCH',
            ),
          )
        }}
      >
        <div className="formbody">
          <label className="vp-check vp-switch">
            <input
              type="checkbox"
              checked={value.enabled}
              onChange={(e) => change({ enabled: e.target.checked })}
            />
            <span>
              <b>Enable customer portal</b>
              <small>
                Anyone with the link can view ideas and send feedback. Pausing also suspends private receipts.
              </small>
            </span>
          </label>
          <div className="formgrid">
            <Field label="Public brand">
              <input required maxLength={60} {...bind('brand')} />
            </Field>
            <Field label="Accent">
              <Select options={data.colors} {...bind('accent')} />
            </Field>
            <Field wide label="Headline">
              <input required maxLength={100} {...bind('title')} />
            </Field>
            <Field wide label="Welcome message">
              <textarea rows={2} required maxLength={400} {...bind('welcome')} />
            </Field>
            <Field
              wide
              label="Optional rating question"
              help={surveys[value.survey]?.[0] || 'Collect written feedback only.'}
            >
              <Select
                {...bind('survey')}
                options={[
                  { value: 'Off', label: 'Off' },
                  { value: 'CSAT', label: 'Satisfaction · CSAT (1–5)' },
                  { value: 'NPS', label: 'Likelihood to recommend · NPS (0–10)' },
                  { value: 'CES', label: 'Ease of use · CES (1–7)' },
                ]}
              />
            </Field>
          </div>
          <Banner portal={value} compact />
          {value.enabled && (
            <Confirm checked={ready} change={confirm}>
              I’ve reviewed the branding and welcome text for public use.
            </Confirm>
          )}
          <ErrorBox error={job.error} />
        </div>
        <FormFooter
          job={job}
          onClose={close}
          label={value.enabled ? 'Save and publish' : data.portal.enabled ? 'Pause portal' : 'Save settings'}
          disabled={value.enabled && !ready}
        />
      </form>
    </Modal>
  )
}
function IdeaEditor({ data, initial, close, submit }) {
  const { themes, byId } = useApp()
  const job = useJob()
  const [value, set] = useState(() => ({
    themeId: initial?.themeId || '',
    title: initial?.title || '',
    description: initial?.description || '',
    stage: initial?.stage || data.stages[0],
    visible: initial?.visible ?? true,
    version: initial?.version,
    hiddenUpdates: initial?.updates?.filter((update) => update.hidden).map((update) => update.id) || [],
    update: '',
  }))
  const [ready, confirm] = useState(false)
  const change = (patch) => {
    set({ ...value, ...patch })
    confirm(false)
  }
  const bind = (key) => ({ value: value[key], onChange: (e) => change({ [key]: e.target.value }) })
  const eligible = themes.filter((t) => !data.ideas.some((i) => i.themeId === t.id))
  const editing = !!initial?.id
  const action = value.visible
    ? editing
      ? 'Publish changes'
      : 'Publish idea'
    : initial?.visible
      ? 'Hide idea'
      : 'Save draft'
  return (
    <Modal title={editing ? 'Edit portal idea' : 'Publish idea'} onClose={close} wide>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          job.run(() =>
            submit(
              editing ? '/portal/ideas/' + initial.id : '/portal/ideas',
              { ...value, reviewed: ready },
              value.visible
                ? data.portal.enabled
                  ? 'Idea published'
                  : 'Idea ready for when the portal opens'
                : 'Idea saved privately',
              editing ? 'PATCH' : 'POST',
            ),
          )
        }}
      >
        <div className="formbody">
          <div className="vp-private">
            <LockKeyhole size={16} />
            {editing ? (
              <p>
                Linked privately to <b>{byId[value.themeId]?.title || 'Archived theme'}</b>
              </p>
            ) : (
              <Field
                label="Internal theme"
                help="The theme, private notes and original reports stay inside Heard Often."
              >
                <Select
                  required
                  options={themeOptions(eligible)}
                  empty="Choose a theme"
                  {...bind('themeId')}
                />
              </Field>
            )}
          </div>
          {!editing && !eligible.length ? (
            <p>Every active theme already has an idea. Create a new theme or edit a published idea.</p>
          ) : (
            <>
              <Field label="Public title">
                <input
                  required
                  maxLength={120}
                  placeholder="What will customers be able to do?"
                  {...bind('title')}
                />
              </Field>
              <Field label="Public description">
                <textarea
                  required
                  rows={3}
                  maxLength={1200}
                  placeholder="Describe the change in customer language. Leave out names, quotes and ticket details."
                  {...bind('description')}
                />
              </Field>
              <Field
                label="Public milestone"
                help="Changes to internal work status never appear automatically."
              >
                <Select options={data.stages} {...bind('stage')} />
              </Field>
              <Field
                label="Public update · Optional"
                help="Each update becomes part of the idea’s visible history."
              >
                <textarea
                  rows={2}
                  maxLength={1600}
                  placeholder="What’s new since the last update?"
                  {...bind('update')}
                />
              </Field>
              {!!initial?.updates?.length && (
                <details className="vp-history">
                  <summary>Review earlier updates ({initial.updates.length})</summary>
                  <p>
                    Uncheck an update to hide it from the board, feed and linked receipts. A milestone stays
                    public until you change it above.
                  </p>
                  {initial.updates.map((update) => (
                    <label key={update.id} className="vp-check">
                      <input
                        type="checkbox"
                        checked={!value.hiddenUpdates.includes(update.id)}
                        onChange={(e) =>
                          change({
                            hiddenUpdates: e.target.checked
                              ? value.hiddenUpdates.filter((id) => id !== update.id)
                              : [...value.hiddenUpdates, update.id],
                          })
                        }
                      />
                      <span>
                        <b>{update.stage}</b> · {timeLabel(update.at)}
                        <span>{update.body || 'Milestone change'}</span>
                      </span>
                    </label>
                  ))}
                </details>
              )}
              <label className="vp-check">
                <input
                  type="checkbox"
                  checked={value.visible}
                  onChange={(e) => change({ visible: e.target.checked })}
                />
                Show this idea and its history on the portal
              </label>
              {value.visible && (
                <Confirm checked={ready} change={confirm}>
                  I’ve reviewed the public text and updates. They’re safe for anyone with the portal link.
                </Confirm>
              )}
              {!data.portal.enabled && (
                <p className="vp-warning">
                  The portal is paused. Visible ideas will appear when an admin enables it.
                </p>
              )}
            </>
          )}
          <ErrorBox error={job.error} />
        </div>
        <FormFooter
          job={job}
          onClose={close}
          label={action}
          disabled={(!editing && !eligible.length) || (value.visible && !ready)}
        />
      </form>
    </Modal>
  )
}

function Respond({ data, item, entry, close, submit }) {
  const { edit, go } = useApp()
  const [thread, set] = useState()
  const [status, change] = useState(entry.status)
  const [body, write] = useState('')
  const [ready, confirm] = useState(false)
  const [error, warn] = useState('')
  const [attempt, reload] = useState(0)
  const job = useJob()
  const path = '/portal/submissions/' + entry.feedbackId
  useEffect(() => {
    let current = true
    warn('')
    api(path)
      .then((result) => {
        if (current) {
          set(result)
          change(result.status)
          confirm(false)
          job.setError('')
        }
      })
      .catch((e) => {
        if (current) warn(e.message)
      })
    return () => {
      current = false
    }
  }, [path, attempt])
  return (
    <Modal title="Private conversation" onClose={close} wide>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          job.run(() =>
            submit(
              path + '/reply',
              { body, status, version: thread.version, reviewed: ready },
              'Reply posted to the private receipt',
            ),
          )
        }}
      >
        <div className="formbody">
          {item && (
            <div className="vp-original">
              <div className="vp-subhead">
                <b>
                  {item.person || item.email || 'Anonymous'}
                  {item.company ? ' · ' + item.company : ''}
                </b>
                <Btn
                  kind="text"
                  icon={ArrowUpRight}
                  onClick={() => {
                    close()
                    go('feedback', {}, ['feedback', entry.feedbackId])
                  }}
                >
                  Open feedback
                </Btn>
              </div>
              <p>{item.text}</p>
            </div>
          )}
          <ErrorBox error={error} />
          {!thread && !error && <p role="status">Loading conversation…</p>}
          {thread && (
            <>
              {thread.idea && (
                <div className="vp-match">
                  <span>
                    <Link2 size={15} />
                    Customer linked this report to <b>{thread.idea.title}</b>
                  </span>
                  <Stage value={thread.idea.stage} />
                </div>
              )}
              <Thread thread={thread} team />
              {edit && (
                <>
                  {status === 'Resolved' && (
                    <div className="notice">
                      The customer can confirm the fix on this receipt. If they’re still affected, the report
                      returns to review. Follow-up dates stay separate.
                    </div>
                  )}
                  <Field label="Status on customer receipt">
                    <Select
                      options={data.receiptStates}
                      value={status}
                      onChange={(e) => {
                        change(e.target.value)
                        confirm(false)
                      }}
                    />
                  </Field>
                  <Field
                    label="Reply to customer"
                    help="Anyone with the private receipt can read your reply. This won’t send an email or change the team’s follow-up field."
                  >
                    <textarea
                      required
                      rows={3}
                      maxLength={2000}
                      value={body}
                      onChange={(e) => {
                        write(e.target.value)
                        confirm(false)
                      }}
                      placeholder="Share an update or ask for a little more detail."
                    />
                  </Field>
                  <Confirm checked={ready} change={confirm}>
                    I’ve reviewed this message for the customer.
                  </Confirm>
                  {!data.portal.enabled && (
                    <p className="vp-warning">The customer will see your reply when the portal reopens.</p>
                  )}
                </>
              )}
              <ErrorBox error={job.error} />
            </>
          )}
          {(error || job.error) && (
            <Btn icon={RefreshCw} onClick={() => reload((x) => x + 1)}>
              Refresh conversation
            </Btn>
          )}
        </div>
        {edit && thread ? (
          <FormFooter job={job} onClose={close} label="Post reply" disabled={!ready || !body.trim()} />
        ) : (
          <div className="foot">
            <Btn onClick={close}>Close</Btn>
          </div>
        )}
      </form>
    </Modal>
  )
}

import { QRButton } from './qr.jsx'
function ShareTools({ portal }) {
  const [mode, choose] = useState('board')
  const [side, position] = useState('right')
  const [customLabel, label] = useState('')
  const { auth } = useApp()
  const defaultLabel =
    { roadmap: 'View roadmap', updates: 'What’s new', survey: 'Rate your experience' }[mode] ||
    'Give feedback'
  const buttonLabel = customLabel.trim() || defaultLabel
  const encodedLabel = buttonLabel
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
  const url = portalLink(portal.token, mode === 'board' ? {} : { [mode === 'form' ? 'share' : mode]: 1 })
  const snippet =
    '<script defer src="' +
    location.origin +
    '/heardoften-widget.js" data-portal="' +
    portal.token +
    '" data-mode="' +
    mode +
    '" data-side="' +
    side +
    '" data-tone="' +
    portal.accent +
    '" data-label="' +
    encodedLabel +
    '"></script>'
  return (
    <div className="vp-share-tools">
      <section className="panel">
        <h2>
          <Link2 size={18} />
          Share a link
        </h2>
        <p>
          Invite people to vote, follow the roadmap or share private feedback. Visitors don’t need a teammate
          account.
        </p>
        <Field label="Where should people land?">
          <Select
            value={mode}
            onChange={(e) => choose(e.target.value)}
            options={[
              { value: 'board', label: 'Idea board' },
              { value: 'roadmap', label: 'Product roadmap' },
              { value: 'updates', label: 'Product updates' },
              { value: 'form', label: 'Private feedback form' },
              ...(portal.survey === 'Off' ? [] : [{ value: 'survey', label: portal.survey + ' survey' }]),
            ]}
          />
        </Field>
        <Field label="Customer link">
          <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
        </Field>
        <div className="vp-actions">
          <CopyButton value={url}>Copy link</CopyButton>
          {portal.enabled && <QRButton url={url} title={portal.title} />}
          {portal.enabled && (
            <a className="btn" href={url} target="_blank" rel="noopener noreferrer">
              <ExternalLink />
              Preview
            </a>
          )}
        </div>
      </section>
      <section className="panel">
        <h2>
          <Code2 size={18} />
          Add a feedback button
        </h2>
        <p>
          Place this script in your site. It opens the selected destination in a new tab. No API key is
          needed.
        </p>
        <div className="formgrid">
          <Field label="Button label">
            <input
              maxLength={44}
              placeholder={defaultLabel}
              value={customLabel}
              onChange={(e) => label(e.target.value)}
            />
          </Field>
          <Field label="Button position">
            <Select
              value={side}
              onChange={(e) => position(e.target.value)}
              options={[
                { value: 'right', label: 'Bottom right' },
                { value: 'left', label: 'Bottom left' },
              ]}
            />
          </Field>
        </div>
        <div className="vp-widget-preview" data-tone={portal.accent} data-side={side} aria-hidden="true">
          <span>
            <MessageCircle size={18} />
            {buttonLabel}
          </span>
        </div>
        <Field label="Embed code">
          <textarea
            className="vp-code"
            rows={4}
            readOnly
            value={snippet}
            onFocus={(e) => e.currentTarget.select()}
          />
        </Field>
        <div className="vp-actions">
          <CopyButton value={snippet}>Copy embed code</CopyButton>
        </div>
      </section>
      {(auth.demo || ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)) && (
        <p className="vp-warning">
          {auth.demo ? 'Demo links are for local testing with fictional data. ' : ''}Use a reachable HTTPS
          team server before sharing outside this device.
        </p>
      )}
    </div>
  )
}

function IdeaList({ data, show }) {
  const { byId, edit, openTheme, go } = useApp()
  const [query, search] = useState('')
  const [mode, filter] = useState('All ideas')
  const [sort, order] = useState('Recently updated')
  const reports = useMemo(() => {
    const counts = new Map()
    for (const { ideaId } of data.submissions) if (ideaId) counts.set(ideaId, (counts.get(ideaId) || 0) + 1)
    return counts
  }, [data.submissions])
  const ideas = data.ideas
    .filter(
      (i) =>
        (mode === 'All ideas' || (mode === 'Hidden' ? !i.visible : i.visible)) &&
        [i.title, i.description, byId[i.themeId]?.title]
          .join(' ')
          .toLocaleLowerCase()
          .includes(query.trim().toLocaleLowerCase()),
    )
    .sort((a, b) =>
      sort === 'Most votes'
        ? b.votes - a.votes
        : sort === 'Most reports'
          ? (reports.get(b.id) || 0) - (reports.get(a.id) || 0)
          : b.updatedAt.localeCompare(a.updatedAt),
    )
  return (
    <>
      <div className="vp-queue-tools">
        <TextSearch value={query} onChange={search} placeholder="Search public ideas or internal themes…" />
        <Select
          value={mode}
          onChange={(e) => filter(e.target.value)}
          aria-label="Idea visibility"
          options={['All ideas', 'Visible', 'Hidden']}
        />
        <Select
          value={sort}
          onChange={(e) => order(e.target.value)}
          aria-label="Sort portal ideas"
          options={['Recently updated', 'Most votes', 'Most reports']}
        />
        {edit && (
          <Btn kind="primary" icon={Plus} onClick={() => show({ type: 'idea' })}>
            Publish idea
          </Btn>
        )}
      </div>
      <div className="panel vp-list">
        {!ideas.length && (
          <Empty
            icon={Lightbulb}
            title={data.ideas.length ? 'No matching ideas' : 'Publish an idea from a theme'}
          >
            {data.ideas.length
              ? 'Try a different title or visibility.'
              : 'Only the version you write for customers appears here. Internal feedback stays private.'}
          </Empty>
        )}
        {ideas.map((i) => (
          <article key={i.id}>
            <div className="vp-count">
              <ArrowUp size={15} />
              <b>
                {fmt(i.votes)}
                <span className="vp-sr"> votes</span>
              </b>
            </div>
            <div className="vp-summary">
              <div className="vp-line">
                <h3>{i.title}</h3>
                {!i.visible && (
                  <span>
                    <EyeOff size={13} />
                    Hidden
                  </span>
                )}
              </div>
              <div className="vp-caption">
                {byId[i.themeId] && (
                  <button type="button" onClick={() => openTheme(i.themeId)}>
                    <Link2 size={13} />
                    {byId[i.themeId].title}
                  </button>
                )}
                {reports.has(i.id) && (
                  <button type="button" onClick={() => go('collect', { tab: 'private', scope: i.id })}>
                    <LockKeyhole size={13} />
                    {fmt(reports.get(i.id))} {reports.get(i.id) === 1 ? 'private report' : 'private reports'}
                  </button>
                )}
                <span>
                  {i.updates.length} {i.updates.length === 1 ? 'update' : 'updates'}
                </span>
                <time dateTime={i.updatedAt}>{ago(i.updatedAt)}</time>
              </div>
            </div>
            <Stage value={i.stage} />
            <div className="vp-actions">
              {i.visible && data.portal.enabled && (
                <CopyButton kind="small" value={portalLink(data.portal.token, { idea: i.id })}>
                  Link
                </CopyButton>
              )}
              {edit && (
                <Btn
                  kind="small"
                  aria-label={'Edit ' + i.title}
                  icon={PencilLine}
                  onClick={() => show({ type: 'idea', initial: i })}
                >
                  Edit
                </Btn>
              )}
            </div>
          </article>
        ))}
      </div>
    </>
  )
}
function Submissions({ data, items, show }) {
  const { edit, filters, setFilters } = useApp()
  const [query, search] = useState('')
  const [mode, filter] = useState('All feedback')
  const ideas = useMemo(() => new Map(data.ideas.map((i) => [i.id, i.title])), [data.ideas])
  const scope = filters.scope === 'unlinked' || ideas.has(filters.scope) ? filters.scope : ''
  const rows = data.submissions.filter((r) => {
    const f = items.get(r.feedbackId)
    if (scope && (scope === 'unlinked' ? !!r.ideaId : r.ideaId !== scope)) return false
    if (['Still affected', 'Awaiting confirmation', 'Confirmed fixed'].includes(mode) && r.outcome !== mode)
      return false
    if ((mode === 'Needs reply' && !r.awaiting) || (mode === 'Replied' && r.awaiting)) return false
    return [f?.text, f?.company, f?.person, f?.email, r.status, ideas.get(r.ideaId)]
      .join(' ')
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase())
  })
  return (
    <>
      <div className="vp-queue-tools">
        <TextSearch value={query} onChange={search} placeholder="Search private feedback or a customer…" />
        <Select
          value={mode}
          onChange={(e) => filter(e.target.value)}
          aria-label="Conversation state"
          options={[
            'All feedback',
            'Needs reply',
            'Replied',
            'Awaiting confirmation',
            'Confirmed fixed',
            'Still affected',
          ]}
        />
        <Select
          value={scope}
          onChange={(e) => setFilters({ tab: 'private', scope: e.target.value })}
          aria-label="Linked portal idea"
          empty="All ideas"
          options={[
            { value: 'unlinked', label: 'No linked idea' },
            ...data.ideas.map((i) => ({ value: i.id, label: i.title })),
          ]}
        />
      </div>
      {scope && (
        <div className="vp-report-filter">
          <b>{scope === 'unlinked' ? 'No linked idea' : ideas.get(scope)}</b>
          <span>
            {fmt(rows.length)} {rows.length === 1 ? 'report' : 'reports'}
          </span>
          <Btn kind="text" onClick={() => setFilters({ tab: 'private' })}>
            Clear idea filter
          </Btn>
        </div>
      )}
      <div className="panel vp-list">
        {!rows.length && (
          <Empty
            icon={MessagesSquare}
            title={data.submissions.length ? 'No matching messages' : 'No private feedback yet'}
          >
            {data.submissions.length
              ? 'Try another name or conversation state.'
              : 'Reports sent from this portal appear here and in the feedback inbox.'}
          </Empty>
        )}
        {rows.map((entry) => {
          const item = items.get(entry.feedbackId)
          return (
            <article key={entry.feedbackId}>
              <div className="vp-summary">
                <div className="vp-line">
                  <h3>
                    {item?.person || item?.email || 'Anonymous'}
                    {item?.company ? ' · ' + item.company : ''}
                  </h3>
                  {entry.awaiting && <span className="vp-needs-reply">Needs reply</span>}
                </div>
                <p>{item?.text || 'Feedback received'}</p>
                <div className="vp-caption">
                  <span>{entry.status}</span>
                  {entry.outcome && <b>{entry.outcome}</b>}
                  {ideas.has(entry.ideaId) && (
                    <span>
                      <Link2 size={13} />
                      {ideas.get(entry.ideaId)}
                    </span>
                  )}
                  <span>
                    {entry.messages} {entry.messages === 1 ? 'reply' : 'replies'}
                  </span>
                  <time dateTime={entry.updatedAt}>{ago(entry.updatedAt)}</time>
                </div>
              </div>
              <Btn kind="small" icon={MessageCircle} onClick={() => show({ type: 'respond', entry })}>
                {edit ? 'Reply' : 'View'}
              </Btn>
            </article>
          )
        })}
      </div>
    </>
  )
}

export function PortalAdmin() {
  const { admin, edit, all, refresh, filters, setFilters, save, auth } = useApp()
  const [data, set] = useState(null)
  const [error, warn] = useState('')
  const [modal, show] = useState(null)
  const tab = filters.respond
    ? 'private'
    : filters.publish
      ? 'board'
      : ['private', 'share'].includes(filters.tab)
        ? filters.tab
        : 'board'
  const switchTo = (next) => setFilters(next === 'board' ? {} : { tab: next })
  const items = useMemo(
    () => new Map(all.filter((f) => f.source === 'Customer portal').map((f) => [f.id, f])),
    [all],
  )
  const latest = useRef(0)
  const handled = useRef(null)
  const intent = filters.respond || filters.publish
  async function reload() {
    const id = ++latest.current
    try {
      const result = await api('/portal')
      if (latest.current === id) {
        set(result)
        warn('')
      }
    } catch (e) {
      if (latest.current === id) warn(e.message)
    }
  }
  useEffect(() => {
    reload()
    const check = () => {
      if (!document.hidden) reload()
    }
    const timer = setInterval(check, 30000)
    window.addEventListener('focus', check)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', check)
      latest.current++
    }
  }, [])
  useEffect(() => {
    if (!data || !intent) {
      handled.current = null
      return
    }
    if (handled.current === intent) return
    handled.current = intent
    if (filters.respond) {
      const entry = data.submissions.find((r) => r.feedbackId === filters.respond)
      if (entry) show({ type: 'respond', entry })
      else warn('This report has no customer receipt.')
    } else if (edit) {
      show({
        type: 'idea',
        initial: data.ideas.find((i) => i.themeId === filters.publish) || { themeId: filters.publish },
      })
    }
  }, [data, intent, edit])
  function close() {
    show(null)
    if (intent) switchTo(tab)
  }
  async function submit(...args) {
    let result
    try {
      result = await save(...args)
    } catch (e) {
      if (e.status === 409) await reload()
      throw e
    }
    latest.current++
    set(result)
    warn('')
    close()
  }
  const props = { data, close, submit }
  const portal = data?.portal
  const visible = data?.ideas.filter((i) => i.visible) || []
  const pending = data?.submissions.filter((r) => r.awaiting).length || 0
  return (
    <div className="vp-admin">
      <Header title="Customer portal" sub="Collect ideas, publish updates and reply privately.">
        {portal && admin && (
          <Btn icon={Settings2} onClick={() => show({ type: 'settings' })}>
            Portal settings
          </Btn>
        )}
        {portal?.enabled && (
          <a
            className="btn primary"
            href={portalLink(portal.token)}
            target="_blank"
            rel="noopener noreferrer"
          >
            <ExternalLink />
            Open portal
          </a>
        )}
      </Header>
      <ErrorBox error={error} />
      {error && (
        <Btn
          onClick={() => {
            reload()
            refresh()
          }}
          icon={RefreshCw}
        >
          Refresh
        </Btn>
      )}
      {!data && !error && <p role="status">Loading portal…</p>}
      {data && (
        <>
          <section className="vp-admin-banner" data-tone={portal.accent}>
            <div className="vp-summary">
              <div className="vp-line">
                <span className={portal.enabled ? 'vp-live' : ''}>
                  <Globe2 size={14} />
                  {portal.enabled ? 'Live' : 'Paused'}
                </span>
                <b>{portal.brand}</b>
                {auth.demo && <small>Sample data</small>}
              </div>
              <h2>{portal.title}</h2>
              <p>
                {portal.enabled
                  ? fmt(visible.length) +
                    ' visible ideas · ' +
                    fmt(visible.reduce((n, i) => n + i.votes, 0)) +
                    ' votes · ' +
                    fmt(data.submissions.length) +
                    ' private submissions'
                  : 'Public links and private receipts are paused. ' +
                    (admin
                      ? 'Enable the portal in settings when you’re ready.'
                      : 'An admin can enable the portal.')}
              </p>
              <div className="vp-actions">
                {portal.enabled && (
                  <CopyButton kind="small" value={portalLink(portal.token)}>
                    Copy portal link
                  </CopyButton>
                )}
                {portal.enabled ? (
                  <a
                    className="btn small"
                    href={portalLink(portal.token, { roadmap: 1 })}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <MapIcon />
                    Open roadmap
                  </a>
                ) : (
                  <Btn kind="small" icon={Code2} onClick={() => switchTo('share')}>
                    Set up sharing
                  </Btn>
                )}
              </div>
            </div>
            <Planet />
          </section>
          <div className="tabs vp-admin-tabs">
            {[
              ['board', 'Ideas', data.ideas.length],
              ['private', 'Private feedback', pending ? pending + ' awaiting' : data.submissions.length],
              ['share', 'Share & embed'],
            ].map(([id, label, count]) => (
              <button
                type="button"
                key={id}
                className={tab === id ? 'active' : ''}
                aria-pressed={tab === id}
                onClick={() => switchTo(id)}
              >
                {label}
                {count !== undefined && <span>{count}</span>}
              </button>
            ))}
          </div>
          {tab === 'board' ? (
            <IdeaList {...{ data, show }} />
          ) : tab === 'private' ? (
            <Submissions {...{ data, items, show }} />
          ) : (
            <ShareTools portal={portal} />
          )}
          {modal?.type === 'settings' && admin && <Settings {...props} />}
          {modal?.type === 'idea' && edit && <IdeaEditor {...props} initial={modal.initial} />}
          {modal?.type === 'respond' && (
            <Respond {...props} entry={modal.entry} item={items.get(modal.entry.feedbackId)} />
          )}
        </>
      )}
    </div>
  )
}
