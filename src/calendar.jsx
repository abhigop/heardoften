import { useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { Modal, Field, Btn, ErrorBox, useApp, dateLabel } from './ui.jsx'
import { dayKey } from '../shared/model.js'
import { comparisonRange } from '../shared/windows.js'

export function CalendarRange({ onClose }) {
  const { filters, setFilters } = useApp()
  const now = new Date()
  const today = dayKey(now)
  const { range } = comparisonRange(filters)
  const [start, from] = useState(dayKey(range[0]))
  const [end, to] = useState(dayKey(range[1] - 1))
  const { custom, days, lastRange } = comparisonRange({ period: [start, end] })
  const valid = custom && days <= 366 && end <= today && start >= '1900-01-01'
  const year = now.getFullYear(),
    month = now.getMonth(),
    quarter = month - (month % 3)
  const select = (first, last) => {
    from(dayKey(first))
    to(dayKey(last))
  }
  return (
    <Modal title="Compare dates" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (valid) {
            setFilters({ ...filters, days: undefined, date: undefined, period: [start, end] })
            onClose()
          }
        }}
      >
        <div className="formbody">
          <div className="calendar-shortcuts">
            <Btn kind="small" onClick={() => select(new Date(year, month, 1), now)}>
              This month
            </Btn>
            <Btn kind="small" onClick={() => select(new Date(year, month - 1, 1), new Date(year, month, 0))}>
              Last month
            </Btn>
            <Btn kind="small" onClick={() => select(new Date(year, quarter, 1), now)}>
              This quarter
            </Btn>
            <Btn
              kind="small"
              onClick={() => select(new Date(year, quarter - 3, 1), new Date(year, quarter, 0))}
            >
              Last quarter
            </Btn>
          </div>
          <div className="contact-log">
            <Field label="Start date">
              <input
                type="date"
                value={start}
                onChange={(e) => from(e.target.value)}
                required
                max={today}
                min="1900-01-01"
              />
            </Field>
            <Field label="End date">
              <input
                type="date"
                value={end}
                onChange={(e) => to(e.target.value)}
                required
                max={today}
                min={start}
              />
            </Field>
          </div>
          {valid ? (
            <p className="notice">
              {days} {days === 1 ? 'day' : 'days'} compared with {dateLabel(lastRange[0], true)} –{' '}
              {dateLabel(lastRange[1] - 1, true)}. Dates include both endpoints in your time zone.
            </p>
          ) : (
            <ErrorBox error="Choose a valid range of up to 366 days ending by today." />
          )}
        </div>
        <footer className="foot">
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn icon={CalendarDays} type="submit" kind="primary" disabled={!valid}>
            Compare dates
          </Btn>
        </footer>
      </form>
    </Modal>
  )
}
