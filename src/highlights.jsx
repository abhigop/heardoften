import { useRef, useState } from 'react'
import { Highlighter, ArrowUpRight, ChevronDown, Quote, TextQuote } from 'lucide-react'
import { useApp, useJob, Select, Btn, ErrorBox, Field, themeOptions } from './ui.jsx'
import { splitEvidence, highlightFor, selectedRange, themeEvidence } from '../shared/highlights.js'
import { linked } from '../shared/model.js'
import './highlights.css'

export function HighlightedQuote({ item }) {
  const { edit, byId, themes, save, openTheme } = useApp()
  const { error, busy, run, setError } = useJob()
  const [choosing, choose] = useState(false)
  const [range, select] = useState(null)
  const [selected, set] = useState(item.themeId || '')
  const [title, rename] = useState('')
  const [expanded, expand] = useState(false)
  const quote = useRef(null),
    editor = useRef(null)
  const canEdit = edit && !item.archived
  const hits = (item.highlights || []).filter((h) => linked(item, h.themeId) && byId[h.themeId])
  function pick(start, end) {
    const part = selectedRange(item.text, start, end)
    if (!part && start === end) return
    setError(part ? '' : 'Select between 3 and 2,000 characters from the report.')
    select(part)
    choose(true)
  }
  const current = () => {
    const selection = window.getSelection()
    if (!canEdit || !selection?.rangeCount || selection.isCollapsed) return
    const target = selection.getRangeAt(0)
    if (!quote.current?.contains(target.commonAncestorContainer)) return
    const prefix = document.createRange()
    prefix.selectNodeContents(quote.current)
    prefix.setEnd(target.startContainer, target.startOffset)
    const start = prefix.toString().length
    pick(start, start + target.toString().length)
  }
  const apply = (patch) =>
    run(async () => {
      const result = await save(
        '/feedback/' + item.id + '/highlights',
        { version: item.version, ...patch },
        patch.full ? 'Using full report' : 'Highlight saved',
      )
      select(null)
      choose(false)
      set(result.themeId || '')
      rename('')
      expand(true)
    })
  const reset = () => {
    select(null)
    choose(false)
    setError('')
    rename('')
  }
  const mode = selected === 'new'
  return (
    <section className="quote-wrap">
      <blockquote
        dir="auto"
        ref={quote}
        onMouseUp={current}
        onKeyUp={current}
        onTouchEnd={() => setTimeout(current, 100)}
      >
        {splitEvidence(item).map(({ text, ids }, i) =>
          ids.length ? (
            <mark key={i} title={ids.map((id) => byId[id]?.title).join(' · ')}>
              {text}
            </mark>
          ) : (
            text
          ),
        )}
      </blockquote>
      {(canEdit || hits.length > 0) && (
        <div className="quote-actions">
          {canEdit && (
            <Btn
              kind="text"
              icon={Highlighter}
              title="Choose a specific passage as theme evidence"
              onClick={() => {
                if (choosing) reset()
                else choose(true)
              }}
            >
              {choosing ? 'Cancel highlight' : 'Highlight a passage'}
            </Btn>
          )}
          {!!hits.length && (
            <Btn kind="text" icon={ChevronDown} aria-expanded={expanded} onClick={() => expand(!expanded)}>
              Theme quotes · {hits.filter((h) => !h.inactive).length}
            </Btn>
          )}
        </div>
      )}
      {canEdit && choosing && (
        <div className="quote-picker">
          {range ? (
            <>
              <strong>Selected passage</strong>
              <p dir="auto">{item.text.slice(range.start, range.end)}</p>
            </>
          ) : (
            <>
              <Field label="Select text in this report" help="Use the mouse, touch or Shift and arrow keys.">
                <textarea
                  aria-label="Select quote text"
                  dir="auto"
                  rows={5}
                  aria-readonly="true"
                  onBeforeInput={(e) => e.preventDefault()}
                  onChange={() => {}}
                  ref={editor}
                  value={item.text}
                />
              </Field>
              <Btn
                kind="small"
                onClick={() => {
                  const input = editor.current
                  if (input.selectionEnd === input.selectionStart)
                    setError('Select the words you want to link.')
                  else pick(input.selectionStart, input.selectionEnd)
                }}
              >
                Use selected words
              </Btn>
            </>
          )}
          {range && (
            <>
              <Field label="Theme for this quote">
                <Select
                  options={[{ label: 'Create a new theme…', value: 'new' }, ...themeOptions(themes)]}
                  value={selected}
                  empty="Choose a theme"
                  onChange={(e) => set(e.target.value)}
                />
              </Field>
              {mode && (
                <Field label="New theme name">
                  <input maxLength={150} value={title} onChange={(e) => rename(e.target.value)} />
                </Field>
              )}
              <span>
                {highlightFor(item, selected)
                  ? 'This will replace the highlighted passage for this theme.'
                  : 'The full report stays available. The selected quote appears in this theme.'}
              </span>
              <div className="quote-actions">
                <Btn kind="small" onClick={() => select(null)}>
                  Reselect
                </Btn>
                <Btn
                  icon={Highlighter}
                  kind="small primary"
                  disabled={!selected || (mode && !title.trim())}
                  busy={busy}
                  onClick={() => apply({ ...range, ...(mode ? { newTheme: title } : { themeId: selected }) })}
                >
                  Save highlight
                </Btn>
              </div>
            </>
          )}
        </div>
      )}
      {expanded &&
        hits.map((h) => (
          <div key={h.themeId} className="quote-item">
            <button onClick={() => openTheme(h.themeId)}>
              <Quote size={15} />
              {byId[h.themeId]?.title}
              <ArrowUpRight size={14} />
            </button>
            <p dir="auto">{item.text.slice(h.start, h.end)}</p>
            {canEdit && (
              <Btn kind="text" busy={busy} onClick={() => apply({ themeId: h.themeId, full: !h.inactive })}>
                {h.inactive ? 'Use highlight' : 'Use full report'}
              </Btn>
            )}
          </div>
        ))}
      <ErrorBox error={error} />
    </section>
  )
}
