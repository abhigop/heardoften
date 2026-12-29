import { useState } from 'react'
import {
  GripVertical,
  MessageCircle,
  UsersRound,
  Send,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'
import { Avatar, Status, Select, ThemeIcon, ErrorBox, useJob, useApp, fmt, IconBtn } from './ui.jsx'
import { statuses } from '../shared/model.js'
import './board.css'

export function Board({ matches }) {
  const { save, edit, openTheme, filters } = useApp()
  const { busy, run, error } = useJob()
  const [moving, drag] = useState(null)
  const [target, over] = useState('')
  const [container, connect] = useState(null)
  const move = (t, status) => {
    if (edit && !busy && t && status !== t.status)
      run(() => save('/themes/' + t.id, { version: t.version, status }, 'Moved to ' + status, 'PATCH'))
  }
  const shift = (n) => container?.scrollBy({ left: n * 284, behavior: 'smooth' })
  const columns = statuses.filter((s) => !filters.status?.length || filters.status.includes(s))
  return (
    <>
      <ErrorBox error={error} />
      <div className="boardcontrols">
        <span>
          {edit
            ? 'Drag a card or use its status menu to move it.'
            : 'Select a card to view customer evidence.'}
        </span>
        <IconBtn label="Previous columns" icon={ChevronLeft} onClick={() => shift(-1)} />
        <IconBtn label="Next columns" icon={ChevronRight} onClick={() => shift(1)} />
      </div>
      <div className="board-lanes" ref={connect} aria-label="Theme board" role="region" tabIndex={0}>
        {columns.map((status) => {
          const lane = matches.filter(({ t }) => t.status === status)
          return (
            <section
              className={'board-lane ' + (target === status ? 'drag-over' : '')}
              key={status}
              aria-label={status}
              onDragOver={(e) => {
                if (moving) {
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'move'
                  over(status)
                }
              }}
              onDrop={(e) => {
                if (moving) {
                  e.preventDefault()
                  move(moving, status)
                  drag(null)
                  over('')
                }
              }}
            >
              <header>
                <Status value={status} />
                <b>{lane.length}</b>
              </header>
              {lane.map(({ t, rows, owner, impact, people }) => {
                const follow = rows.filter((f) => f.followUp === 'Requested').length
                return (
                  <article
                    key={t.id}
                    className={'board-card ' + (moving?.id === t.id ? 'dragging' : '')}
                    draggable={edit && !busy}
                    onDragStart={(e) => {
                      if (e.target.closest('select')) return e.preventDefault()
                      drag(t)
                      e.dataTransfer.setData('text/plain', t.id)
                      e.dataTransfer.effectAllowed = 'move'
                    }}
                    onDragEnd={() => {
                      drag(null)
                      over('')
                    }}
                  >
                    <button onClick={() => openTheme(t.id)}>
                      <div className="board-meta">
                        {edit && <GripVertical aria-hidden="true" size={15} />}
                        <span>{t.area}</span>
                        <b className={'priority-' + t.priority}>{t.priority}</b>
                      </div>
                      <h3>{t.title}</h3>
                      {rows.length > 0 && <p>{rows.find((f) => !f.scoreOnly)?.text || rows[0].text}</p>}
                      <div className="board-numbers">
                        <span title="Reports">
                          <MessageCircle />
                          {fmt(rows.length)}
                        </span>
                        <span title="Customers">
                          <UsersRound />
                          {fmt(people)}
                        </span>
                        {follow > 0 && (
                          <span title="Open follow-ups">
                            <Send />
                            {fmt(follow)}
                          </span>
                        )}
                        {!!impact.valued && <b title={impact.detail}>{impact.label} ARR</b>}
                      </div>
                    </button>
                    <footer>
                      {edit ? (
                        <Select
                          options={statuses}
                          aria-label={'Status of ' + t.title}
                          value={t.status}
                          disabled={busy}
                          onChange={(e) => move(t, e.target.value)}
                        />
                      ) : (
                        <span>{owner?.name || 'Unassigned'}</span>
                      )}
                      {owner ? <Avatar name={owner.name} size={25} /> : edit ? <span>Unassigned</span> : null}
                    </footer>
                  </article>
                )
              })}
              {!lane.length && <div className="blanklane">{edit ? 'Drop a theme here' : 'No themes'}</div>}
            </section>
          )
        })}
      </div>
    </>
  )
}
