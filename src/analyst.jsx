import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  ArrowDown,
  ChevronRight,
  FileDown,
  Heart,
  MessageCircleQuestion,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Telescope,
  TrendingUp,
  TriangleAlert,
  X,
} from 'lucide-react'
import {
  useApp,
  api,
  Header,
  Btn,
  IconBtn,
  CopyButton,
  Empty,
  ErrorBox,
  Modal,
  Select,
  TextSearch,
  SourceIcon,
  ThemeIcon,
  Sentiment,
  sentimentColors,
  dateLabel,
  fmt,
  group,
  useJob,
} from './ui.jsx'
import { Chips, DateButton, FilterButton } from './filters.jsx'
import { dateWindow, fields, filterItems, keyText } from '../shared/model.js'
import { accountIndex, accountKey } from '../shared/accounts.js'
import { band } from '../shared/ratings.js'
import './analyst.css'

const quantity = (count, singular, plural = singular + 's') =>
  fmt(count) + ' ' + (count === 1 ? singular : plural)
const delta = (n) => (n > 0 ? '+' + fmt(n) : fmt(n))
const share = (value, total) => (total ? Number(((100 * value) / total).toFixed(1)) + '%' : '—')
const providerLabels = {
  'mini-codex': 'T3 Mini · Codex',
  'mini-claude': 'T3 Mini · Claude',
  openrouter: 'OpenRouter',
  simulator: 'Local simulation',
}
const label = (provider) =>
  provider?.provider === 'simulator'
    ? providerLabels.simulator
    : [providerLabels[provider?.provider] || 'Configured AI provider', provider?.model]
        .filter(Boolean)
        .join(' · ')
const directLink = (id) => location.origin + location.pathname + '#/feedback/' + encodeURIComponent(id)
const questionForTheme = 'Summarize this feedback'
const prompts = [
  [MessageCircleQuestion, 'What are customers struggling with?', 'Negative and mixed feedback'],
  [TrendingUp, 'Which requests are gaining traction?', 'Feature requests compared with the previous period'],
  [Heart, 'What do customers love?', 'Positive feedback across themes'],
  [TriangleAlert, 'Which issues are urgent?', 'Critical and high urgency reports'],
]

function StartingPoints({ scope, ask }) {
  const { feedback, byId, user, go } = useApp()
  const written = feedback.filter((f) => !f.scoreOnly && f.text?.trim())
  const items = filterItems(written, scope, byId, user.id)
  const topics = group(items, 'themeId')
    .filter(([id]) => byId[id])
    .slice(0, 4)
  if (!items.length)
    return (
      <Empty
        icon={Telescope}
        title="No written feedback in this selection"
        action={
          <Btn onClick={() => go(written.length ? 'ask' : 'feedback')}>
            {written.length ? 'Reset scope' : 'Open feedback'}
          </Btn>
        }
      >
        Select another date range or add customer comments to start researching.
      </Empty>
    )
  return (
    <div className="ask-start">
      <section>
        <h2>Questions to explore</h2>
        <div className="ask-suggestions">
          {prompts.map(([Icon, question, detail]) => (
            <button type="button" key={question} onClick={() => ask(question)}>
              <Icon size={19} />
              <span>
                <b>{question}</b>
                <small>{detail}</small>
              </span>
              <ArrowUpRight size={16} />
            </button>
          ))}
        </div>
      </section>
      <section>
        <h2>{topics.length ? 'Explore a theme' : 'Recent feedback'}</h2>
        {topics.length
          ? topics.map(([id, rows]) => (
              <button
                type="button"
                className="ask-entry"
                key={id}
                onClick={() => ask(questionForTheme, { themeId: [id] })}
              >
                <ThemeIcon theme={byId[id]} />
                <span>
                  <b>{byId[id].title}</b>
                  <small>
                    {quantity(rows.length, 'report')} · {byId[id].area}
                  </small>
                </span>
                <ChevronRight size={16} />
              </button>
            ))
          : items.slice(0, 3).map((row) => (
              <button
                type="button"
                key={row.id}
                className="ask-entry"
                onClick={() => go('feedback', {}, ['feedback', row.id])}
              >
                <SourceIcon name={row.source} />
                <span>{row.text.slice(0, 100)}</span>
                <ArrowUpRight size={16} />
              </button>
            ))}
      </section>
    </div>
  )
}

// Keep disclosure and writing separate. Only the checked, edited fields below
// ever enter the ordinary version-checked feedback update.
const triageFields = ['category', 'urgency', 'area', 'sentiment']
function TriageReview({ item, draft, close, simulated }) {
  const { options, save } = useApp()
  const { run, busy, error } = useJob()
  const [values, setValues] = useState(() =>
    Object.fromEntries(['translation', ...triageFields].map((k) => [k, draft[k]])),
  )
  const [checked, setChecked] = useState({})
  const stale = item.version !== draft.version || item.id !== draft.id
  const changed = (key) => values[key].trim() && values[key].trim() !== (item[key] || '').trim()
  const patch = Object.fromEntries(
    Object.entries(values)
      .filter(([key]) => checked[key] && changed(key))
      .map(([key, value]) => [key, value.trim()]),
  )
  const count = Object.keys(patch).length
  const edit = (key, value) => {
    setValues((current) => ({ ...current, [key]: value }))
    if (!value.trim() || value.trim() === (item[key] || '').trim())
      setChecked((current) => ({ ...current, [key]: false }))
  }
  const checkbox = (key, title) => (
    <label className="ask-check">
      <input
        type="checkbox"
        disabled={stale || busy || !changed(key)}
        checked={!!checked[key] && !!changed(key)}
        onChange={(e) => setChecked({ ...checked, [key]: e.target.checked })}
      />
      {title}
    </label>
  )
  const submit = () =>
    run(async () => {
      if (stale || !count) return
      await save(
        '/feedback/bulk',
        { items: [{ id: draft.id, version: draft.version }], patch },
        'Selected changes saved',
      )
      close()
    })
  const start = item.text.indexOf(draft.quote)
  return (
    <Modal title="Review translation and labels" onClose={close} wide className="ask-review">
      <div className="ask-disclosure-body">
        <p>
          {simulated ? 'Simulated draft' : 'AI draft'} · {draft.language}. Check the meaning, names and
          numbers. Your original report stays intact.
        </p>
        {stale && <ErrorBox error="The report changed. Close this draft and review the latest version." />}
        <div className="ask-translation">
          <div>
            <h3>Original comment</h3>
            <blockquote tabIndex={0} dir="auto">
              {start >= 0 ? (
                <>
                  {item.text.slice(0, start)}
                  <mark>{draft.quote}</mark>
                  {item.text.slice(start + draft.quote.length)}
                </>
              ) : (
                item.text
              )}
            </blockquote>
          </div>
          <div>
            <label htmlFor="ask-draft-translation">English translation</label>
            <textarea
              id="ask-draft-translation"
              rows={6}
              maxLength={20000}
              disabled={busy || stale}
              value={values.translation}
              placeholder="No translation suggested. You can enter one here."
              onChange={(e) => edit('translation', e.target.value)}
            />
          </div>
        </div>
        {item.translation && (
          <details>
            <summary>Current translation</summary>
            <p dir="auto">{item.translation}</p>
          </details>
        )}
        {checkbox(
          'translation',
          item.translation ? 'Replace the current translation' : 'Save English translation',
        )}
        <h3 className="ask-label-heading">Classification</h3>
        {triageFields.map((key) => (
          <div className="ask-suggestion" key={key}>
            {checkbox(key, fields[key])}
            <span>{item[key] || 'Unassigned'}</span>
            <ArrowRight size={14} />
            <Select
              options={options[key]}
              value={values[key]}
              aria-label={'Proposed ' + fields[key].toLowerCase()}
              disabled={busy || stale}
              onChange={(e) => edit(key, e.target.value)}
            />
          </div>
        ))}
        <p>Only checked changes will be saved. Review status and theme links stay unchanged.</p>
        <ErrorBox error={error} />
      </div>
      <footer className="foot">
        <Btn onClick={close} disabled={busy}>
          Cancel
        </Btn>
        <div className="grow" />
        <Btn kind="primary" busy={busy} disabled={stale || !count} onClick={submit}>
          {count ? 'Apply ' + quantity(count, 'change') : 'Apply selected'}
        </Btn>
      </footer>
    </Modal>
  )
}

export function TriageAssist({ item }) {
  const [draft, setDraft] = useState(null)
  const ai = useAiAction('triage', setDraft)
  if (!ai.available || !item?.text?.trim() || item.archived || item.scoreOnly) return null
  return (
    <div className="ask-triage">
      <Btn
        kind="tinted"
        className="small"
        icon={Sparkles}
        busy={ai.busy}
        onClick={() => ai.begin({ selection: [{ id: item.id, version: item.version }] })}
        aria-describedby="ask-triage-note"
      >
        Translate &amp; classify
      </Btn>
      <span className="note ask-policy-note" id="ask-triage-note">
        {ai.note}
      </span>
      {ai.dialog}
      {draft && (
        <TriageReview item={item} draft={draft} simulated={ai.simulated} close={() => setDraft(null)} />
      )}
    </div>
  )
}

function explainScope(report, scope, byId, members) {
  const dimensions = Object.entries({ ...report.intent.inferred, ...scope })
    .filter(([key]) => key !== 'days')
    .map(
      ([key, values]) =>
        fields[key] +
        ' · ' +
        values
          .map((value) => {
            if (key === 'themeId') return byId[value]?.title || 'No theme'
            if (key === 'ownerId')
              return members.find((m) => m.id === value)?.name || (value === 'me' ? 'Me' : 'Unassigned')
            return value
          })
          .join(' or '),
    )
  const terms = [...report.intent.terms, ...report.intent.phrases.map((p) => '“' + p + '”')]
  return [
    report.days ? 'Last ' + report.days + ' days' : 'All time',
    ...dimensions,
    ...(terms.length ? ['Search terms · ' + terms.join(', ')] : []),
  ].join('  /  ')
}

function conclusion(report, topics) {
  const leading = topics[0]
  if (!leading) return 'No current reports matched'
  const subject = '“' + leading.title + '”'
  if (report.intent.trend && report.days) {
    if (!leading.previous)
      return subject + ' drew ' + quantity(leading.reports, 'report') + ' after none in the previous period.'
    if (leading.previous === leading.reports)
      return subject + ' held steady at ' + quantity(leading.reports, 'report') + '.'
    return (
      subject +
      (leading.previous < leading.reports ? ' rose' : ' fell') +
      ' from ' +
      fmt(leading.previous) +
      ' to ' +
      quantity(leading.reports, 'report') +
      '.'
    )
  }
  if (topics.length === 1) {
    const positive = report.positive > report.negativeOrMixed
    const dominant = positive ? report.positive : report.negativeOrMixed
    if (report.reports > 1 && dominant > 0 && dominant < report.reports)
      return (
        fmt(dominant) +
        ' of ' +
        fmt(report.reports) +
        ' reports about ' +
        subject +
        ' were ' +
        (positive ? 'positive.' : 'negative or mixed.')
      )
    return subject + ' appeared in ' + quantity(leading.reports, 'report') + '.'
  }
  return (
    subject +
    ' appears in ' +
    quantity(leading.reports, 'report') +
    (leading.people ? ' from ' + quantity(leading.people, 'identified customer') : '') +
    '.'
  )
}
function reach(report, topics) {
  return [
    ...(topics.length > 1 ? [quantity(report.reports, 'matching report')] : []),
    quantity(report.people, 'identified customer'),
    quantity(report.companies, 'company', 'companies'),
    quantity(report.sources, 'source'),
  ].join(' · ')
}
function reportText(report, topics, scope, rows, selection, findings) {
  const cite = (id, text) => {
    const row = rows.get(id)
    if (!row) return ''
    return '“' + text + '”\n' + row.source + ' · ' + dateLabel(row.createdAt, true) + ' · ' + directLink(id)
  }
  return [
    'Heard Often research brief',
    report.question,
    scope,
    'Prepared ' + dateLabel(report.asOf, true),
    '',
    conclusion(report, topics),
    reach(report, topics),
    ...(report.days
      ? ['Previous ' + report.days + ' days · ' + quantity(report.previous.reports, 'matching report')]
      : []),
    quantity(report.urgent, 'high or critical urgency report') +
      ' · ' +
      quantity(report.followUp, 'follow-up request'),
    ...(topics.length > 1 ? ['', 'Leading topics'] : []),
    ...(topics.length > 1 ? topics.slice(0, 8) : []).flatMap((t) => [
      t.title +
        ' · ' +
        quantity(t.reports, 'report') +
        ' · ' +
        quantity(t.people, 'identified customer') +
        (report.days ? ' · ' + delta(t.reports - t.previous) + ' vs previous period' : ''),
    ]),
    ...(selection.length
      ? [
          '',
          'Selected evidence',
          ...selection.flatMap((e) => [
            ...(report.ids.includes(e.id)
              ? []
              : ['Contrasting sentiment outside the inferred sentiment filter']),
            cite(e.id, e.text),
            '',
          ]),
        ]
      : []),
    ...(findings.length
      ? [
          '',
          'AI interpretation · ' + label(report.provider) + ' · Check against the source',
          ...findings.flatMap((f) => [f.finding, cite(f.id, f.quote), '']),
        ]
      : []),
    'Each written report counts once. Anonymous authors are excluded from the customer count.',
    'Topics use linked themes, or the product area for ungrouped feedback.',
    ...(report.semanticIds.length
      ? [quantity(report.semanticIds.length, 'report') + ' matched through local semantic similarity.']
      : []),
    'Customer quotes can contain private details. Share this brief with authorized teammates only.',
  ].join('\n')
}
function download(text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'heardoften-research-' + new Date().toISOString().slice(0, 10) + '.txt'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function TimeComparison({ report, inspect }) {
  if (!report.days) return null
  const max = Math.max(report.reports, report.previous.reports, 1)
  return (
    <div className="ask-periods">
      {[false, true].map((prior) => {
        const [start, end] = dateWindow(report.days, prior ? report.days : 0, report.asOf)
        const count = prior ? report.previous.reports : report.reports
        return (
          <button type="button" key={String(prior)} onClick={() => inspect({ prior })} disabled={!count}>
            <span>
              {prior ? 'Prior' : 'Current'} · {dateLabel(start)} – {dateLabel(end - 1)}
            </span>
            <span className="ask-track">
              <span style={{ width: (100 * count) / max + '%' }} />
            </span>
            <b>{fmt(count)}</b>
          </button>
        )
      })}
    </div>
  )
}

const breakdowns = [
  { value: 'source', label: 'Sources' },
  { value: 'company', label: 'Companies' },
  { value: 'segment', label: 'Segments' },
  { value: 'sentiment', label: 'Sentiment' },
  { value: 'category', label: 'Categories' },
  { value: 'ratingBand', label: 'Rating groups' },
  { value: 'urgency', label: 'Urgency' },
]
function facet(row, dimension) {
  if (dimension === 'ratingBand') return row.rating ? band(row.rating) : 'Unrated'
  if (dimension === 'company') return row.accountName || 'Unspecified'
  return row[dimension] || 'Unspecified'
}
function TopicBreakdown({ topic, rows, dimension, change, inspect, single }) {
  const [expanded, setExpanded] = useState(false)
  const items = topic.ids.map((id) => rows.get(id)).filter(Boolean)
  const groups = group(items, (row) => facet(row, dimension))
  const moods = group(items, 'sentiment')
  const show = (dimension, value) => inspect({ topic: topic.key, dimension, value })
  return (
    <div className={single ? 'ask-mix' : 'ask-source-list'}>
      <div className="ask-line">
        {single ? <h2>Feedback mix</h2> : <h3>Explore this topic</h3>}
        <Select
          aria-label="Break down this topic by"
          value={dimension}
          options={breakdowns.filter((d) => d.value !== 'ratingBand' || items.some((f) => f.rating))}
          onChange={(e) => {
            change(e.target.value)
            setExpanded(false)
          }}
        />
      </div>
      <div className={single ? 'ask-mix-bars' : 'ask-tools'}>
        {(expanded ? groups : groups.slice(0, 6)).map(([value, items]) => (
          <button type="button" key={value} onClick={() => show(dimension, value)}>
            <span>
              {dimension === 'source' && <SourceIcon name={value} size={15} />}
              {value}
            </span>
            {single && (
              <span className="ask-track">
                <span
                  style={{
                    width: (100 * items.length) / topic.reports + '%',
                    background: dimension === 'sentiment' ? sentimentColors[value] : undefined,
                  }}
                />
              </span>
            )}
            <b>{fmt(items.length)}</b>
            {single && <small>{share(items.length, topic.reports)}</small>}
          </button>
        ))}
        {groups.length > 6 && (
          <Btn kind="text" onClick={() => setExpanded(!expanded)}>
            {expanded ? 'Show less' : 'Show all ' + groups.length}
          </Btn>
        )}
      </div>
      {single && dimension !== 'sentiment' && (
        <section className="ask-mood">
          <h3>Sentiment</h3>
          <div aria-hidden="true">
            {moods.map(([mood, reports]) => (
              <span key={mood} style={{ flex: reports.length, background: sentimentColors[mood] }} />
            ))}
          </div>
          <div className="ask-tools">
            {moods.map(([mood, reports]) => (
              <button type="button" key={mood} onClick={() => show('sentiment', mood)}>
                <i style={{ background: sentimentColors[mood] }} />
                {mood} <b>{fmt(reports.length)}</b>
              </button>
            ))}
          </div>
        </section>
      )}
      {single && dimension !== 'source' && (
        <section className="ask-source-list">
          <h3>Sources</h3>
          <div className="ask-tools">
            {group(items, 'source').map(([source, reports]) => (
              <button type="button" key={source} onClick={() => show('source', source)}>
                <SourceIcon name={source} size={15} />
                {source}
                <b>{fmt(reports.length)}</b>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

function Quotation({ evidence, row, caption, onToggle, checked, disabled }) {
  const { openFeedback } = useApp()
  if (!row) return null
  return (
    <div className="ask-quotation">
      <div className="ask-line">
        <h3>{caption}</h3>
        <Sentiment value={row.sentiment} />
      </div>
      <button type="button" onClick={() => openFeedback(row.id)}>
        <span className="ask-verbatim" dir="auto">
          “{evidence.text}”
        </span>
        {row.translation && (
          <span className="ask-rendering" dir="auto">
            Team translation · {row.translation}
          </span>
        )}
        <span className="ask-origin">
          <SourceIcon name={row.source} size={16} />
          {row.source} · {row.person || 'Anonymous'} · {dateLabel(row.createdAt)}
          <ArrowUpRight size={14} />
        </span>
      </button>
      <label className="ask-check">
        <input
          type="checkbox"
          checked={checked}
          disabled={!checked && disabled}
          onChange={() => onToggle(evidence)}
        />
        Include in brief
      </label>
    </div>
  )
}

async function synthesize(preview, confirmed, signal) {
  const { purpose, ticket } = preview
  let response
  try {
    response = await fetch('/api/analyst/synthesize', {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ purpose, ticket, confirmed }),
    })
  } catch {
    throw Error('The request was interrupted. Check AI activity before trying again.')
  }
  const result = await response.json().catch(() => ({}))
  const value = purpose === 'triage' ? result.draft : purpose === 'group' ? result.groups : result.findings
  if (!response.ok || (purpose === 'triage' ? !value : !Array.isArray(value)))
    throw Error(result.error || 'Could not verify the result. Check AI activity before trying again.')
  return value
}

// A provider call can only start from a user action. Never dispatch from an effect:
// navigation, polling or a second render must not repeat a billable request.
export function useAiAction(purpose, complete, reportedProvider) {
  const { analyst, aiMode, aiProvider, aiSimulated, aiPolicyVersion } = useApp()
  const provider = reportedProvider ?? aiProvider
  const legacy = !aiMode || aiMode === 'legacy'
  const simulated = !!aiSimulated || provider?.provider === 'simulator'
  const subject =
    purpose === 'triage'
      ? 'the full masked comment'
      : purpose === 'research'
        ? 'the masked question and excerpts'
        : 'masked excerpts'
  const note = simulated
    ? 'Local simulation. No data leaves Heard Often.'
    : legacy
      ? 'Review the masked text before sharing with ' + label(provider) + '.'
      : 'Sends ' +
        subject +
        ' to ' +
        label(provider) +
        '. Masking can miss personal details.' +
        (aiMode === 'restricted' ? ' Flagged requests need admin approval.' : '')
  const [preview, setPreview] = useState(null)
  const [step, setStep] = useState('')
  const request = useRef(null)
  const { run, busy, error } = useJob()
  const close = () => {
    request.current?.abort()
    setPreview(null)
    setStep('')
  }
  useEffect(() => () => request.current?.abort(), [])
  const finish = (result) => {
    close()
    complete(result, simulated)
  }
  const begin = (body) => {
    if (busy || request.current || !analyst) return
    const controller = new AbortController()
    const { signal } = controller
    request.current = controller
    setStep('Checking workspace policy')
    run(async () => {
      try {
        const checked = await api('/analyst/preview', { ...body, purpose })
        if (signal.aborted) return
        if (!['automatic', 'approval', 'confirm'].includes(checked.decision ?? 'confirm'))
          throw Error('Heard Often could not verify the workspace policy. Refresh the page and try again.')
        if (checked.decision !== 'automatic') {
          setStep('')
          setPreview(checked)
          return
        }
        // The button must still describe the active policy. The server also
        // checks for changes between issuing the ticket and invoking the model.
        if (
          legacy ||
          !Number.isInteger(aiPolicyVersion) ||
          aiPolicyVersion <= 0 ||
          checked.policyVersion !== aiPolicyVersion ||
          !provider ||
          checked.provider?.provider !== provider.provider ||
          checked.provider?.model !== provider.model
        )
          throw Error('The AI policy changed. Refresh Heard Often and check the provider before continuing.')
        setStep(simulated ? 'Running local simulation' : 'Analyzing with AI')
        const result = await synthesize(checked, false, signal)
        if (!signal.aborted) finish(result)
      } finally {
        request.current = null
      }
    })
  }
  const dialog = preview ? (
    <Preview preview={preview} close={close} complete={finish} />
  ) : step ? (
    <Modal title={error ? 'Could not complete analysis' : step} onClose={close} className="ask-disclosure">
      <div className="ask-disclosure-body">
        {error ? (
          <ErrorBox error={error} />
        ) : (
          <p role="status">
            {step === 'Checking workspace policy'
              ? 'Checking the source and applying privacy rules before processing.'
              : simulated
                ? 'Processing fictional feedback locally.'
                : label(provider) +
                  ' is processing your request. Closing this dialog cannot recall data already sent.'}
          </p>
        )}
      </div>
      <footer className="foot">
        <Btn onClick={close}>{busy ? 'Stop waiting' : 'Close'}</Btn>
      </footer>
    </Modal>
  ) : null
  return { available: !!analyst, legacy, simulated, note, busy, begin, dialog }
}

function Preview({ preview: initial, close, complete }) {
  const grouping = initial.purpose === 'group'
  const [preview, update] = useState(initial)
  const triage = preview.purpose === 'triage'
  const [phrase, edit] = useState('')
  const masking = useJob()
  const [checked, check] = useState(false)
  const [queued, setQueued] = useState(false)
  const approval = preview.decision === 'approval'
  const simulated = preview.provider?.provider === 'simulator'
  const { busy, error, run } = useJob()
  const request = useRef(null)
  useEffect(() => () => request.current?.abort(), [])
  const mask = (e) => {
    e.preventDefault()
    if (!phrase.trim() || busy || error || request.current) return
    check(false)
    masking.run(async () => {
      update(
        await api('/analyst/preview', { purpose: preview.purpose, ticket: preview.ticket, hide: phrase }),
      )
      edit('')
    })
  }
  const pendingMask = masking.busy || !!phrase.trim()
  const send = () =>
    run(async () => {
      if ((!approval && !checked) || error || pendingMask || request.current) return
      request.current = new AbortController()
      if (approval) {
        const response = await api('/ai/request', { purpose: preview.purpose, ticket: preview.ticket })
        if (!response?.id) throw Error('Check AI review to see if the request was received.')
        setQueued(true)
        return
      }
      const { signal } = request.current
      const result = await synthesize(preview, true, signal)
      if (!signal.aborted) complete(result)
    })
  if (queued)
    return (
      <Modal title="Approval requested" onClose={close} className="ask-disclosure">
        <div className="ask-disclosure-body">
          <p role="status">
            {simulated
              ? 'Your simulation is waiting for an administrator.'
              : 'An administrator needs to approve the masked text before it goes to the provider.'}{' '}
            Track the request and read the result in AI review.
          </p>
        </div>
        <footer className="foot">
          <Btn onClick={close}>Done</Btn>
          <a className="btn primary" href="#/ai-review">
            Open AI review
          </a>
        </footer>
      </Modal>
    )
  return (
    <Modal
      title={
        approval
          ? 'Request admin approval'
          : triage
            ? 'Preview translation request'
            : grouping
              ? 'Preview theme analysis'
              : 'Review external analysis'
      }
      onClose={close}
      wide
      className="ask-disclosure"
    >
      <div className="ask-disclosure-body">
        <h3>{label(preview.provider)}</h3>
        <p>
          {simulated
            ? 'This local simulation sends nothing outside Heard Often.'
            : approval
              ? 'An administrator will review this request before any text goes to the provider.'
              : 'This is the text the provider will receive. Automatic masking can miss personal details.'}{' '}
          Hide any additional sensitive phrases before continuing.
        </p>
        {!!preview.reasons?.length && <p className="ask-flag">{preview.reasons.join(' · ')}</p>}
        <div
          className="ask-preview"
          tabIndex={0}
          role="region"
          aria-label="Data to share"
          key={preview.ticket}
        >
          <strong>{triage || grouping ? 'Task' : 'Question'}</strong>
          <p>{preview.input.question}</p>
          {preview.input.excerpts.map((e) => (
            <div key={e.id}>
              <strong>{e.id}</strong>
              <p dir="auto">{e.text}</p>
            </div>
          ))}
        </div>
        <form className="ask-mask" onSubmit={mask}>
          <input
            aria-label="Phrase to hide"
            placeholder="Name, phrase or identifier"
            value={phrase}
            maxLength={160}
            disabled={busy || !!error || masking.busy}
            autoComplete="off"
            onChange={(e) => {
              edit(e.target.value)
              check(false)
              masking.setError('')
            }}
          />
          <Btn type="submit" disabled={busy || !!error || !phrase.trim()} busy={masking.busy}>
            Hide phrase
          </Btn>
        </form>
        <ErrorBox error={masking.error} />
        {!!preview.masks && (
          <p role="status">
            {quantity(preview.masks, 'phrase')} hidden in this preview. Check the updated text before sharing.
          </p>
        )}
        {!approval && (
          <label className="ask-check">
            <input
              type="checkbox"
              checked={checked}
              disabled={busy || !!error || pendingMask}
              onChange={(e) => check(e.target.checked)}
            />
            {simulated
              ? 'I’ve checked the text and approve this simulation.'
              : 'I’ve checked the text and approve sharing it with this provider. Usage may count toward plan limits or incur charges.'}
          </label>
        )}
        {busy && (
          <p role="status">
            {approval
              ? 'Sending the request to AI review.'
              : simulated
                ? 'Running a local simulation.'
                : 'Analyzing the selected text. Closing this dialog cannot retract data already sent.'}
          </p>
        )}
        <ErrorBox error={error} />
      </div>
      <footer className="foot">
        <Btn onClick={close}>{busy ? 'Stop waiting' : triage || grouping ? 'Cancel' : 'Back to brief'}</Btn>
        <div className="grow" />
        <Btn
          kind="primary"
          icon={Sparkles}
          disabled={(!approval && !checked) || !!error || pendingMask}
          busy={busy}
          onClick={send}
        >
          {approval
            ? 'Request approval'
            : simulated
              ? 'Run simulation'
              : triage
                ? 'Send for translation'
                : grouping
                  ? 'Send for grouping'
                  : 'Send for analysis'}
        </Btn>
      </footer>
    </Modal>
  )
}

function Evidence({ report, rows, selection, toggle, browse, setBrowse, anchor }) {
  const { openFeedback } = useApp()
  const [query, setQuery] = useState('')
  const [limit, show] = useState(6)
  const topic = report.topics.find((t) => t.key === browse.topic)
  const list = (topic || report)[browse.prior ? 'previousIds' : 'ids']
    .map((id) => rows.get(id))
    .filter(Boolean)
  const sources = group(list, 'source')
  const available = new Set(report.semanticIds)
  const selected = new Set(selection.map((s) => s.id))
  const visible = list.filter((f) => {
    if (browse.dimension && facet(f, browse.dimension) !== browse.value) return false
    if (browse.source && f.source !== browse.source) return false
    if (browse.focus === 'urgent' && !['High', 'Critical'].includes(f.urgency)) return false
    if (browse.focus === 'followUp' && f.followUp !== 'Requested') return false
    if (browse.focus === 'semantic' && !available.has(f.id)) return false
    if (browse.focus === 'selected' && !selected.has(f.id)) return false
    return keyText(
      [f.title, f.text, f.translation, f.person, f.source, f.company, f.accountName, ...(f.tags || [])].join(
        ' ',
      ),
    ).includes(keyText(query))
  })
  const change = (patch) => {
    show(6)
    setBrowse({ ...browse, ...patch })
  }
  return (
    <section className="ask-evidence" ref={anchor} tabIndex={-1} aria-label="Matching evidence">
      <div className="ask-line">
        <h2>
          Evidence <span>· {fmt(visible.length)}</span>
        </h2>
        <TextSearch
          placeholder="Find in these reports"
          value={query}
          onChange={(value) => {
            setQuery(value)
            show(6)
          }}
        />
      </div>
      <div className="ask-tools">
        {!!report.days && (
          <Select
            aria-label="Evidence period"
            options={[
              { value: 'now', label: 'Current period' },
              { value: 'prior', label: 'Previous period' },
            ]}
            value={browse.prior ? 'prior' : 'now'}
            onChange={(e) => setBrowse({ prior: e.target.value === 'prior' })}
          />
        )}
        <Select
          aria-label="Evidence topic"
          empty="All topics"
          options={report.topics
            .filter((t) => (browse.prior ? t.previous : t.reports))
            .map((t) => ({ value: t.key, label: t.title }))}
          value={browse.topic || ''}
          onChange={(e) => change({ topic: e.target.value, source: '', dimension: '', value: '' })}
        />
        {browse.dimension !== 'source' && (
          <Select
            aria-label="Evidence source"
            empty="All sources"
            options={sources.map(([source, items]) => ({
              value: source,
              label: source + ' (' + items.length + ')',
            }))}
            value={browse.source || ''}
            onChange={(e) => change({ source: e.target.value })}
          />
        )}
        <Select
          aria-label="Evidence focus"
          empty="All reports"
          options={[
            { value: 'urgent', label: 'High or critical urgency' },
            { value: 'followUp', label: 'Follow-up requested' },
            ...(!browse.prior && report.semanticIds.length
              ? [{ value: 'semantic', label: 'Semantic matches' }]
              : []),
            ...(!browse.prior ? [{ value: 'selected', label: 'Selected matches' }] : []),
          ]}
          value={browse.focus || ''}
          onChange={(e) => change({ focus: e.target.value })}
        />
        {browse.dimension && (
          <button
            type="button"
            className="chip"
            title="Remove this filter"
            onClick={() => change({ dimension: '', value: '' })}
          >
            {fields[browse.dimension]} · {browse.value}
            <X size={14} />
          </button>
        )}
        {(query || Object.values(browse).some(Boolean)) && (
          <Btn
            kind="text"
            onClick={() => {
              setBrowse({})
              setQuery('')
              show(6)
            }}
          >
            Reset
          </Btn>
        )}
      </div>
      {visible.slice(0, limit).map((row) => {
        const checked = selected.has(row.id)
        return (
          <div className="ask-evidence-row" key={row.id}>
            <button type="button" onClick={() => openFeedback(row.id)}>
              <span className="ask-origin">
                <SourceIcon name={row.source} size={17} />
                {row.source} · {row.person || 'Anonymous'}
                {row.company ? ' · ' + row.company : ''} · {dateLabel(row.createdAt, true)}
                {available.has(row.id) && <b>Semantic match</b>}
                <ArrowUpRight size={15} />
              </span>
              <span className="ask-evidence-text" dir="auto">
                {row.text}
              </span>
              {row.translation && (
                <span className="ask-rendering" dir="auto">
                  Team translation · {row.translation}
                </span>
              )}
            </button>
            <div>
              <Sentiment value={row.sentiment} />
              {!browse.prior && (
                <label className="ask-check">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={!checked && selection.length >= 8}
                    onChange={() =>
                      toggle({ id: row.id, text: row.text.slice(0, 360).trim(), version: row.version })
                    }
                  />
                  Include in brief
                </label>
              )}
            </div>
          </div>
        )
      })}
      {!visible.length && <p className="ask-no-evidence">No reports match these evidence filters.</p>}
      {visible.length > limit && (
        <Btn icon={ArrowDown} kind="text" onClick={() => show(limit + 10)}>
          Show more reports
        </Btn>
      )}
    </section>
  )
}

function ResearchReport({ report, scope, reset, refresh }) {
  const { byId, feedback, openTheme, openFeedback, members, accounts } = useApp()
  const rows = useMemo(() => {
    const names = new Map([...accountIndex(accounts)].map(([key, account]) => [key, account.name]))
    return new Map(
      feedback
        .filter((f) => !f.scoreOnly)
        .map((f) => {
          const key = accountKey(f.company)
          if (key && !names.has(key)) names.set(key, f.company)
          return [f.id, { ...f, accountName: names.get(key) }]
        }),
    )
  }, [feedback, accounts])
  const topics = report.topics.filter((t) => t.reports)
  const single = topics.length === 1
  const [dimension, setDimension] = useState(report.intent.breakdown || (single ? 'segment' : 'source'))
  const [sort, setSort] = useState(report.intent.trend && report.days ? 'change' : 'reports')
  const weight = (topic) => (sort === 'change' ? topic.reports - topic.previous : topic[sort])
  const ranked = [...topics].sort((a, b) => weight(b) - weight(a))
  const decline =
    report.days &&
    report.topics
      .filter((t) => t.previous > t.reports)
      .sort((a, b) => b.previous - b.reports - (a.previous - a.reports))[0]
  const [active, choose] = useState(topics[0]?.key)
  const [expanded, expand] = useState(false)
  const [browse, setBrowse] = useState(report.reports ? {} : { prior: true })
  const [selection, select] = useState(() => {
    const initial = topics
      .slice(0, 4)
      .flatMap((t) => [t.quote, t.contrary || (topics.length === 1 && t.additional)].filter(Boolean))
    return initial.slice(0, 8)
  })
  const [findings, setFindings] = useState(null)
  const ai = useAiAction('research', setFindings, report.provider)
  const anchor = useRef(null)
  const [sequence, advance] = useState(0)
  const inspect = (filters = {}) => {
    setBrowse(filters)
    advance((n) => n + 1)
  }
  useEffect(() => {
    if (!sequence) return
    anchor.current?.focus({ preventScroll: true })
    anchor.current?.scrollIntoView({ block: 'start' })
  }, [sequence])
  const topic = topics.find((t) => t.key === active)
  const scopeText = explainScope(report, scope, byId, members)
  const selected = new Set(selection.map((e) => e.id))
  const toggle = (evidence) => {
    setFindings(null)
    select((items) =>
      items.some((e) => e.id === evidence.id)
        ? items.filter((e) => e.id !== evidence.id)
        : items.length < 8
          ? [...items, evidence]
          : items,
    )
  }
  const current = (e) =>
    e && rows.get(e.id)?.version === e.version && rows.get(e.id)?.text.includes(e.text ?? e.quote)
  const stale =
    selection.some((e) => !current(e)) ||
    findings?.some((e) => !current(e)) ||
    report.ids.some((id) => !rows.has(id)) ||
    (topic && [topic.quote, topic.contrary, topic.additional].filter(Boolean).some((e) => !current(e)))
  const analyze = () =>
    ai.begin({
      question: report.question,
      selection: selection.map(({ id, version }) => ({ id, version })),
    })
  const brief = reportText(report, topics, scopeText, rows, selection, findings || [])
  const maxCount = topics.reduce((max, t) => Math.max(max, Math.abs(weight(t))), 1)
  return (
    <div className="ask-report">
      <div className="ask-line ask-method">
        <details>
          <summary>{scopeText}</summary>
          <p>
            Matched {fmt(report.reports)} of {quantity(report.examined, 'written report')} in scope. Search
            checks report text, team translations, labels, company and linked theme titles. Quoted phrases
            must occur in the title, body or translation. Explicit filters take precedence.
          </p>
          <p>
            Each report counts once, under the selected theme or its primary theme. Ungrouped reports are
            shown by product area. Customer counts exclude {quantity(report.anonymous, 'anonymous report')}.
          </p>
          {!!report.days && (
            <p>
              Current and previous periods span {report.days} calendar days each. The current period includes
              today so far.
            </p>
          )}
          {report.semanticStatus === 'unavailable' && (
            <p>Local semantic ranking was unavailable. Only keyword matches were used.</p>
          )}
          {report.semanticStatus === 'ranked' && (
            <p>{quantity(report.semanticIds.length, 'report')} matched through local semantic similarity.</p>
          )}
        </details>
        <Btn kind="text" icon={RefreshCw} onClick={refresh}>
          Refresh
        </Btn>
      </div>
      {stale && (
        <div className="ask-warning" role="status">
          A report has changed. Refresh the analysis before exporting or sharing.
        </div>
      )}
      {!topic ? (
        <Empty
          icon={Search}
          title="No matching reports"
          action={<Btn onClick={reset}>Start a new question</Btn>}
        >
          Try a shorter phrase, another date range or fewer filters.
        </Empty>
      ) : (
        <>
          <section className="ask-answer" aria-label="Research summary">
            <div>
              <h2>{conclusion(report, topics)}</h2>
              <p>{reach(report, topics)}</p>
              <div className="ask-tools">
                <Btn kind="text" onClick={() => inspect()}>
                  View evidence
                </Btn>
                {!!report.urgent && (
                  <Btn kind="text" onClick={() => inspect({ focus: 'urgent' })}>
                    {fmt(report.urgent)} high or critical
                  </Btn>
                )}
                {!!report.followUp && (
                  <Btn kind="text" onClick={() => inspect({ focus: 'followUp' })}>
                    {fmt(report.followUp)} need follow-up
                  </Btn>
                )}
              </div>
            </div>
            <TimeComparison report={report} inspect={inspect} />
          </section>
          {!!report.days && !report.previous.reports && (
            <p className="ask-baseline">
              The previous period has no matching reports. Check source coverage before interpreting this as
              growth.
            </p>
          )}
          {!!decline && !single && (
            <button
              type="button"
              className="ask-decline"
              onClick={() => inspect({ prior: true, topic: decline.key })}
            >
              Largest decline · {decline.title} fell from {fmt(decline.previous)} to{' '}
              {quantity(decline.reports, 'report')}. View earlier evidence <ArrowDown size={14} />
            </button>
          )}
          <div className="ask-analysis">
            <section>
              {!single && (
                <>
                  <div className="ask-line">
                    <h2>Leading topics</h2>
                    <Select
                      aria-label="Rank topics by"
                      options={[
                        { value: 'reports', label: 'Reports' },
                        { value: 'people', label: 'Customers' },
                        { value: 'companies', label: 'Companies' },
                        ...(report.days ? [{ value: 'change', label: 'Report change' }] : []),
                      ]}
                      value={sort}
                      onChange={(e) => {
                        setSort(e.target.value)
                        expand(true)
                      }}
                    />
                  </div>
                  <div className="ask-topics">
                    {(expanded ? ranked : ranked.slice(0, 5)).map((t) => (
                      <button
                        key={t.key}
                        type="button"
                        aria-pressed={t.key === active}
                        onClick={() => choose(t.key)}
                      >
                        <ThemeIcon theme={byId[t.themeId]} size={30} />
                        <span>
                          <b>{t.title}</b>
                          <span className={'ask-track' + (sort === 'change' ? ' ask-change' : '')}>
                            <span
                              style={{
                                width:
                                  ((sort === 'change' ? 50 : 100) * Math.abs(weight(t))) / maxCount + '%',
                              }}
                              className={weight(t) < 0 ? 'ask-loss' : ''}
                            />
                          </span>
                        </span>
                        <span>
                          <b>{sort === 'change' ? delta(weight(t)) : fmt(weight(t))}</b>
                        </span>
                      </button>
                    ))}
                  </div>
                  {topics.length > 5 && (
                    <Btn
                      kind="text"
                      onClick={() => {
                        if (expanded && !ranked.slice(0, 5).includes(topic)) choose(ranked[0].key)
                        expand(!expanded)
                      }}
                    >
                      {expanded ? 'Show fewer topics' : 'All ' + topics.length + ' topics'}
                    </Btn>
                  )}
                </>
              )}
              <TopicBreakdown
                key={active}
                topic={topic}
                rows={rows}
                dimension={dimension}
                change={setDimension}
                inspect={inspect}
                single={single}
              />
            </section>
            <section className="ask-voices">
              <div className="ask-line">
                <h2>{single ? 'Customer voices' : topic.title}</h2>
                {topic.themeId && (
                  <IconBtn icon={ArrowUpRight} label="Open theme" onClick={() => openTheme(topic.themeId)} />
                )}
              </div>
              {!single && (
                <p>
                  {quantity(topic.people, 'identified customer')} ·{' '}
                  {quantity(topic.companies, 'company', 'companies')} · {quantity(topic.sources, 'source')}
                </p>
              )}
              {!single && !!report.days && !!report.previous.reports && (
                <p>
                  Share of matches · {share(topic.reports, report.reports)} now,{' '}
                  {share(topic.previous, report.previous.reports)} previously
                </p>
              )}
              {[
                [topic.quote, 'In their words'],
                [topic.contrary, 'A different experience'],
                [topic.additional, 'Another voice'],
              ].map(
                ([e, caption]) =>
                  current(e) && (
                    <Quotation
                      key={e.id}
                      evidence={e}
                      row={rows.get(e.id)}
                      caption={caption}
                      checked={selected.has(e.id)}
                      disabled={selection.length >= 8}
                      onToggle={toggle}
                    />
                  ),
              )}
              {topic.contrary && !topic.ids.includes(topic.contrary.id) && (
                <p className="note">
                  This contrasting quote sits outside the inferred sentiment and is excluded from the counts.
                </p>
              )}
              <Btn kind="text" icon={ArrowDown} onClick={() => inspect({ topic: active })}>
                Read {quantity(topic.reports, 'report')}
              </Btn>
            </section>
          </div>
          <section className="ask-brief">
            <div className="ask-line">
              <div>
                <h2>Research brief</h2>
                <p>
                  {selection.length} of 8 quotes included · Check for personal information before sharing.
                </p>
              </div>
              <div className="ask-tools">
                {!stale && <CopyButton value={brief}>Copy brief</CopyButton>}
                <Btn disabled={!!stale} icon={FileDown} onClick={() => download(brief)}>
                  Download
                </Btn>
                {ai.available && report.provider && (
                  <Btn
                    kind="primary"
                    onClick={analyze}
                    icon={Sparkles}
                    busy={ai.busy}
                    aria-describedby="ask-research-note"
                    disabled={!selection.length || !!stale}
                  >
                    {ai.legacy ? 'Review for AI' : 'Analyze with AI'}
                  </Btn>
                )}
              </div>
            </div>
            {!!selection.length && (
              <details>
                <summary>Review selected quotes</summary>
                {selection.map(
                  (e) =>
                    current(e) && (
                      <div className="ask-picked" key={e.id}>
                        <button type="button" onClick={() => openFeedback(e.id)}>
                          “{e.text}”
                        </button>
                        <IconBtn label="Remove from brief" icon={X} onClick={() => toggle(e)} />
                      </div>
                    ),
                )}
              </details>
            )}
            {ai.available && report.provider && (
              <p className="note ask-policy-note" id="ask-research-note">
                {ai.note}
              </p>
            )}
            {findings && !stale && (
              <div className="ask-findings">
                <h3>
                  {ai.simulated ? 'Simulated findings' : 'AI interpretation'} · Check each finding against its
                  quote
                </h3>
                {!findings.length && <p>The selected excerpts did not support a finding.</p>}
                {findings.map((f) => (
                  <button type="button" key={f.id} onClick={() => openFeedback(f.id)}>
                    <b>{f.finding}</b>
                    <span>
                      “{f.quote}” <ArrowUpRight size={15} />
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </>
      )}
      {!topic && !!report.days && !!report.previous.reports && (
        <TimeComparison report={report} inspect={inspect} />
      )}
      {(!!report.reports || !!report.previous.reports) && (
        <Evidence
          key={sequence}
          anchor={anchor}
          report={report}
          rows={rows}
          selection={selection}
          toggle={toggle}
          browse={browse}
          setBrowse={setBrowse}
        />
      )}
      {ai.dialog}
    </div>
  )
}

export function Analyst() {
  const { filters, go, setFilters } = useApp()
  const scope = Object.fromEntries(
    Object.entries(filters).filter(
      ([key, value]) =>
        key === 'days' || (Array.isArray(value) && Object.hasOwn(fields, key) && key !== 'person'),
    ),
  )
  const question = filters.q?.trim() || (scope.themeId?.length ? questionForTheme : '')
  const [draft, edit] = useState(question)
  const [refreshCount, refresh] = useState(0)
  const [allTime, setAllTime] = useState('')
  const [result, setResult] = useState(null)
  const [error, showError] = useState('')
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const body = JSON.stringify({
    question,
    timeZone,
    filters: { ...scope, ...(allTime === question ? { days: 0 } : {}) },
  })
  const key = body + '-' + refreshCount
  useEffect(() => {
    edit(question)
  }, [question])
  useEffect(() => {
    let visible = true
    showError('')
    if (question)
      api('/analyst/research', JSON.parse(body))
        .then((data) => {
          if (visible) setResult({ key, data })
        })
        .catch((e) => {
          if (visible) showError(e.message)
        })
    return () => {
      visible = false
    }
  }, [body, key, question])
  const report = result?.key === key ? result.data : null
  const repeat = () => refresh((n) => n + 1)
  const submit = (value, patch = {}) => {
    const q = value.trim()
    if (!q) return
    if (q === question && !Object.keys(patch).length) repeat()
    else {
      setAllTime('')
      go('ask', { ...scope, ...patch, q })
    }
  }
  const reset = () => {
    setAllTime('')
    edit('')
    go('ask')
  }
  const update = (next) => setFilters({ ...next, q: filters.q })
  const setDays = (days) => {
    setAllTime(days ? '' : question)
    update({ ...scope, days })
  }
  return (
    <div className="ask-page">
      <Header title="Ask Heard Often" sub="Explore customer feedback and trace each finding back to its source.">
        <DateButton days={report?.days ?? scope.days ?? 0} set={setDays} />
        <FilterButton filters={scope} set={update} />
        {!!question && (
          <Btn kind="ghost" onClick={reset}>
            New question
          </Btn>
        )}
      </Header>
      <Chips filters={scope} set={update} />
      <form
        className="ask-compose"
        onSubmit={(e) => {
          e.preventDefault()
          submit(draft)
        }}
      >
        <Telescope size={23} aria-hidden="true" />
        <textarea
          rows="1"
          maxLength={500}
          aria-label="Ask a question about feedback"
          placeholder="What are customers saying about exports?"
          value={draft}
          onChange={(e) => edit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              submit(draft)
            }
          }}
        />
        <Btn type="submit" kind="primary" disabled={!draft.trim()}>
          Ask
          <ArrowRight />
        </Btn>
      </form>
      <div className="ask-privacy">
        <ShieldCheck size={14} />
        Search runs locally. Asking a question here does not send it to an AI provider.
      </div>
      {!question ? (
        <StartingPoints scope={scope} ask={submit} />
      ) : error ? (
        <div className="ask-retry">
          <ErrorBox error={error} />
          <Btn icon={RefreshCw} onClick={repeat}>
            Try again
          </Btn>
        </div>
      ) : report ? (
        <ResearchReport key={key} report={report} scope={scope} refresh={repeat} reset={reset} />
      ) : (
        <div role="status" className="ask-wait">
          Checking customer reports…
        </div>
      )}
    </div>
  )
}
