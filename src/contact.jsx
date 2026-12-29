import { useState } from 'react'
import { ExternalLink, CheckCircle2 } from 'lucide-react'
import {
  useApp,
  useJob,
  Field,
  Modal,
  Btn,
  Select,
  CopyButton,
  SourceIcon,
  ErrorBox,
  timeLabel,
} from './ui.jsx'
import { dayKey } from '../shared/model.js'

const messages = {
  Acknowledge:
    'Thanks for letting us know. Could you tell us what you were trying to do and where you got stuck? Please leave out any sensitive details.',
  'Check progress':
    'Thanks for sharing your experience. We’re looking into this. Is it still affecting your work? A recent example would help us understand what’s happening.',
  'Check a fix':
    'Thanks for telling us about this. We’ve released a change that may help. When you next try it, could you let us know whether the issue is resolved?',
  'Ask about a workaround':
    'Thanks for sharing this with us. How are you handling it today? We’d love to understand what takes the most time or causes the most trouble.',
  'Write my own': '',
}
export function Contact({ item, onClose }) {
  const { save, byId, feedback } = useApp()
  const { run, busy, error } = useJob()
  const theme = byId[item.themeId]
  const [template, choose] = useState(theme?.status === 'Shipped' ? 'Check a fix' : 'Acknowledge')
  const [drafts, edit] = useState({})
  const [channel, change] = useState(
    item.url ? 'Original channel' : item.email ? 'Email' : 'Original channel',
  )
  const [next, review] = useState('Complete follow-up')
  const [date, schedule] = useState('')
  const [confirmed, check] = useState(false)
  const changed = feedback.find((f) => f.id === item.id)?.version !== item.version
  const draft = drafts[template] ?? messages[template]
  const again = next === 'Check in again'
  const update = () =>
    run(async () => {
      await save(
        '/feedback/' + item.id + '/contact',
        { version: item.version, channel, confirmed, again, date: again ? date : '' },
        again ? 'Contact recorded and next check-in scheduled' : 'Contact recorded and follow-up completed',
      )
      onClose()
    })
  return (
    <Modal title="Customer follow-up" onClose={onClose} className="contact-dialog">
      <div className="formbody">
        <div className="contact-context">
          <div>
            <SourceIcon name={item.source} size={19} />
            <b>{item.person || item.company || 'Anonymous'}</b> · {item.source}
          </div>
          <p dir="auto">{item.text}</p>
          {theme && (
            <small>
              {theme.title} · {theme.status}
            </small>
          )}
          {item.lastContactAt && (
            <small>
              Last contact · {timeLabel(item.lastContactAt)} · {item.lastContactVia}
            </small>
          )}
        </div>
        <Field label="Start a reply">
          <Select options={Object.keys(messages)} value={template} onChange={(e) => choose(e.target.value)} />
        </Field>
        <Field label="Draft message">
          <textarea
            rows={4}
            maxLength={4000}
            value={draft}
            onChange={(e) => edit({ ...drafts, [template]: e.target.value })}
            placeholder="Write your response"
          />
        </Field>
        <div className="contact-tools">
          {draft.trim() && (
            <CopyButton value={draft} kind="small">
              Copy draft
            </CopyButton>
          )}
          {item.url && (
            <a href={item.url} target="_blank" rel="noreferrer">
              Open original <ExternalLink size={13} />
            </a>
          )}
          {item.email && <span>{item.email}</span>}
        </div>
        <p className="muted">
          Check the details and send through your usual channel. Heard Often never sends or stores this draft.
        </p>
        <div className="contact-log">
          <Field label="Contact method">
            <Select
              value={channel}
              options={['Original channel', 'Email', 'Call', 'Meeting', 'Other']}
              onChange={(e) => {
                change(e.target.value)
                check(false)
              }}
            />
          </Field>
          <Field label="Next step">
            <Select
              value={next}
              options={['Complete follow-up', 'Check in again']}
              onChange={(e) => review(e.target.value)}
            />
          </Field>
        </div>
        {again && (
          <Field label="Check-in date">
            <input
              type="date"
              min={dayKey(Date.now())}
              value={date}
              onChange={(e) => schedule(e.target.value)}
            />
          </Field>
        )}
        <label className="checkrow">
          <input type="checkbox" checked={confirmed} onChange={(e) => check(e.target.checked)} />
          I’ve contacted this customer
        </label>
        <ErrorBox error={changed ? 'This report has changed. Reopen it before recording contact.' : error} />
      </div>
      <footer className="foot">
        <Btn onClick={onClose}>Close</Btn>
        <Btn
          kind="primary"
          icon={CheckCircle2}
          busy={busy}
          disabled={changed || !confirmed || (again && (!date || date < dayKey(Date.now())))}
          onClick={update}
        >
          Record contact
        </Btn>
      </footer>
    </Modal>
  )
}
