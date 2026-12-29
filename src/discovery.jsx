import { useEffect, useState } from 'react'
import { Search, ArrowRight, ScanSearch, Plus } from 'lucide-react'
import { Modal, Btn, Select, SourceIcon, Empty, ErrorBox, useApp, api, useJob, group, ago } from './ui.jsx'
import { totalPeople } from '../shared/model.js'
export function Discover({ onClose }) {
  const { go, feedback, show, semantic } = useApp()
  const [result, set] = useState(null)
  const [excluded, pick] = useState([])
  const { run, busy, error } = useJob()
  const [area, choose] = useState(''),
    [source, select] = useState(''),
    [q, search] = useState('')
  const [offset, page] = useState(0)
  function load(start = 0) {
    run(async () => {
      set(await api('/discovery?' + new URLSearchParams({ offset: start, area, source, q })))
      page(start)
      pick([])
    })
  }
  useEffect(() => {
    load()
  }, [])
  const byId = new Map(feedback.filter((f) => !f.themeId).map((f) => [f.id, f]))
  const open = () => {
    onClose()
    go('feedback', { themeId: ['none'] })
  }
  return (
    <Modal title="Find related reports" onClose={onClose} wide>
      <div className="formbody">
        <p>
          Compares unlinked reports in batches of 80 for similar{' '}
          {semantic ? 'phrasing and meaning' : 'phrasing'}. Select the quotes that describe one issue, then
          create a theme.
        </p>
        <form
          className="discovery-scope"
          onSubmit={(e) => {
            e.preventDefault()
            load()
          }}
        >
          <Select
            options={group(feedback, 'area').map(([v]) => v)}
            aria-label="Discovery area"
            value={area}
            onChange={(e) => {
              choose(e.target.value)
              set(null)
            }}
            empty="All product areas"
          />
          <Select
            options={group(feedback, 'source').map(([v]) => v)}
            aria-label="Discovery source"
            value={source}
            onChange={(e) => {
              select(e.target.value)
              set(null)
            }}
            empty="All sources"
          />
          <input
            aria-label="Report keyword"
            maxLength={150}
            placeholder="Keyword or company"
            value={q}
            onChange={(e) => {
              search(e.target.value)
              set(null)
            }}
          />
          <Btn type="submit" disabled={busy}>
            Compare
          </Btn>
        </form>
        {busy && (
          <div className="empty">
            <ScanSearch size={28} />
            <h3>Comparing reports…</h3>
          </div>
        )}
        <ErrorBox error={error} />
        {result && !busy && (
          <>
            {result.limited && (
              <div className="notice">
                Semantic comparison is unavailable. These suggestions use phrase matching.
              </div>
            )}
            <div className="row spread">
              <b>{result.checked} reports checked</b>
              <span className="muted">{result.groups.length} suggested groups</span>
            </div>
            {result.eligible > 80 && (
              <div className="discovery-pages">
                <Btn kind="small" disabled={!offset} onClick={() => load(Math.max(0, offset - 80))}>
                  Previous batch
                </Btn>
                <span>
                  {offset + 1} – {offset + result.checked} of {result.eligible}
                </span>
                <Btn
                  kind="small"
                  disabled={offset + result.checked >= result.eligible}
                  onClick={() => load(offset + 80)}
                >
                  Next batch
                </Btn>
              </div>
            )}
            {result.groups.map((g) => {
              const rows = g.ids.map((id) => byId.get(id)).filter(Boolean)
              if (rows.length < 2) return null
              const selected = rows.filter((f) => !excluded.includes(f.id))
              return (
                <section className="proposal" key={g.ids[0]}>
                  <h3>{g.title}</h3>
                  <p className="muted">
                    {totalPeople(selected)} identified customers · {group(selected, 'source').length} sources
                    · Similar {g.method}
                  </p>
                  {rows.map((f) => (
                    <label className="checkrow" key={f.id}>
                      <input
                        type="checkbox"
                        checked={!excluded.includes(f.id)}
                        onChange={(e) =>
                          pick(e.target.checked ? excluded.filter((id) => id !== f.id) : [...excluded, f.id])
                        }
                      />
                      <div>
                        <div className="row">
                          <SourceIcon name={f.source} size={16} />
                          <b>{f.person || f.email || 'Anonymous'}</b>
                          <span className="muted">{ago(f.createdAt)}</span>
                        </div>
                        <p dir="auto">{f.text}</p>
                        {f.translation && <p>Team translation · {f.translation}</p>}
                      </div>
                    </label>
                  ))}
                  <Btn
                    kind="small"
                    icon={Plus}
                    disabled={selected.length < 2}
                    onClick={() => show('theme', { items: selected, suggestion: g.title })}
                  >
                    Create theme from {selected.length} reports
                  </Btn>
                </section>
              )
            })}
            {!result.groups.length && (
              <Empty icon={Search} title="No strong pairs found">
                Review individual reports to choose an existing theme or start one manually.
              </Empty>
            )}
          </>
        )}
      </div>
      <footer className="foot">
        <Btn kind="text" onClick={open}>
          View unlinked feedback <ArrowRight />
        </Btn>
        <span className="grow" />
        <Btn onClick={onClose}>Done</Btn>
      </footer>
    </Modal>
  )
}
