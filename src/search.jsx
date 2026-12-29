import { useDeferredValue, useState } from 'react'
import { Search, ArrowUpRight } from 'lucide-react'
import { Btn, CopyButton, Field, Modal, Select, ErrorBox, useApp, fmt } from './ui.jsx'
import { filterItems, dayKey, dateWindow } from '../shared/model.js'
import { validPeriod } from '../shared/search.js'
import './search.css'

export function ShareSearch({ onClose }) {
  const { filters } = useApp()
  const url = new URL(location.href)
  const params = new URLSearchParams(url.hash.split('?')[1])
  for (const key of ['view', 'detail', 'tab', 'scope']) params.delete(key)
  url.hash = '/feedback' + (params.size ? '?' + params : '')
  return (
    <Modal title="Share search" onClose={onClose}>
      <div className="formbody">
        <p>
          Teammates with workspace access can open these filters and save their own view. Results update as
          feedback arrives.
        </p>
        <Field label="Internal link">
          <textarea rows={3} onClick={(e) => e.target.select()} value={url.href} readOnly />
        </Field>
        <p className="muted">
          Search text and filters are visible in the link. Keep it inside your team.
          {filters.ownerId?.includes('me') ? ' “Me” follows the teammate who opens it.' : ''}
        </p>
      </div>
      <footer className="foot">
        <Btn onClick={onClose}>Close</Btn>
        <CopyButton kind="primary" value={url.href}>
          Copy search link
        </CopyButton>
      </footer>
    </Modal>
  )
}
export function AdvancedSearch({ onClose, dates = false }) {
  const { filters, setFilters, byId, user, feedback, all } = useApp()
  const initial = filters.period
  const [query, set] = useState(filters.q || '')
  const [mode, change] = useState(initial || dates ? 'custom' : String(filters.days || 0))
  const [from, start] = useState(initial?.[0] || dayKey(dateWindow(30)[0]))
  const [to, end] = useState(initial?.[1] || dayKey(Date.now()))
  const custom = mode === 'custom'
  const check = !custom || validPeriod([from, to])
  const options = [
    { value: '0', label: 'All time' },
    ...[7, 14, 30, 60, 90, 180, 365].map((n) => ({ value: String(n), label: 'Last ' + n + ' days' })),
    { value: 'custom', label: 'Custom dates' },
  ]
  const draft = {
    ...filters,
    q: query.trim(),
    days: custom ? undefined : Number(mode),
    period: custom ? [from, to] : undefined,
    view: undefined,
    date: undefined,
  }
  const pending = useDeferredValue(query)
  const rows = check
    ? filterItems(
        filters.archived ? all.filter((f) => f.archived) : feedback,
        { ...draft, q: pending },
        byId,
        user.id,
      )
    : []
  function apply(e) {
    e.preventDefault()
    if (check) {
      setFilters(draft)
      onClose()
    }
  }
  return (
    <Modal title="Advanced search" onClose={onClose} className="advanced-search">
      <form onSubmit={apply}>
        <div className="formbody">
          <Field
            label="Find feedback"
            help="Use spaces for words that must match together. Use OR between alternatives."
          >
            <input
              data-focus
              value={query}
              maxLength={500}
              placeholder={'"slow dashboard" -billing'}
              onChange={(e) => set(e.target.value)}
            />
          </Field>
          <details className="advanced-examples">
            <summary>Examples and searchable fields</summary>
            <div className="search-samples">
              {[
                ['Exact phrase', '"dark mode"'],
                ['Exclude a term', 'export -invoice'],
                ['Either expression', '"sign in" OR login'],
                ['Search specific fields', 'source:Slack text:alerts'],
              ].map(([name, sample]) => (
                <button type="button" key={name} onClick={() => set(sample)}>
                  <span>{name}</span>
                  <code>{sample}</code>
                  <ArrowUpRight size={14} />
                </button>
              ))}
            </div>
            <p className="muted">
              You can also search by company, customer, tag, theme, category, area or id.
            </p>
          </details>
          <Field label="Report dates">
            <Select options={options} value={mode} onChange={(e) => change(e.target.value)} />
          </Field>
          {custom && (
            <div className="contact-log">
              <Field label="From">
                <input type="date" required value={from} onChange={(e) => start(e.target.value)} />
              </Field>
              <Field label="Through">
                <input type="date" required min={from} value={to} onChange={(e) => end(e.target.value)} />
              </Field>
            </div>
          )}
          {!check ? (
            <ErrorBox error="Choose an end date on or after the start date." />
          ) : (
            <div className="search-count" aria-live="polite">
              <Search size={16} />
              <b>
                {fmt(rows.length)} {rows.length === 1 ? 'report' : 'reports'}
              </b>
              <span>Including current filters</span>
            </div>
          )}
        </div>
        <footer className="foot">
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn icon={Search} kind="primary" type="submit" disabled={!check}>
            Show results
          </Btn>
        </footer>
      </form>
    </Modal>
  )
}
