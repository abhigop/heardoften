import { useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  FileText,
  Pencil,
  RotateCcw,
  Upload,
  UserRoundPen,
} from 'lucide-react'
import { Btn, ErrorBox, Field, IconBtn, Modal, Select, TextSearch, useApp, useJob } from './ui.jsx'
import { dayKey, segments } from '../shared/model.js'
import {
  callDetails,
  maskContacts,
  parseTranscript,
  transcriptItems,
  transcriptLimits,
} from '../shared/transcript.js'
import './transcript.css'

const example = [
  '[00:10] Interviewer: Walk me through how you put the monthly review together.',
  '[00:17] Maya Chen (Customer): We spend half an hour copying charts into slides. I need a PDF export that keeps our dashboard layout.',
  '[00:30] Interviewer: And how does the team get that report?',
  '[00:37] Maya Chen (Customer): I send the same email every Monday. Could you schedule reports for us?',
  '[00:48] Maya Chen (Customer): Thank you!',
].join('\n')

const initialDetails = {
  name: '',
  source: 'Interview',
  company: '',
  segment: '',
  date: '',
  url: '',
  reference: '',
}
const display = (speaker) => speaker || 'Unlabelled'
const countLabel = (n) => n + (n === 1 ? ' quote' : ' quotes')

function PasteCall({ raw, setRaw, details, setDetails, run, busy, setError }) {
  const input = useRef(null)
  const field = (key) => ({
    value: details[key],
    onChange: (e) => setDetails({ ...details, [key]: e.target.value }),
  })
  function load(files) {
    if (!files?.length) return
    run(async () => {
      if (files.length !== 1) throw Error('Choose one transcript at a time.')
      const file = files[0]
      if (file.size > transcriptLimits.bytes) throw Error('Choose a transcript up to 1 MB.')
      let contents
      try {
        contents = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      } catch {
        throw Error('Choose a UTF-8 text, WebVTT or SRT file.')
      }
      if (!contents.trim() || contents.includes('\0')) throw Error('Choose a text file with dialogue.')
      setRaw(contents)
    })
  }
  return (
    <>
      <div
        className="tr-upload"
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes('Files')) event.preventDefault()
        }}
        onDrop={(event) => {
          if (!event.dataTransfer.files.length) return
          event.preventDefault()
          load(event.dataTransfer.files)
        }}
      >
        <div className="tr-row">
          <h3>Call transcript</h3>
          <div className="tr-actions">
            {!raw.trim() && (
              <Btn
                kind="text"
                disabled={busy}
                onClick={() => {
                  setError('')
                  setRaw(example)
                  setDetails({
                    ...details,
                    name: details.name || 'Monthly reporting interview',
                    company: details.company || 'Marigold Studio',
                  })
                }}
              >
                Try example
              </Btn>
            )}
            <input
              ref={input}
              type="file"
              accept=".txt,.vtt,.srt,text/plain,text/vtt,application/x-subrip"
              aria-label="Transcript file"
              hidden
              onChange={(e) => {
                load(e.target.files)
                e.target.value = ''
              }}
            />
            <Btn icon={Upload} kind="small" disabled={busy} onClick={() => input.current.click()}>
              Choose file
            </Btn>
          </div>
        </div>
        <textarea
          data-focus
          rows={6}
          value={raw}
          aria-label="Paste transcript"
          disabled={busy}
          onChange={(e) => {
            setRaw(e.target.value)
            setError('')
          }}
          placeholder={
            'Paste text or drop a TXT, VTT or SRT file…\n\n[00:05] Interviewer: What took the most time?\n[00:09] Customer: I had to re-enter every expense.'
          }
        />
        <small>Up to 1 MB. You’ll choose the speakers and quotes before anything is sent to Heard Often.</small>
      </div>
      <div className="formgrid">
        <Field label="Call name">
          <input maxLength={150} placeholder="e.g. Onboarding interview" {...field('name')} />
        </Field>
        <Field label="Source">
          <input list="tr-sources" placeholder="Interview" maxLength={100} {...field('source')} />
          <datalist id="tr-sources">
            {['Interview', 'Sales call', 'Support call', 'Zoom', 'Microsoft Teams', 'Google Meet'].map(
              (s) => (
                <option key={s} value={s} />
              ),
            )}
          </datalist>
        </Field>
        <Field label="Company">
          <input placeholder="Default for all speakers" maxLength={300} {...field('company')} />
        </Field>
        <Field label="Call date">
          <input type="date" max={dayKey(new Date())} {...field('date')} />
        </Field>
        <Field
          label="Link to original call"
          help="Everyone in the workspace can see this link. Omit private access codes."
          wide
        >
          <input type="url" placeholder="https://…" maxLength={2048} {...field('url')} />
        </Field>
      </div>
      <details className="tr-details" open={details.reference || details.segment ? true : undefined}>
        <summary>Segment and call ID</summary>
        <div className="formgrid">
          <Field label="Segment">
            <Select options={segments} empty="Unspecified" {...field('segment')} />
          </Field>
          <Field label="Call ID" help="Optional. Use distinct IDs for calls that have identical transcripts.">
            <input maxLength={100} placeholder="e.g. Interview 108" {...field('reference')} />
          </Field>
        </div>
      </details>
    </>
  )
}

function Speaker({ speaker, profile, rows, setQuotes, setProfile }) {
  const [open, setOpen] = useState(false)
  const name = display(speaker)
  const subtitle = [
    !profile.person && !profile.email ? 'Anonymous' : profile.person !== speaker ? profile.person : '',
    profile.email,
    profile.company,
    profile.segment,
  ]
    .filter(Boolean)
    .join(' · ')
  const eligible = rows.filter((q) => !q.sent && !q.noise)
  const chosen = rows.filter((q) => q.selected).length
  const all = chosen > 0 && eligible.every((q) => q.selected)
  return (
    <div className="tr-speaker">
      <div className="tr-row">
        <label>
          <input
            type="checkbox"
            aria-label={'Select speaker ' + name}
            checked={all}
            ref={(node) => {
              if (node) node.indeterminate = chosen > 0 && !all
            }}
            disabled={!eligible.length && !chosen}
            onChange={() =>
              setQuotes((prev) =>
                prev.map((q) =>
                  q.speaker !== speaker || q.sent ? q : { ...q, selected: !all && (q.selected || !q.noise) },
                ),
              )
            }
          />
          <span>
            <b>{name}</b>
            {subtitle && <small>{subtitle}</small>}
          </span>
        </label>
        <span className="tr-count">
          {chosen} / {rows.length}
        </span>
        <IconBtn
          label={'Edit customer details for ' + name}
          icon={UserRoundPen}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        />
      </div>
      {open && (
        <div className="formgrid">
          <Field label="Customer name">
            <input
              maxLength={300}
              value={profile.person}
              placeholder="Anonymous"
              onChange={(e) => setProfile({ ...profile, person: e.target.value })}
            />
          </Field>
          <Field label="Customer email">
            <input
              type="email"
              maxLength={300}
              value={profile.email}
              placeholder="Optional"
              onChange={(e) => setProfile({ ...profile, email: e.target.value })}
            />
          </Field>
          <Field label="Customer company">
            <input
              maxLength={300}
              value={profile.company || ''}
              placeholder="Use call company"
              onChange={(e) => setProfile({ ...profile, company: e.target.value })}
            />
          </Field>
          <Field label="Customer segment">
            <Select
              value={profile.segment || ''}
              options={segments}
              empty="Use call segment"
              onChange={(e) => setProfile({ ...profile, segment: e.target.value })}
            />
          </Field>
        </div>
      )}
    </div>
  )
}

function Quote({ q, original, profiles, onChange }) {
  const [open, setOpen] = useState(false)
  const n = q.index + 1
  const edited = q.text !== original.text || q.speaker !== original.speaker
  const invalid = q.selected && (!q.text.trim() || q.text.length > transcriptLimits.text)
  return (
    <div className={'tr-quote' + (q.selected ? ' picked' : '')}>
      <div className="tr-row">
        <label className="tr-attribution">
          <input
            type="checkbox"
            checked={q.selected}
            aria-label={'Include quote ' + n}
            disabled={q.sent}
            onChange={(e) => onChange({ selected: e.target.checked })}
          />
          {q.time && <span className="tr-time">{q.time}</span>}
          <b>{display(q.speaker)}</b>
          {q.sent ? (
            <small>Imported</small>
          ) : q.unmasked ? (
            <small>Masked</small>
          ) : edited ? (
            <small>Edited</small>
          ) : (
            q.noise && <small>Small talk</small>
          )}
        </label>
        {!q.sent && (
          <IconBtn
            icon={open ? Check : Pencil}
            label={(open ? 'Finish editing quote ' : 'Edit quote ') + n}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          />
        )}
      </div>
      {open ? (
        <div className="tr-edit">
          {profiles.size > 1 && (
            <Select
              aria-label={'Speaker for quote ' + n}
              options={[...profiles.keys()].map((value) => ({ value, label: display(value) }))}
              value={q.speaker}
              onChange={(e) => onChange({ speaker: e.target.value })}
            />
          )}
          <textarea
            aria-label={'Quote ' + n + ' text'}
            value={q.text}
            maxLength={transcriptLimits.text}
            rows={4}
            onChange={(e) => onChange({ text: e.target.value })}
          />
          <div className="tr-actions">
            {edited && (
              <Btn
                kind="text"
                icon={RotateCcw}
                onClick={() => onChange({ text: original.text, speaker: original.speaker })}
              >
                Restore original
              </Btn>
            )}
            <Btn kind="small" onClick={() => setOpen(false)}>
              Done
            </Btn>
          </div>
        </div>
      ) : (
        <p>{q.text || 'Empty quote'}</p>
      )}
      {invalid && <ErrorBox error="Edit this quote to 1–20,000 characters or deselect it." />}
    </div>
  )
}

function PrivacyCheck({ quotes, setQuotes }) {
  const changes = useMemo(() => {
    const changes = new Map()
    for (const q of quotes) {
      if (!q.selected) continue
      const masked = maskContacts(q.text)
      if (masked !== q.text) changes.set(q.index, masked)
    }
    return changes
  }, [quotes])
  const masked = quotes.filter((q) => q.selected && q.unmasked).length
  if (!changes.size && !masked) return null
  return (
    <div className="notice tr-row tr-mask">
      {changes.size ? (
        <>
          <span>
            Possible emails or long numbers in {changes.size} selected{' '}
            {changes.size === 1 ? 'quote' : 'quotes'}. Masking only changes quote text.
          </span>
          <Btn
            kind="small"
            onClick={() =>
              setQuotes((prev) =>
                prev.map((q) =>
                  changes.has(q.index) ? { ...q, text: changes.get(q.index), unmasked: q.text } : q,
                ),
              )
            }
          >
            Mask in quotes
          </Btn>
        </>
      ) : (
        <>
          <span>Masked {countLabel(masked)}. Check names and other private details manually.</span>
          <Btn
            kind="small"
            icon={RotateCcw}
            onClick={() =>
              setQuotes((prev) =>
                prev.map((q) =>
                  q.selected && q.unmasked ? { ...q, text: q.unmasked, unmasked: undefined } : q,
                ),
              )
            }
          >
            Undo mask
          </Btn>
        </>
      )}
    </div>
  )
}

function Preview({ original, quotes, profiles, setProfiles, setQuotes }) {
  const [filter, setFilter] = useState('all')
  const [term, setTerm] = useState('')
  const [page, setPage] = useState(0)
  const heading = useRef(null)
  const grouped = new Map([...profiles.keys()].map((k) => [k, []]))
  const needle = term.trim().toLowerCase()
  const list = quotes.filter((q) => {
    grouped.get(q.speaker).push(q)
    if (
      (filter === 'selected' && !q.selected) ||
      (filter === 'noise' && !q.noise) ||
      (filter === 'remaining' && q.sent)
    )
      return false
    return (
      !needle ||
      [q.text, original[q.index].text, display(q.speaker), q.time].some((v) =>
        v.toLowerCase().includes(needle),
      )
    )
  })
  const hidden = quotes.filter((q) => q.selected).length - list.filter((q) => q.selected).length
  const pageSize = 15
  const last = Math.max(0, Math.ceil(list.length / pageSize) - 1)
  const current = Math.min(page, last)
  const move = (to) => {
    setPage(to)
    heading.current?.focus()
    heading.current?.scrollIntoView({ block: 'start' })
  }
  return (
    <>
      <section className="tr-section">
        <h3>Customer speakers</h3>
        <p>
          Choose a speaker to select their quotes. Small talk stays unchecked. Edit the customer details to
          match an existing contact.
        </p>
        <div className="tr-people">
          {[...profiles].map(([speaker, profile]) => (
            <Speaker
              key={speaker}
              speaker={speaker}
              profile={profile}
              rows={grouped.get(speaker)}
              setQuotes={setQuotes}
              setProfile={(next) => setProfiles(new Map(profiles).set(speaker, next))}
            />
          ))}
        </div>
      </section>
      <section className="tr-section" aria-label="Quote preview">
        <div className="tr-row">
          <h3 tabIndex={-1} ref={heading}>
            {countLabel(list.length)}
          </h3>
          <Btn kind="text" onClick={() => setQuotes((prev) => prev.map((q) => ({ ...q, selected: false })))}>
            Clear selection
          </Btn>
        </div>
        <p>
          Check the speaker and wording. Remove private details before sharing quotes with your workspace.
        </p>
        <PrivacyCheck quotes={quotes} setQuotes={setQuotes} />
        <div className="tr-tools">
          <TextSearch
            value={term}
            placeholder="Find a quote or speaker…"
            onChange={(value) => {
              setTerm(value)
              setPage(0)
            }}
          />
          <Select
            aria-label="Quotes to show"
            options={[
              { value: 'all', label: 'All quotes' },
              { value: 'selected', label: 'Selected' },
              { value: 'noise', label: 'Small talk' },
              ...(quotes.some((q) => q.sent) ? [{ value: 'remaining', label: 'Not imported' }] : []),
            ]}
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value)
              setPage(0)
            }}
          />
        </div>
        {hidden > 0 && <p role="status">{countLabel(hidden)} outside this filter will also be imported.</p>}
        {!list.length && <p className="tr-empty">No matching quotes. Try another filter.</p>}
        {list.slice(current * pageSize, (current + 1) * pageSize).map((q) => (
          <Quote
            key={q.index}
            q={q}
            profiles={profiles}
            original={original[q.index]}
            onChange={(patch) =>
              setQuotes((prev) =>
                prev.map((row) =>
                  row.index === q.index
                    ? { ...row, ...patch, unmasked: patch.text === undefined ? row.unmasked : undefined }
                    : row,
                ),
              )
            }
          />
        ))}
        {last > 0 && (
          <div className="tr-row tr-pages">
            <Btn kind="small" disabled={!current} onClick={() => move(current - 1)}>
              Previous
            </Btn>
            <span>
              {current + 1} / {last + 1}
            </span>
            <Btn kind="small" disabled={current === last} onClick={() => move(current + 1)}>
              Next
            </Btn>
          </div>
        )}
      </section>
    </>
  )
}

export function Transcript({ onClose }) {
  const { all, save, go } = useApp()
  const { run, busy, error, setError } = useJob()
  const [raw, setRaw] = useState('')
  const [details, setDetails] = useState(initialDetails)
  const [source, setSource] = useState(null)
  const [quotes, setQuotes] = useState([])
  const [profiles, setProfiles] = useState(new Map())
  const [step, setStep] = useState('paste')
  const [done, setDone] = useState(null)
  const selected = quotes.filter((q) => q.selected)
  const batch = selected.slice(0, transcriptLimits.batch)
  const complete = step === 'done'
  const paste = step === 'paste'
  const receipts = useMemo(() => {
    if (!complete) return []
    const actual = new Map(all.map((f) => [f.id, f]))
    return done.results.map((result, i) => actual.get(result.id) || done.lastItems[i])
  }, [all, complete, done])
  const advance = (to) => {
    setStep(to)
    setError('')
  }
  function preview() {
    run(() => {
      callDetails(details)
      if (source?.raw !== raw) {
        const parsed = parseTranscript(raw)
        setSource({ raw, original: parsed.quotes })
        setQuotes(parsed.quotes)
        setProfiles(parsed.profiles)
      }
      advance('preview')
    })
  }
  function submit() {
    run(async () => {
      const items = await transcriptItems({ original: source.original, quotes: batch, profiles, details })
      const result = await save('/import', { items })
      const imported = new Set(batch.map((q) => q.index))
      setQuotes((prev) =>
        prev.map((q) => (imported.has(q.index) ? { ...q, sent: true, selected: false } : q)),
      )
      setDone({ ...result, lastItems: items })
      advance('done')
    })
  }
  function openItem(index) {
    onClose()
    const item = receipts[index]
    go('feedback', { source: [item.source], q: item.title.split(' · ').slice(0, -1).join(' · ') }, [
      'feedback',
      done.results[index].id,
    ])
  }
  return (
    <Modal
      wide
      className="tr-dialog"
      key={step}
      title={paste ? 'Import transcript' : complete ? 'Import complete' : 'Review quotes'}
      onClose={() => {
        if (!busy) onClose()
      }}
    >
      <div className="formbody" inert={busy}>
        {paste ? (
          <>
            <PasteCall {...{ raw, setRaw, details, setDetails, run, busy, setError }} />
            {source && source.raw !== raw && (
              <div className="notice">Previewing changed text will reset your quote and speaker edits.</div>
            )}
          </>
        ) : complete ? (
          <div className="tr-section">
            <h3 data-focus tabIndex={-1} className="tr-done">
              <CheckCircle2 />
              {done.created} added · {done.duplicates} duplicates skipped
            </h3>
            <p>
              Open a quote to check its category and theme. Repeated imports leave existing feedback
              unchanged.
            </p>
            <div className="tr-receipt">
              {receipts.map((item, i) => (
                <button type="button" key={item.externalId} onClick={() => openItem(i)}>
                  <FileText size={16} />
                  <span>
                    <b>
                      {item.title}
                      {done.results[i].duplicate && ' · Already imported'}
                    </b>
                    <span>{item.text}</span>
                  </span>
                  <ArrowRight size={16} />
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {raw === example && (
              <div className="notice">
                This example uses fictional feedback. Importing adds the selected quotes to your workspace.
              </div>
            )}
            <Preview {...{ original: source.original, profiles, setProfiles, quotes, setQuotes }} />
          </>
        )}
      </div>
      <footer className="foot tr-footer">
        {error && <ErrorBox error={error} />}
        {!paste && !complete && selected.length > batch.length && (
          <p>
            Importing the first 500 of {selected.length} selected quotes. You can review the remaining batch
            next.
          </p>
        )}
        {paste ? (
          <>
            <Btn disabled={busy} onClick={onClose}>
              Cancel
            </Btn>
            <Btn kind="primary" icon={ArrowRight} busy={busy} disabled={!raw.trim()} onClick={preview}>
              Preview quotes
            </Btn>
          </>
        ) : complete ? (
          <>
            {quotes.some((q) => !q.sent) && (
              <Btn onClick={() => advance('preview')}>
                {selected.length ? 'Review remaining' : 'Choose more quotes'}
              </Btn>
            )}
            <Btn kind="primary" onClick={onClose}>
              Done
            </Btn>
          </>
        ) : (
          <>
            <Btn disabled={busy} icon={ArrowLeft} onClick={() => advance('paste')}>
              Back
            </Btn>
            <span className="grow" />
            <Btn busy={busy} kind="primary" disabled={!batch.length} onClick={submit}>
              <span aria-live="polite">Import {countLabel(batch.length)}</span>
            </Btn>
          </>
        )}
      </footer>
    </Modal>
  )
}
