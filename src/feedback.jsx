import { useEffect, useState } from 'react'
import Papa from 'papaparse'
import { webDemo } from './web-demo.js'
import {
  Check,
  Upload,
  ScanSearch,
  Rows3,
  Rows2,
  ChevronUp,
  FileDown,
  Inbox,
  ChevronDown,
  Bookmark,
  Ellipsis,
  Plus,
  Archive,
  ArrowLeft,
  ArrowRight,
  CheckCheck,
  Undo2,
  ExternalLink,
  ArrowUpDown,
  SlidersHorizontal,
  Layers,
  Link2,
  ArrowUpRight,
  X,
  ListChecks,
  Bell,
  AtSign,
  AudioLines,
  MessageCircleQuestion,
  MessagesSquare,
} from 'lucide-react'
import {
  Btn,
  readPreference,
  savePreference,
  Header,
  Modal,
  Menu,
  Option,
  Empty,
  ErrorBox,
  Field,
  Avatar,
  IconBtn,
  TextSearch,
  SourceIcon,
  ThemeIcon,
  Sentiment,
  Select,
  CopyButton,
  memberOptions,
  themeOptions,
  tagsOf,
  ago,
  refs,
  timeLabel,
  useApp,
  useJob,
  api,
  formData,
  fmt,
} from './ui.jsx'
import { HighlightedQuote } from './highlights.jsx'
import { themeEvidence } from '../shared/highlights.js'
import { TriageAssist } from './analyst.jsx'
import { AddButton, FilterButton, DateButton, Chips } from './filters.jsx'
import { band, scales, ratingLabel, ratingSentiment } from '../shared/ratings.js'
import { fields, dimensions, segments, priorities, filterItems, owners } from '../shared/model.js'

function Rating({ rating, detailed = false }) {
  if (!rating) return null
  return (
    <span className={'score-tag ' + ratingSentiment(rating).toLowerCase()} title={band(rating)}>
      {ratingLabel(rating)}
      {detailed && rating.kind !== 'Score' && ' · ' + band(rating)}
    </span>
  )
}
function withRating({ ratingKind, ratingValue, ratingMax, ...item }) {
  if (!ratingKind && ratingValue == null && !ratingMax) return item
  const kind = Object.keys(scales).find((k) => k.toLowerCase() === ratingKind?.toLowerCase())
  return {
    ...item,
    rating: {
      kind,
      value: ratingValue != null && ratingValue !== '' ? Number(ratingValue) : null,
      max: Number(ratingMax || scales[kind]),
    },
  }
}
function download(items, name) {
  const csv = Papa.unparse(items, { escapeFormulae: true })
  const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8;' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name + '.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 3000)
}
export function exportFeedback(rows, byId, members) {
  if (!rows.length) return
  download(
    rows.map((f) => ({
      externalId: f.id,
      source: f.source,
      createdAt: f.createdAt,
      text: f.text,
      translation: f.translation || '',
      highlights: (f.highlights || [])
        .filter((h) => !h.inactive && (f.themeId === h.themeId || f.otherThemes?.includes(h.themeId)))
        .map((h) => byId[h.themeId]?.title + ' — ' + themeEvidence(f, h.themeId))
        .join(' | '),
      title: f.title,
      person: f.person,
      email: f.email,
      company: f.company,
      segment: f.segment,
      url: f.url,
      category: f.category,
      area: f.area,
      urgency: f.urgency,
      sentiment: f.sentiment,
      tags: f.tags.join(', '),
      themes: [f.themeId, ...(f.otherThemes || [])]
        .map((id) => byId[id]?.title)
        .filter(Boolean)
        .join(' | '),
      owner: members.find((m) => m.id === owners(f, byId))?.name,
      reviewed: f.reviewed,
      followUp: f.followUp,
      followUpDue: f.followUpDue,
      ratingKind: f.rating?.kind,
      ratingValue: f.rating?.value,
      ratingMax: f.rating?.max,
    })),
    'heardoften-feedback',
  )
}
export function AddFeedback({ onClose, themeId, sample }) {
  const { save, show, themes, openFeedback, options: dimensions } = useApp()
  const { busy, error, run } = useJob()
  const [id] = useState(() => crypto.randomUUID())
  const [kind, chooseKind] = useState('')
  const [advanced, set] = useState(false)
  return (
    <Modal title="Add feedback" onClose={onClose} wide>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const body = { ...formData(e), externalId: id }
          for (const k of Object.keys(body)) if (!body[k]) delete body[k]
          if (body.createdAt) body.createdAt = new Date(body.createdAt).toISOString()
          if (body.tags) body.tags = tagsOf(body.tags)
          if (body.followUp) body.followUp = 'Requested'
          run(async () => {
            const item = await save('/feedback', withRating(body), 'Feedback added')
            onClose()
            openFeedback(item.id)
          })
        }}
      >
        <div className="formbody">
          {webDemo && <webDemo.Sample />}
          <Field
            label="Feedback"
            help="Heard Often suggests a category, area, sentiment and urgency, then looks for a matching theme."
          >
            <textarea
              data-focus
              required={!kind}
              maxLength={20000}
              rows={4}
              name="text"
              defaultValue={sample?.text}
              placeholder="Paste the customer's own words…"
            />
          </Field>
          <div className="formgrid">
            <Field label="Customer">
              <input name="person" defaultValue={sample?.person} placeholder="Name" maxLength={300} />
            </Field>
            <Field label="Company">
              <input
                name="company"
                defaultValue={sample?.company}
                placeholder="Company name"
                maxLength={300}
              />
            </Field>
            <Field label="Source">
              <input
                name="source"
                defaultValue={sample?.source || 'Manual'}
                list="channels"
                maxLength={100}
              />
              <datalist id="channels">
                {[
                  'Interview',
                  'Email',
                  'Sales call',
                  'Survey',
                  'Support',
                  'Slack',
                  'Intercom',
                  'Zendesk',
                  'Manual',
                ].map((s) => (
                  <option value={s} key={s} />
                ))}
              </datalist>
            </Field>
            <Field label="Theme">
              <Select
                name="themeId"
                defaultValue={themeId || ''}
                options={themeOptions(themes)}
                empty="Find automatically"
              />
            </Field>
          </div>
          <button
            type="button"
            className="disclosure"
            aria-expanded={advanced}
            onClick={() => set(!advanced)}
          >
            <ChevronDown />
            {advanced ? 'Hide details' : 'Add more details'}
          </button>
          <div className="formgrid" hidden={!advanced}>
            <Field label="Customer email">
              <input type="email" name="email" placeholder="name@company.com" />
            </Field>
            <Field label="Segment">
              <Select name="segment" options={segments} empty="Unspecified" />
            </Field>
            <Field label="Source link">
              <input type="url" name="url" placeholder="https://…" />
            </Field>
            <Field label="Received">
              <input type="datetime-local" name="createdAt" />
            </Field>
            {['area', 'category', 'urgency', 'sentiment'].map((k) => (
              <Field key={k} label={fields[k]}>
                <Select name={k} options={dimensions[k]} empty="Detect automatically" />
              </Field>
            ))}
            <Field label="Rating type">
              <Select
                name="ratingKind"
                value={kind}
                onChange={(e) => chooseKind(e.target.value)}
                options={Object.keys(scales)}
                empty="No rating"
              />
            </Field>
            {kind && (
              <Field label={'Rating out of ' + scales[kind]}>
                <input
                  required
                  type="number"
                  min={['NPS', 'Score'].includes(kind) ? 0 : 1}
                  max={scales[kind]}
                  name="ratingValue"
                />
              </Field>
            )}
            <Field label="Tags" wide>
              <input name="tags" placeholder="Separate with commas" />
            </Field>
            <label className="checkrow full">
              <input type="checkbox" name="followUp" />
              Customer requested a follow-up
            </label>
          </div>
          <ErrorBox error={error} />
        </div>
        <footer className="foot">
          <Btn icon={Upload} kind="ghost" onClick={() => show('import')}>
            Import CSV
          </Btn>
          <span className="grow" />
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn type="submit" kind="primary" busy={busy}>
            Add feedback
          </Btn>
        </footer>
      </form>
    </Modal>
  )
}
const csvFields = [
  'text',
  'externalId',
  'source',
  'createdAt',
  'title',
  'person',
  'email',
  'company',
  'segment',
  'url',
  'area',
  'category',
  'urgency',
  'sentiment',
  'tags',
  'ratingKind',
  'ratingValue',
  'ratingMax',
]
const template = {
  text: 'Please add PDF export to our reports.',
  externalId: 'example-1',
  source: 'Interview',
  createdAt: '',
  title: '',
  person: 'Alex Morgan',
  email: 'alex@example.com',
  company: 'Example',
  segment: 'SMB',
  url: '',
  area: 'Reporting',
  category: 'Feature request',
  urgency: '',
  sentiment: '',
  tags: 'exports, pdf',
  ratingKind: '',
  ratingValue: '',
  ratingMax: '',
}
export function ImportCSV({ onClose }) {
  const { save, go } = useApp()
  const [file, set] = useState(null),
    [map, assign] = useState({}),
    [done, finish] = useState(null)
  const { busy, error, run, setError } = useJob()
  const read = (f) =>
    run(async () => {
      set(null)
      if (!f) return
      if (f.size > 3000000) throw Error('Choose a CSV file smaller than 3 MB.')
      const data = Papa.parse(await f.text(), {
        header: true,
        skipEmptyLines: 'greedy',
        transformHeader: (v) => v.trim(),
        delimitersToGuess: [',', ';', '\t'],
      })
      const problems = data.errors.filter((e) => e.code !== 'UndetectableDelimiter')
      if (problems.length || !data.data.length)
        throw Error(problems[0]?.message || 'Include column headers and at least one row.')
      if (data.data.length > 500) throw Error('Import up to 500 rows at a time.')
      const guess = {}
      for (const col of data.meta.fields) {
        const name = col.toLowerCase().replace(/[^a-z]/g, '')
        const key =
          csvFields.find((v) => v.toLowerCase() === name) ||
          {
            feedback: 'text',
            comment: 'text',
            body: 'text',
            message: 'text',
            customer: 'person',
            name: 'person',
            date: 'createdAt',
            id: 'externalId',
            channel: 'source',
          }[name]
        if (key) guess[key] = col
      }
      assign(guess)
      set(data)
    })
  const submit = () =>
    run(async () => {
      const items = file.data.map((row) => {
        const item = { source: 'CSV' }
        for (const [k, v] of Object.entries(map))
          if (v && row[v]?.trim()) item[k] = k === 'tags' ? tagsOf(row[v]) : row[v].trim()
        return withRating(item)
      })
      finish(await save('/import', { items }))
    })
  return (
    <Modal title="Import feedback" onClose={onClose} wide>
      {done ? (
        <>
          <div className="formbody">
            <h3>
              {done.created} added · {done.duplicates} duplicates skipped
            </h3>
            <p>Imported feedback is ready to review.</p>
          </div>
          <footer className="foot">
            <Btn
              kind="primary"
              onClick={() => {
                onClose()
                go('feedback', { reviewed: ['Needs review'] })
              }}
            >
              Review feedback
            </Btn>
          </footer>
        </>
      ) : (
        <>
          <div className="formbody">
            <p>
              Choose a CSV with up to 500 rows. Include feedback text or a rating type and value. Supported
              types include NPS, CSAT, CES, Stars and Score.
            </p>
            <Btn className="fit" icon={FileDown} onClick={() => download([template], 'heardoften-template')}>
              Download template
            </Btn>
            <Field
              label="CSV file"
              help="Use unique external IDs across CSV uploads. Without them, identical rows are skipped."
            >
              <input type="file" accept=".csv,text/csv" onChange={(e) => read(e.target.files?.[0])} />
            </Field>
            {file && (
              <>
                <h3>Match columns · {file.data.length} rows</h3>
                <div className="formgrid">
                  {csvFields.map((key) => (
                    <Field
                      label={
                        key === 'text'
                          ? 'Feedback text'
                          : fields[key] ||
                            {
                              externalId: 'External ID',
                              createdAt: 'Date received',
                              tags: 'Tags',
                              email: 'Email',
                              url: 'Source link',
                              title: 'Subject',
                              ratingValue: 'Rating value',
                              ratingMax: 'Maximum rating',
                            }[key]
                      }
                      key={key}
                    >
                      <Select
                        options={file.meta.fields}
                        value={map[key] || ''}
                        onChange={(e) => assign({ ...map, [key]: e.target.value })}
                        empty="Skip column"
                      />
                    </Field>
                  ))}
                </div>
                {map.text && (
                  <div className="notice">
                    <b>First report</b>
                    <p>{file.data[0][map.text]?.slice(0, 350)}</p>
                  </div>
                )}
              </>
            )}
            <ErrorBox error={error} />
          </div>
          <footer className="foot">
            <Btn onClick={onClose}>Cancel</Btn>
            <Btn
              kind="primary"
              onClick={submit}
              disabled={!file || (!map.text && !(map.ratingKind && map.ratingValue))}
              busy={busy}
            >
              Import feedback
            </Btn>
          </footer>
        </>
      )}
    </Modal>
  )
}
export function Activity({ id, version }) {
  const { edit, user, members } = useApp()
  const [notify, select] = useState('')
  const teammates = members.filter((m) => m.active && m.id !== user.id)
  const [picking, pick] = useState(false)
  const [entries, update] = useState([])
  const [comment, set] = useState('')
  const { run, error, busy } = useJob()
  useEffect(() => {
    let active = true
    const load = () =>
      api('/activity/' + id)
        .then((data) => {
          if (active) update(data)
        })
        .catch(() => {})
    load()
    const timer = setInterval(load, 12000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [id, version])
  return (
    <section className="activity">
      <h3>Activity</h3>
      {edit && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            run(async () => {
              await api('/activity/' + id, { text: comment, notify })
              select('')
              pick(false)
              set('')
              update(await api('/activity/' + id))
            })
          }}
        >
          {!!teammates.length && (
            <IconBtn
              icon={AtSign}
              label="Notify a teammate"
              aria-expanded={picking}
              onClick={() => {
                if (picking) select('')
                pick(!picking)
              }}
            />
          )}
          <input
            required
            maxLength={3000}
            placeholder="Write an internal note…"
            aria-label="Internal note"
            value={comment}
            onChange={(e) => set(e.target.value)}
          />
          <Btn type="submit" busy={busy} disabled={!comment.trim()}>
            Post
          </Btn>
        </form>
      )}
      {edit && picking && (
        <div className="noteRecipient">
          <Field label="Notify in My work">
            <Select
              value={notify}
              onChange={(e) => select(e.target.value)}
              options={memberOptions(teammates)}
              empty="No notification"
            />
          </Field>
        </div>
      )}
      <ErrorBox error={error} />
      {entries.map((e) => (
        <div key={e.n} className="entry">
          <Avatar name={e.actor} size={26} />
          <div>
            <b>{e.actor}</b> <time title={timeLabel(e.at)}>{ago(e.at)}</time>
            <p>{e.action === 'Commented' ? e.detail : e.action + (e.detail ? ' · ' + e.detail : '')}</p>
          </div>
        </div>
      ))}
      {!entries.length && <p className="muted">No notes or changes yet.</p>}
    </section>
  )
}
function Suggestions({ item, choose }) {
  const { byId } = useApp()
  const [result, set] = useState(null)
  useEffect(() => {
    let active = true
    api('/feedback/' + item.id + '/suggestions')
      .then((data) => {
        if (active) set(data)
      })
      .catch(() => {
        if (active) set({ suggested: [], limited: true })
      })
    return () => {
      active = false
    }
  }, [item.id, item.version])
  if (!result) return <p className="muted">Checking related themes…</p>
  return (
    <div className="stack">
      {result.limited && (
        <p className="muted">Some suggestions are unavailable. You can still link a theme manually.</p>
      )}
      {!!result.suggested.length && <h4>Possible matches</h4>}
      {result.suggested.map(
        (m) =>
          byId[m.themeId] && (
            <div key={m.themeId} className="linked">
              <div className="grow">
                <b>{byId[m.themeId].title}</b>
                <p className="muted">{m.reasons.join(' · ')}</p>
              </div>
              <Btn kind="small" icon={Link2} onClick={() => choose(m.themeId)}>
                Link
              </Btn>
            </div>
          ),
      )}
    </div>
  )
}
function ReportStepper({ item, disabled }) {
  const { page, filters, feedback, all, user, byId, openFeedback } = useApp()
  const list =
    page === 'feedback'
      ? filterItems(filters.archived ? all.filter((f) => f.archived) : feedback, filters, byId, user.id)
      : []
  if (filters.sort === 'Oldest') list.reverse()
  if (filters.sort === 'Urgency')
    list.sort((a, b) => priorities.indexOf(a.urgency) - priorities.indexOf(b.urgency))
  const index = list.findIndex((f) => f.id === item.id)
  const move = (step) => {
    const next = list[index + step]
    if (index >= 0 && next && !disabled) openFeedback(next.id, true)
  }
  useEffect(() => {
    if (disabled || index < 0) return
    const onKey = (e) => {
      if (
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.shiftKey ||
        e.repeat ||
        document.querySelectorAll('dialog[open]').length !== 1
      )
        return
      if (e.target.closest('input,textarea,select,[contenteditable]') || window.getSelection()?.toString())
        return
      if (e.key === 'j' || e.key === 'k') {
        e.preventDefault()
        move(e.key === 'j' ? 1 : -1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  if (index < 0 || list.length < 2) return null
  return (
    <div className="report-nav">
      <IconBtn
        icon={ChevronUp}
        label="Previous report (K)"
        disabled={disabled || index === 0}
        onClick={() => move(-1)}
      />
      <small>
        {index + 1} / {fmt(list.length)}
      </small>
      <IconBtn
        icon={ChevronDown}
        label="Next report (J)"
        disabled={disabled || index === list.length - 1}
        onClick={() => move(1)}
      />
    </div>
  )
}
export function FeedbackDetail({ item: f, onClose }) {
  const {
    members,
    themes,
    byId,
    edit,
    openTheme,
    save,
    show,
    go,
    options: dimensions,
    filters,
    page,
    feedback,
    user,
    openFeedback,
  } = useApp()
  const { busy, error, run } = useJob()
  const [editing, setEdit] = useState(false)
  if (!f)
    return (
      <Modal title="Feedback" onClose={onClose}>
        <Empty title="Feedback unavailable" />
      </Modal>
    )
  const primary = byId[f.themeId]
  const queue =
    page === 'feedback' && filters.reviewed?.includes('Needs review') && !f.reviewed
      ? filterItems(feedback, filters, byId, user.id).filter((item) => !item.reviewed && item.id !== f.id)
      : []
  if (filters.sort === 'Oldest') queue.reverse()
  if (filters.sort === 'Urgency')
    queue.sort((a, b) => priorities.indexOf(a.urgency) - priorities.indexOf(b.urgency))
  const reviewNext = () =>
    run(async () => {
      await save('/feedback/bulk', { items: refs([f]), patch: { reviewed: true } }, 'Marked reviewed')
      if (queue.length) openFeedback(queue[0].id, true)
      else onClose()
    })
  const update = (patch) => run(() => save('/feedback/bulk', { items: refs([f]), patch }, 'Changes saved'))
  const other = (f.otherThemes || []).map((id) => byId[id]).filter(Boolean)
  const choices = themes.filter((t) => t.id !== f.themeId && !other.includes(t))
  return (
    <Modal
      drawer
      className="report-details"
      title="Feedback details"
      onClose={onClose}
      extra={
        <>
          <ReportStepper item={f} disabled={busy || !!editing} />
          <CopyButton kind="small" value={location.origin + '/#/feedback/' + f.id}>
            Copy link
          </CopyButton>
        </>
      }
    >
      <div className="detailbody">
        <div className="identity">
          <Avatar name={f.person || f.email} size={40} />
          <div className="grow">
            <h3>{f.person || f.email || 'Anonymous'}</h3>
            <p>{[f.company, f.segment].filter(Boolean).join(' · ') || 'No company details'}</p>
          </div>
          {edit && (
            <Btn kind="small" onClick={() => setEdit(editing ? false : f)}>
              {editing ? 'Cancel' : 'Edit details'}
            </Btn>
          )}
        </div>
        {editing ? (
          <form
            className="formgrid inset"
            onSubmit={(e) => {
              e.preventDefault()
              const data = formData(e)
              run(async () => {
                await save(
                  '/feedback/bulk',
                  { items: [{ id: f.id, version: Number(data.version) }], patch: data },
                  'Details updated',
                )
                setEdit(false)
              })
            }}
          >
            <input type="hidden" name="version" value={editing.version} />
            {f.version !== editing.version && (
              <div className="notice">
                A teammate updated this report. Cancel and reopen the editor to work from the latest version.
              </div>
            )}
            {['person', 'email', 'company', 'segment', 'url'].map((k) => (
              <Field key={k} label={fields[k] || { email: 'Email', url: 'Source URL' }[k]} wide={k === 'url'}>
                <input
                  type={k === 'email' ? 'email' : k === 'url' ? 'url' : 'text'}
                  name={k}
                  defaultValue={f[k] || ''}
                />
              </Field>
            ))}
            {!f.scoreOnly && (
              <Field label="Team translation" wide help="Optional. The original report stays unchanged.">
                <textarea
                  maxLength={20000}
                  name="translation"
                  rows={3}
                  defaultValue={f.translation || ''}
                  dir="auto"
                />
              </Field>
            )}
            <Btn type="submit" kind="primary" busy={busy}>
              Save details
            </Btn>
          </form>
        ) : (
          f.email && <span className="muted">{f.email}</span>
        )}
        <div className="originline">
          <SourceIcon name={f.source} size={18} />
          <b>{f.source}</b>
          <span>{timeLabel(f.createdAt)}</span>
          {f.url && (
            <a href={f.url} target="_blank" rel="noreferrer">
              Original <ExternalLink size={14} />
            </a>
          )}
        </div>
        {f.duplicateOf && (
          <Btn className="fit" icon={Link2} onClick={() => openFeedback(f.duplicateOf)}>
            View kept report
          </Btn>
        )}
        {f.title && <h3>{f.title}</h3>}
        {f.rating && (
          <div>
            <Rating rating={f.rating} detailed />
          </div>
        )}
        {!f.scoreOnly && <HighlightedQuote key={f.id} item={f} />}
        {f.translation && (
          <div className="notice">
            <b>Team translation</b>
            <p dir="auto">{f.translation}</p>
          </div>
        )}
        <div className="rel-filters">
          {!f.archived && !f.scoreOnly && (
            <Btn kind="small" icon={ScanSearch} onClick={() => show('related', { id: f.id })}>
              Find similar feedback
            </Btn>
          )}
          <TriageAssist item={f} />
        </div>
        {f.lastContactAt && (
          <div className="notice">
            Last contact · {timeLabel(f.lastContactAt)} · {f.lastContactVia}
          </div>
        )}
        {edit && !f.archived && !f.viaPortal && f.followUp === 'Requested' && (
          <Btn className="fit" icon={MessagesSquare} onClick={() => show('contact', { item: f })}>
            Prepare follow-up
          </Btn>
        )}
        {f.portalCheck && (
          <div className="notice">
            Customer receipt · <b>{f.portalCheck}</b> · {timeLabel(f.portalCheckedAt)}
          </div>
        )}
        {edit && f.viaPortal && (
          <Btn className="fit" icon={MessagesSquare} onClick={() => go('collect', { respond: f.id })}>
            View conversation
          </Btn>
        )}
        {f.routedBy && <p className="muted">Routed by {f.routedBy}</p>}
        <div className="row spread">
          <h3>Classification</h3>
          <span className={'reviewstate ' + (f.reviewed ? 'ok' : '')}>
            {f.reviewed ? 'Reviewed' : 'Needs review'}
          </span>
        </div>
        <div className="formgrid compact">
          {['category', 'area', 'sentiment', 'urgency', 'ownerId', 'followUp'].map((k) => (
            <Field key={k} label={fields[k]}>
              <Select
                options={
                  k === 'ownerId'
                    ? memberOptions(members)
                    : k === 'followUp'
                      ? ['None', 'Requested', 'Done']
                      : dimensions[k]
                }
                empty={
                  k === 'ownerId'
                    ? primary?.ownerId
                      ? 'Theme owner · ' + (members.find((m) => m.id === primary.ownerId)?.name || '')
                      : 'Unassigned'
                    : undefined
                }
                disabled={!edit || busy}
                value={f[k] || ''}
                onChange={(e) => update({ [k]: e.target.value })}
              />
            </Field>
          ))}
        </div>
        {f.followUp === 'Requested' && (
          <form
            className="row bottom"
            key={f.id + '-' + f.followUpDue}
            onSubmit={(e) => {
              e.preventDefault()
              update({ followUpDue: e.currentTarget.elements.followUpDue.value })
            }}
          >
            <Field label="Follow-up due">
              <input type="date" name="followUpDue" defaultValue={f.followUpDue || ''} disabled={!edit} />
            </Field>
            {edit && (
              <Btn type="submit" busy={busy}>
                Save date
              </Btn>
            )}
          </form>
        )}
        <form
          key={f.id + f.tags.join()}
          className="row bottom"
          onSubmit={(e) => {
            e.preventDefault()
            update({ tags: tagsOf(e.currentTarget.elements.tags.value) })
          }}
        >
          <Field label="Tags">
            <input
              name="tags"
              placeholder="Separate tags with commas"
              disabled={!edit}
              defaultValue={f.tags.join(', ')}
            />
          </Field>
          {edit && (
            <Btn busy={busy} type="submit">
              Save tags
            </Btn>
          )}
        </form>
        <div className="row spread">
          <h3>Linked themes</h3>
          {edit && (
            <Btn
              kind="text"
              icon={Plus}
              onClick={() => show('theme', { items: [f], suggestion: f.suggestedTitle })}
            >
              New theme
            </Btn>
          )}
        </div>
        {[primary, ...other].filter(Boolean).map((t) => (
          <div className="linked" key={t.id}>
            <button onClick={() => openTheme(t.id)}>
              <ThemeIcon theme={t} />
              <b>{t.title}</b>
              <ArrowUpRight size={16} />
            </button>
            {edit && (
              <IconBtn
                label={'Unlink ' + t.title}
                icon={X}
                onClick={() =>
                  update(
                    t === primary
                      ? { themeId: null }
                      : { otherThemes: f.otherThemes.filter((id) => id !== t.id) },
                  )
                }
              />
            )}
          </div>
        ))}
        {!!primary && !!f.matchScore && (
          <div className="muted">
            Matched automatically · {Math.round(f.matchScore * 100)}% similarity
            {f.matchReasons?.length ? ' · ' + f.matchReasons.slice(0, 4).join(', ') : ''}
          </div>
        )}
        {edit && (
          <div className="row">
            <Select
              aria-label="Link to a theme"
              value=""
              disabled={busy}
              empty={primary ? 'Link an additional theme' : 'Choose a theme'}
              options={themeOptions(choices)}
              onChange={(e) => {
                if (e.target.value)
                  update(
                    primary
                      ? { otherThemes: [...(f.otherThemes || []), e.target.value] }
                      : { themeId: e.target.value },
                  )
              }}
            />
          </div>
        )}
        {!edit && !primary && <span className="muted">No theme assigned.</span>}
        {edit && !primary && !f.archived && !f.scoreOnly && (
          <Suggestions item={f} choose={(themeId) => update({ themeId })} />
        )}
        <Activity id={f.id} version={f.version} />
      </div>
      {edit && (
        <div className="detailfoot">
          <ErrorBox error={error} />
          <footer className="foot">
            <Btn
              kind="ghost"
              icon={f.archived ? Undo2 : Archive}
              busy={busy}
              onClick={() =>
                run(async () => {
                  await save(
                    '/feedback/bulk',
                    { items: refs([f]), patch: { archived: !f.archived } },
                    f.archived ? 'Restored to inbox' : 'Moved to archive',
                  )
                  onClose()
                })
              }
            >
              {f.archived ? 'Restore' : 'Archive'}
            </Btn>
            <div className="grow" />
            {queue.length > 0 ? (
              <Btn kind="primary" icon={CheckCheck} busy={busy} onClick={reviewNext}>
                Review and next
              </Btn>
            ) : (
              <Btn
                kind={f.reviewed ? '' : 'primary'}
                icon={f.reviewed ? Undo2 : Check}
                busy={busy}
                onClick={() => update({ reviewed: !f.reviewed })}
              >
                {f.reviewed ? 'Reopen review' : 'Mark reviewed'}
              </Btn>
            )}
          </footer>
        </div>
      )}
    </Modal>
  )
}
export function BulkEdit({ items, onClose, clear }) {
  const { save, themes, members, options: dimensions } = useApp()
  const [key, set] = useState('themeId')
  const { busy, error, run } = useJob()
  const opts = {
    themeId: themeOptions(themes),
    ownerId: memberOptions(members),
    followUp: ['None', 'Requested', 'Done'],
  }
  return (
    <Modal title={'Update ' + items.length + ' reports'} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const value = e.currentTarget.elements.value.value
          run(async () => {
            await save(
              '/feedback/bulk',
              { items: refs(items), patch: { [key]: value } },
              'Updated ' + items.length + ' reports',
            )
            clear()
            onClose()
          })
        }}
      >
        <div className="formbody">
          <Field label="Field">
            <Select
              options={['themeId', 'ownerId', 'category', 'area', 'sentiment', 'urgency', 'followUp'].map(
                (v) => ({ value: v, label: fields[v] }),
              )}
              value={key}
              onChange={(e) => set(e.target.value)}
            />
          </Field>
          <Field label={fields[key]}>
            <Select
              key={key}
              name="value"
              options={opts[key] || dimensions[key]}
              empty={
                key === 'themeId' ? 'No primary theme' : key === 'ownerId' ? 'Inherit from theme' : undefined
              }
            />
          </Field>
          <ErrorBox error={error} />
        </div>
        <footer className="foot">
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn busy={busy} type="submit" kind="primary">
            Apply to selection
          </Btn>
        </footer>
      </form>
    </Modal>
  )
}
export function Feedback() {
  const {
    all,
    feedback,
    filters,
    setFilters,
    user,
    members,
    byId,
    show,
    openFeedback,
    save,
    edit,
    views,
    revision,
    go,
  } = useApp()
  const { run, busy, error } = useJob()
  const sort = ['Newest', 'Oldest', 'Urgency'].includes(filters.sort) ? filters.sort : 'Newest'
  const sortBy = (sort) => setFilters({ ...filters, sort })
  const [selection, setSel] = useState([])
  const densityKey = 'sonora-density-' + user.id
  const [compact, toggleDensity] = useState(() => readPreference(densityKey) === 'compact')
  const [page, turn] = useState(0)
  const archived = !!filters.archived
  const { toast } = useApp()
  const view = views.find((v) => v.id === filters.view)
  const items = filterItems(archived ? all.filter((f) => f.archived) : feedback, filters, byId, user.id)
  if (sort === 'Oldest') items.reverse()
  if (sort === 'Urgency') items.sort((a, b) => priorities.indexOf(a.urgency) - priorities.indexOf(b.urgency))
  const available =
    edit && !archived && filters.reviewed?.includes('Needs review')
      ? items.filter((f) => !f.reviewed && !owners(f, byId)).slice(0, 100)
      : []
  const claim = (limit) =>
    run(async () => {
      const { ids } = await save('/feedback/claim', { items: refs(available), limit })
      toast('Assigned ' + ids.length + ' ' + (ids.length === 1 ? 'report' : 'reports') + ' to you')
      go('feedback', { batch: ids, sort, reviewed: ['Needs review'], ownerId: ['me'] }, ['feedback', ids[0]])
    })
  const pageCount = Math.max(1, Math.ceil(items.length / 30)),
    current = Math.min(pageCount - 1, page)
  const rows = items.slice(current * 30, current * 30 + 30)
  const selected = items.filter((f) => selection.includes(f.id))
  const clear = () => setSel([])
  const checked = rows.length > 0 && rows.every((r) => selection.includes(r.id))
  const update = (patch) =>
    run(async () => {
      await save(
        '/feedback/bulk',
        { items: refs(selected), patch },
        'Updated ' + selected.length + ' reports',
      )
      clear()
    })
  useEffect(() => {
    turn(0)
    clear()
  }, [JSON.stringify(filters), sort])
  const modes = [
    ['All feedback', {}],
    ['Needs review', { reviewed: ['Needs review'] }],
    ['No theme', { themeId: ['none'] }],
    ['Follow-up', { followUp: ['Requested'] }],
    ['Archived', { archived: true }],
  ]
  const changeMode = (patch) => {
    const { archived, reviewed, themeId, followUp, view, ...rest } = filters
    setFilters({ ...rest, ...patch })
  }
  const mode = archived
    ? 'Archived'
    : filters.followUp?.[0] === 'Requested'
      ? 'Follow-up'
      : filters.themeId?.[0] === 'none'
        ? 'No theme'
        : filters.reviewed?.[0] === 'Needs review'
          ? 'Needs review'
          : 'All feedback'
  return (
    <>
      <Header title={view?.name || 'Feedback'} sub={fmt(items.length) + ' reports'}>
        <Menu trigger={(p) => <IconBtn icon={Ellipsis} label="Feedback actions" {...p} />}>
          {edit && (
            <Option icon={Upload} onClick={() => show('import')}>
              Import CSV
            </Option>
          )}
          {!webDemo && (
            <Option icon={Link2} onClick={() => show('shareSearch')}>
              Share search
            </Option>
          )}
          {edit && (
            <Option icon={AudioLines} onClick={() => show('transcript')}>
              Import transcript
            </Option>
          )}
          {!archived && (
            <Option icon={ListChecks} onClick={() => go('insights', { ...filters, tab: 'quality' })}>
              Check data quality
            </Option>
          )}
          {!archived && (
            <Option icon={MessageCircleQuestion} onClick={() => go('ask', filters)}>
              Ask Heard Often
            </Option>
          )}
          <Option
            icon={FileDown}
            disabled={!items.length}
            onClick={() => exportFeedback(items, byId, members)}
          >
            Export results
          </Option>
          {view && !view.builtin && (
            <Option
              icon={Bell}
              onClick={() =>
                run(() =>
                  save(
                    '/views/' + view.id + '/alerts',
                    { active: !view.alerts },
                    view.alerts ? 'Tracking stopped' : 'Tracking new matches in My work',
                  ),
                )
              }
            >
              {view.alerts ? 'Stop tracking new matches' : 'Track new matches'}
            </Option>
          )}
          {view && !view.builtin && (
            <Option
              icon={Archive}
              onClick={() =>
                run(async () => {
                  await save('/views/' + view.id + '/hide', {}, 'View hidden')
                  go('feedback')
                })
              }
            >
              Hide saved view
            </Option>
          )}
        </Menu>
        <AddButton />
      </Header>
      <div className="tabs">
        {modes.map(([label, patch]) => (
          <button key={label} className={mode === label ? 'active' : ''} onClick={() => changeMode(patch)}>
            {label}
          </button>
        ))}
      </div>
      <div className="toolbar">
        <TextSearch
          value={filters.q || ''}
          onChange={(q) => setFilters({ ...filters, q })}
          placeholder="Search feedback…"
          action={
            <button
              type="button"
              className="search-tools"
              aria-label="Advanced search"
              title="Advanced search"
              onClick={() => show('advanced')}
            >
              <SlidersHorizontal />
            </button>
          }
        />
        <DateButton
          days={filters.days || 0}
          custom={filters.period}
          openCustom={() => show('advanced', { dates: true })}
          set={(days) => setFilters({ ...filters, days, period: undefined, date: undefined })}
        />
        <FilterButton filters={filters} set={setFilters} />
        <Btn
          icon={Bookmark}
          className="save-inbox-view"
          aria-label="Save view"
          title="Save view"
          onClick={() => {
            const { view, archived, ...rest } = filters
            show('saveview', { filters: rest })
          }}
        >
          <span>Save view</span>
        </Btn>
        <Menu
          trigger={(p) => (
            <Btn icon={ArrowUpDown} {...p}>
              {sort}
            </Btn>
          )}
        >
          {['Newest', 'Oldest', 'Urgency'].map((v) => (
            <Option key={v} active={v === sort} onClick={() => sortBy(v)}>
              {v}
            </Option>
          ))}
        </Menu>
      </div>
      <Chips filters={filters} set={setFilters} />
      <ErrorBox error={error} />
      {!!view?.incoming?.length && (
        <div className="reviewbar">
          <span>
            {view.incoming.length} new {view.incoming.length === 1 ? 'match' : 'matches'} in {view.name}
          </span>
          <Btn kind="small" onClick={() => openFeedback(view.incoming[0].id)}>
            Open newest
          </Btn>
          <Btn
            kind="small"
            busy={busy}
            onClick={() =>
              run(() =>
                save('/views/' + view.id + '/alerts', { active: true, through: revision }, 'Marked seen'),
              )
            }
          >
            Mark seen
          </Btn>
        </div>
      )}
      {!selected.length && mode === 'Needs review' && items.length > 0 && edit && (
        <div className="reviewbar">
          <span>{items.length} waiting for review in this view</span>
          {!!available.length && (
            <Menu
              trigger={(p) => (
                <Btn kind="small" busy={busy} {...p}>
                  Claim reports
                  <ChevronDown size={15} />
                </Btn>
              )}
            >
              <Option onClick={() => claim(1)}>Assign the next one to me</Option>
              {available.length > 1 && <Option onClick={() => claim(5)}>Take up to 5 unassigned</Option>}
              {available.length > 5 && <Option onClick={() => claim(10)}>Take up to 10 unassigned</Option>}
            </Menu>
          )}
          <Btn kind="small" icon={ListChecks} onClick={() => openFeedback(items[0].id)}>
            Start review
          </Btn>
        </div>
      )}
      {selected.length > 0 && (
        <div className="bulkbar">
          <b>{selected.length} selected</b>
          <Btn
            kind="small"
            disabled={busy}
            icon={SlidersHorizontal}
            onClick={() => show('bulk', { items: selected, clear })}
          >
            Edit
          </Btn>
          <Btn kind="small" icon={Layers} onClick={() => show('theme', { items: selected, clear })}>
            Create theme
          </Btn>
          {!archived && selected.filter((f) => !f.scoreOnly).length >= 2 && (
            <Btn
              kind="small"
              className="suggest-groups"
              icon={ScanSearch}
              disabled={busy}
              onClick={() => show('grouping', { items: selected.filter((f) => !f.scoreOnly), clear })}
            >
              Suggest themes
            </Btn>
          )}
          <Btn kind="small" icon={CheckCheck} disabled={busy} onClick={() => update({ reviewed: true })}>
            Mark reviewed
          </Btn>
          <Btn
            kind="small"
            icon={archived ? Undo2 : Archive}
            disabled={busy}
            onClick={() => update({ archived: !archived })}
          >
            {archived ? 'Restore' : 'Archive'}
          </Btn>
          <IconBtn icon={X} label="Clear selection" onClick={clear} />
        </div>
      )}
      {rows.length ? (
        <div className={'panel feedbacklist' + (compact ? ' condensed' : '')}>
          <div className="fbtop">
            {edit && (
              <input
                type="checkbox"
                aria-label="Select this page"
                checked={checked}
                onChange={() => setSel(checked ? [] : rows.map((r) => r.id))}
              />
            )}
            <span>Customer feedback</span>
            <span className="grow" />
            <span>Classification</span>
            <IconBtn
              label={compact ? 'Comfortable rows' : 'Compact rows'}
              icon={compact ? Rows2 : Rows3}
              aria-pressed={compact}
              onClick={() => {
                savePreference(densityKey, compact ? 'comfortable' : 'compact')
                toggleDensity(!compact)
              }}
            />
          </div>
          {rows.map((f) => {
            const theme = byId[f.themeId]
            const owner = members.find((m) => m.id === owners(f, byId))
            return (
              <div className={'fbrow' + (selection.includes(f.id) ? ' selected' : '')} key={f.id}>
                {edit && (
                  <input
                    type="checkbox"
                    aria-label={'Select report by ' + (f.person || 'Anonymous')}
                    checked={selection.includes(f.id)}
                    onChange={(e) =>
                      setSel(e.target.checked ? [...selection, f.id] : selection.filter((id) => id !== f.id))
                    }
                  />
                )}
                <button className="fbmain" onClick={() => openFeedback(f.id)}>
                  <div className="fbcopy">
                    <div className="fbmeta">
                      <SourceIcon name={f.source} size={18} />
                      <b>{f.person || f.email || 'Anonymous'}</b>
                      {f.company && <span>{f.company}</span>}
                      <time title={timeLabel(f.createdAt)}>{ago(f.createdAt)}</time>
                      {!f.reviewed && <i title="Needs review" />}
                    </div>
                    <p dir="auto">{f.text}</p>
                    <div className="fbtags">
                      <Rating rating={f.rating} />
                      <span>{f.area}</span>
                      {theme && (
                        <span>
                          <Layers />
                          {theme.title}
                          {f.otherThemes?.length ? ' +' + f.otherThemes.length : ''}
                        </span>
                      )}
                      {f.followUp === 'Requested' && <span>Follow-up</span>}
                      {f.portalCheck && <span>{f.portalCheck}</span>}
                    </div>
                  </div>
                  <div className="fbtype">
                    <Sentiment value={f.sentiment} />
                    <span>{f.category}</span>
                    <div className="row">
                      {owner && <Avatar name={owner.name} size={20} />}
                      <span className={'urgency ' + f.urgency}>{f.urgency}</span>
                    </div>
                  </div>
                </button>
              </div>
            )
          })}
        </div>
      ) : (
        <Empty
          icon={Inbox}
          title="No reports in this view"
          action={<Btn onClick={() => setFilters({})}>All feedback</Btn>}
        >
          Try a different search or date range.
        </Empty>
      )}
      {pageCount > 1 && (
        <footer className="pagination">
          <IconBtn
            label="Previous page"
            icon={ArrowLeft}
            disabled={!current}
            onClick={() => {
              turn(current - 1)
              window.scrollTo(0, 0)
            }}
          />
          Page {current + 1} of {pageCount}
          <IconBtn
            label="Next page"
            icon={ArrowRight}
            disabled={current === pageCount - 1}
            onClick={() => {
              turn(current + 1)
              window.scrollTo(0, 0)
            }}
          />
        </footer>
      )}
    </>
  )
}
