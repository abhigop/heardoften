import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, Check, Webhook } from 'lucide-react'
import { Btn, ErrorBox, Field, Modal, Select, api, useApp, useJob } from './ui.jsx'
import {
  mapFields,
  validateMapping,
  mappedItem,
  mappingPaths,
  pathLabel,
  guessMapping,
} from '../shared/mapping.js'
import { feedback } from '../shared/record.js'
import { scales } from '../shared/ratings.js'
import './mapping.css'

export const webhook = {
  id: 'webhook',
  name: 'Custom webhook',
  description:
    'Map a JSON event from a help desk, form, CRM or automation tool. Preview it before connecting.',
}
const sample = JSON.stringify(
  {
    eventId: 'case-197',
    customer: { name: 'Alex Miller', company: 'Juniper', email: 'alex@example.org' },
    response: { comment: 'How do I export my team’s reports?', score: 3 },
    submittedAt: '2026-05-01T11:00:00Z',
  },
  null,
  2,
)
function parse(raw) {
  if (raw.length > 65536) return { error: 'Choose a smaller example under 64 KB.' }
  let obj
  try {
    obj = JSON.parse(raw)
  } catch {
    return { error: 'Paste a valid JSON object. Use double quotes for keys and text.' }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj))
    return { error: 'Use one event object. For a batch, paste one item from the array.' }
  const choices = mappingPaths(obj)
  if (!choices.length) return { error: 'No usable fields found within ten levels.' }
  return { obj, choices }
}
export function Mapping({ connection, onClose, load, token }) {
  const { auth, toast } = useApp()
  const { busy, error, run, setError } = useJob()
  const [name, rename] = useState(connection?.name || '')
  const [raw, change] = useState(connection ? '' : sample)
  const [paths, fields] = useState(() => (connection ? {} : guessMapping(parse(sample).choices)))
  const [rating, kind] = useState('CSAT')
  const [version, remember] = useState(null)
  const [stage, next] = useState(1)
  const data = useMemo(() => parse(raw), [raw])
  useEffect(() => {
    if (connection)
      run(async () => {
        const { mapping, version } = await api('/sources/' + connection.id + '/mapping')
        fields(mapping.paths)
        kind(mapping.rating || 'CSAT')
        remember(version)
      })
  }, [])
  const options = (data.choices || []).map((path) => ({
    label: pathLabel(path),
    value: JSON.stringify(path),
  }))
  let preview, issue, mapping
  if (stage === 2) {
    try {
      mapping = validateMapping({ paths, rating })
      preview = feedback(mappedItem(mapping, data.obj), true)
      if (preview.createdAt && Date.parse(preview.createdAt) > Date.now() + 300000)
        issue = 'Use a submitted date that is not in the future.'
    } catch (e) {
      issue = e.publicMessage || 'Check your field selections.'
    }
  }
  const submit = () =>
    run(async () => {
      if (!preview || issue || !mapping) return
      if (connection) {
        await api('/sources/' + connection.id, { mapping, version }, 'PATCH')
        toast('Mapping saved for future deliveries')
      } else {
        const result = await api('/sources', { provider: 'api', name, mapping })
        token({ token: result.token, mapped: true })
      }
      onClose()
      load()
    })
  return (
    <Modal title={connection ? 'Edit webhook mapping' : 'Connect custom webhook'} wide onClose={onClose}>
      <div className="formbody">
        <div className="map-steps">
          <Webhook size={18} />
          <strong>{stage === 1 ? '1 · Example event' : '2 · Match your fields'}</strong>
          <span>{stage === 1 ? 'Values stay in this browser' : 'Preview one report'}</span>
        </div>
        {stage === 1 ? (
          <>
            <p>
              Your sender must support JSON POST requests and a Bearer authorization header. Use a server or
              automation service. Keep keys out of browser code.
            </p>
            {auth.demo && <div className="notice">Demo workspace · Use fictional data only.</div>}
            <Field label="Source name">
              <input
                placeholder="Website suggestions"
                value={name}
                data-focus
                disabled={!!connection}
                onChange={(e) => rename(e.target.value)}
                maxLength={80}
              />
            </Field>
            {connection && (
              <div className="map-existing">
                <b>Saved paths</b>
                {Object.entries(paths).map(([k, v]) => (
                  <p key={k}>
                    {mapFields[k]} · {pathLabel(v)}
                    {k === 'score' ? ' · ' + rating : ''}
                  </p>
                ))}
              </div>
            )}
            <Field
              label="Sample event"
              help="Paste one representative object without secrets. Include optional fields you want to collect."
            >
              <textarea
                className="map-code"
                value={raw}
                onChange={(e) => change(e.target.value)}
                rows={10}
                maxLength={65537}
                spellCheck={false}
              />
            </Field>
            <div className="row">
              <Btn kind="small" onClick={() => change(sample)}>
                Load example
              </Btn>
              <Btn kind="small" onClick={() => change('')}>
                Clear sample
              </Btn>
            </div>
            {raw.trim() && <ErrorBox error={data.error} />}
          </>
        ) : (
          <>
            <p>
              Check the suggested fields. The event ID must be unique per submission and stay the same when
              your sender retries.
            </p>
            <div className="map-grid">
              <div>
                {Object.entries(mapFields).map(([key, label]) => {
                  const selected = paths[key] ? JSON.stringify(paths[key]) : ''
                  const absent = !!selected && !options.some((o) => o.value === selected)
                  return (
                    <div className="map-row" key={key}>
                      <label>
                        <span>
                          {label}
                          {key === 'externalId' ? ' *' : ''}
                        </span>
                        <Select
                          options={
                            absent
                              ? [{ label: pathLabel(paths[key]) + ' (missing)', value: selected }, ...options]
                              : options
                          }
                          empty="Skip"
                          value={selected}
                          onChange={(e) => {
                            const copy = { ...paths }
                            if (e.target.value) copy[key] = JSON.parse(e.target.value)
                            else delete copy[key]
                            fields(copy)
                          }}
                        />
                      </label>
                      {key === 'score' && paths.score && (
                        <label>
                          <span>Rating type</span>
                          <Select
                            options={Object.entries(scales).map(([k, n]) => ({
                              value: k,
                              label: k + ' / ' + n,
                            }))}
                            value={rating}
                            onChange={(e) => kind(e.target.value)}
                          />
                        </label>
                      )}
                    </div>
                  )
                })}
              </div>
              <div className="map-preview">
                <h3>Report preview</h3>
                <p>{name}</p>
                <ErrorBox error={issue} />
                {preview && <pre>{JSON.stringify(preview, null, 2)}</pre>}
                <p>
                  Only selected fields are imported. Mapping changes apply to future events. Changing the ID
                  field can cause duplicates.
                </p>
              </div>
            </div>
          </>
        )}
        <ErrorBox error={error} />
      </div>
      <footer className="foot">
        <Btn
          onClick={() => {
            setError('')
            stage === 1 ? onClose() : next(1)
          }}
        >
          {stage === 1 ? 'Cancel' : 'Back'}
        </Btn>
        {stage === 1 ? (
          <Btn
            kind="primary"
            icon={ArrowRight}
            disabled={!name.trim() || !!data.error || (!!connection && !version)}
            onClick={() => {
              if (!connection) fields(guessMapping(data.choices))
              next(2)
            }}
          >
            Match fields
          </Btn>
        ) : (
          <Btn kind="primary" icon={Check} disabled={!preview || !!issue} busy={busy} onClick={submit}>
            {connection ? 'Save mapping' : 'Create webhook'}
          </Btn>
        )}
      </footer>
    </Modal>
  )
}
