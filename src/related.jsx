import { useState, useEffect } from 'react'
import { Search, Link2, Plus, ArrowUpRight } from 'lucide-react'
import {
  Btn,
  Empty,
  ErrorBox,
  Modal,
  Select,
  SourceIcon,
  useApp,
  api,
  useJob,
  group,
  themeOptions,
  dateLabel,
  refs,
} from './ui.jsx'
import { linked, totalPeople } from '../shared/model.js'
import './related.css'

export function Related({ id, onClose }) {
  const { feedback, edit, byId, themes, show, openTheme, openFeedback, save, refresh } = useApp()
  const [cross, toggle] = useState(false),
    [unlinked, filter] = useState(false)
  const [result, set] = useState(null),
    [error, warn] = useState('')
  const [retry, repeat] = useState(0)
  const [checked, pick] = useState([])
  const record = new Map(feedback.map((f) => [f.id, f]))
  const item = record.get(id)
  const [target, select] = useState(item?.themeId || '')
  const { run, error: issue, busy } = useJob()
  useEffect(() => {
    let active = true
    set(null)
    warn('')
    pick([])
    api('/feedback/' + id + '/related?cross=' + Number(cross) + '&unlinked=' + Number(unlinked))
      .then((data) => {
        if (active) set(data)
      })
      .catch((e) => {
        if (active) warn(e.message)
      })
    return () => {
      active = false
    }
  }, [id, cross, unlinked, retry])
  if (!item)
    return (
      <Modal title="Similar feedback" onClose={onClose}>
        <Empty title="Report no longer available" />
      </Modal>
    )
  const stale =
    !!result &&
    (result.version !== item.version || result.matches.some((m) => record.get(m.id)?.version !== m.version))
  const visible = (result?.matches || []).filter((m) => record.has(m.id))
  const selected = [item, ...visible.filter((m) => checked.includes(m.id)).map((m) => record.get(m.id))]
  const additions = target ? selected.filter((f) => !linked(f, target)) : selected
  const commit = () => {
    if (!target)
      return show('theme', { items: selected, keepLinks: true, suggestion: item.suggestedTitle || '' })
    run(async () => {
      await save(
        '/themes/' + target + '/attach',
        { version: byId[target].version, items: refs(selected) },
        'Evidence linked',
      )
      onClose()
      openTheme(target)
    })
  }
  return (
    <Modal title="Similar feedback" wide className="rel-modal" onClose={onClose}>
      <div className="formbody">
        <div className="rel-focus">
          <b>
            {item.person || 'Anonymous'} · {item.source}
          </b>
          <p dir="auto">{item.text}</p>
          {item.translation && <p>Team translation · {item.translation}</p>}
        </div>
        <div className="rel-filters">
          <label className="checkrow">
            <input type="checkbox" checked={cross} onChange={(e) => toggle(e.target.checked)} />
            Other sources only
          </label>
          <label className="checkrow">
            <input type="checkbox" checked={unlinked} onChange={(e) => filter(e.target.checked)} />
            Unlinked only
          </label>
        </div>
        <ErrorBox error={error || issue} />
        {stale && <div className="notice">Feedback changed. Refresh before selecting reports.</div>}
        {(stale || error) && (
          <Btn
            onClick={async () => {
              await refresh()
              repeat((n) => n + 1)
            }}
          >
            Check again
          </Btn>
        )}
        {!result && !error && <p role="status">Comparing reports…</p>}
        {result && (
          <p className="rel-caption">
            Compared {result.checked} of {result.eligible} eligible reports by phrasing
            {result.meaning ? ' and ' + result.meaning + ' by meaning' : ''}. Excludes the same identified
            customer. Review anonymous matches for repeats.
            {result.limited ? ' Semantic comparison unavailable.' : ''}
          </p>
        )}
        {visible.map(({ id, reason }) => {
          const f = record.get(id)
          return (
            <article className="rel-item" key={id}>
              <label>
                {edit && (
                  <input
                    type="checkbox"
                    checked={checked.includes(id)}
                    disabled={stale || busy}
                    onChange={(e) =>
                      pick(e.target.checked ? [...checked, id] : checked.filter((v) => v !== id))
                    }
                  />
                )}
                <div>
                  <div className="rel-credit">
                    <SourceIcon name={f.source} size={17} />
                    <b>{f.person || 'Anonymous'}</b>
                    <span>{f.company}</span>
                    <small>
                      {f.source} · {dateLabel(f.createdAt, true)}
                    </small>
                  </div>
                  <p dir="auto">
                    {f.text.slice(0, 650)}
                    {f.text.length > 650 ? '…' : ''}
                  </p>
                  {f.translation && <p>Team translation · {f.translation.slice(0, 650)}</p>}
                </div>
              </label>
              <div className="rel-meta">
                <span>
                  {reason}
                  {f.themeId ? ' · ' + byId[f.themeId]?.title : ' · Unlinked'}
                </span>
                <Btn
                  kind="small"
                  onClick={() => {
                    onClose()
                    openFeedback(f.id)
                  }}
                >
                  Read report <ArrowUpRight size={13} />
                </Btn>
              </div>
            </article>
          )
        })}
        {result && !visible.length && (
          <Empty icon={Search} title="No close matches">
            Try another report or broaden the selection.
          </Empty>
        )}
      </div>
      <footer className="foot rel-foot">
        {edit && !!visible.length ? (
          <>
            <div>
              <b>
                {selected.length} reports · {totalPeople(selected)} identified customers ·{' '}
                {group(selected, 'source').length} sources
              </b>
              <small>Includes the original report. Existing links stay in place.</small>
            </div>
            <div className="rel-actions">
              <Select
                options={themeOptions(themes)}
                empty="New theme"
                value={target}
                onChange={(e) => select(e.target.value)}
                aria-label="Group in theme"
              />
              <Btn
                icon={target ? Link2 : Plus}
                kind="primary"
                busy={busy}
                disabled={
                  selected.length < 2 ||
                  stale ||
                  !additions.length ||
                  (!!target && (!byId[target] || byId[target].mergedInto))
                }
                onClick={commit}
              >
                {target ? (additions.length ? 'Link reports' : 'Already linked') : 'Create theme'}
              </Btn>
            </div>
          </>
        ) : (
          <Btn onClick={onClose}>Close</Btn>
        )}
      </footer>
    </Modal>
  )
}
