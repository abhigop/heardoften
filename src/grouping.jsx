import { useEffect, useState } from 'react'
import { Sparkles, Layers, Check, SearchCheck } from 'lucide-react'
import { useApp, api, Modal, Btn, Field, ErrorBox, useJob, SourceIcon, Empty, refs } from './ui.jsx'
import { useAiAction } from './analyst.jsx'
import { totalPeople } from '../shared/model.js'
import './grouping.css'
export function Grouping({ items, onClose, clear }) {
  const { semantic, save, openTheme, go, themes, feedback } = useApp()
  const { busy, error, run, setError } = useJob()
  const [groups, show] = useState(null),
    [method, label] = useState('')
  const ai = useAiAction('group', (proposals, simulated) =>
    display(proposals, (simulated ? 'Simulated proposals' : 'AI proposals') + ' · Exact excerpts verified'),
  )
  const lookup = new Map(items.map((f) => [f.id, f]))
  const versions = new Map(feedback.map((f) => [f.id, f.version]))
  const stale = items.some((f) => versions.get(f.id) !== f.version)
  function display(proposals, name) {
    show(proposals.map((g) => ({ ...g, approved: false, omit: [] })))
    label(name)
  }
  function local() {
    run(async () => {
      const result = await api('/discovery/selection', { items: refs(items) })
      display(
        result.groups.map((g) => ({
          title: g.title.slice(0, 150),
          description: '',
          evidence: g.ids.map((id) => ({ id, quote: lookup.get(id).text })),
        })),
        semantic && !result.limited ? 'Local language model and phrase matching' : 'Local phrase matching',
      )
    })
  }
  useEffect(() => {
    local()
  }, [])
  function update(index, patch) {
    show(groups.map((g, i) => (i === index ? { ...g, ...patch } : g)))
    setError('')
  }
  const picked = (g) => g.evidence.filter((e) => !g.omit.includes(e.id)).map((e) => lookup.get(e.id))
  const selected = (groups || []).filter((g) => g.approved)
  const grouped = new Set(groups?.flatMap((g) => g.evidence.map((e) => e.id)))
  const taken = (title) => themes.some((t) => t.title.trim().toLowerCase() === title.trim().toLowerCase())
  const create = () =>
    run(async () => {
      const result = await save(
        '/themes/groups',
        {
          groups: selected.map((g) => ({
            title: g.title,
            description: g.description,
            items: refs(picked(g)),
          })),
        },
        'Created ' + selected.length + ' ' + (selected.length === 1 ? 'theme' : 'themes'),
      )
      clear()
      onClose()
      if (result.ids.length === 1) openTheme(result.ids[0])
      else go('themes')
    })
  if (ai.dialog) return ai.dialog
  return (
    <Modal wide title="Suggest themes" onClose={onClose} className="groups-dialog">
      <div className="formbody">
        <p>
          {items.length} written reports · {totalPeople(items)} identified customers. Review the evidence,
          edit the wording and approve the groups to create. Existing primary themes will be preserved.
        </p>
        <div className="group-actions">
          <Btn icon={SearchCheck} kind="small" disabled={busy || stale} onClick={local}>
            Compare locally
          </Btn>
          {ai.available && items.length <= 8 && (
            <Btn
              icon={Sparkles}
              kind="small"
              disabled={busy || stale}
              onClick={() => ai.begin({ selection: refs(items) })}
              aria-describedby="ask-group-note"
            >
              {ai.legacy ? 'Preview AI grouping' : 'Group with AI'}
            </Btn>
          )}
          {ai.available && items.length <= 8 && (
            <span className="ask-policy-note" id="ask-group-note">
              {ai.note}
            </span>
          )}
          {ai.available && items.length > 8 && <span>Choose up to eight reports for AI grouping.</span>}
        </div>
        {!!groups && (
          <p role="status">
            {method} · {items.length - grouped.size} outside suggested groups
          </p>
        )}
        {!groups && busy && <p>Comparing selected reports…</p>}
        {groups?.length === 0 && (
          <Empty title="No strong groups" icon={Layers}>
            Try reports about the same customer problem from different people.
          </Empty>
        )}
        {groups?.map((g, i) => {
          const rows = picked(g)
          const duplicate = taken(g.title)
          return (
            <section key={i} className="group-proposal">
              <Field label="Theme name">
                <input
                  maxLength={150}
                  value={g.title}
                  onChange={(e) => update(i, { title: e.target.value, approved: false })}
                />
              </Field>
              {duplicate && (
                <div className="notice">
                  This title is in use. Check the existing theme before creating another one.
                </div>
              )}
              <Field label="Customer problem">
                <textarea
                  rows={2}
                  maxLength={1000}
                  placeholder="Describe the shared problem"
                  value={g.description}
                  onChange={(e) => update(i, { description: e.target.value, approved: false })}
                />
              </Field>
              {g.evidence.map(({ id, quote }) => {
                const f = lookup.get(id)
                return (
                  <label className="group-quote" key={id}>
                    <input
                      type="checkbox"
                      checked={!g.omit.includes(id)}
                      onChange={(e) =>
                        update(i, {
                          approved: false,
                          omit: e.target.checked ? g.omit.filter((k) => k !== id) : [...g.omit, id],
                        })
                      }
                    />
                    <div>
                      <strong>
                        <SourceIcon name={f.source} size={16} />
                        {f.person || f.email || 'Anonymous'} · {f.source}
                      </strong>
                      <p dir="auto">{quote}</p>
                      {f.translation && <p>Team translation · {f.translation}</p>}
                    </div>
                  </label>
                )
              })}
              <label className="checkrow">
                <input
                  type="checkbox"
                  checked={g.approved}
                  onChange={(e) => update(i, { approved: e.target.checked })}
                  disabled={duplicate || !g.title.trim() || rows.length < 2 || stale}
                />
                Approve group of {rows.length} reports
              </label>
            </section>
          )
        })}
        {stale && (
          <ErrorBox error="The selected feedback changed. Reopen the proposals before creating themes." />
        )}
        <ErrorBox error={error} />
      </div>
      <footer className="foot">
        <Btn onClick={onClose}>Cancel</Btn>
        <Btn icon={Check} disabled={!selected.length || stale} busy={busy} kind="primary" onClick={create}>
          {selected.length
            ? 'Create ' + selected.length + ' ' + (selected.length === 1 ? 'theme' : 'themes')
            : 'Create approved themes'}
        </Btn>
      </footer>
    </Modal>
  )
}
