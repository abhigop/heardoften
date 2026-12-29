import { useState, useEffect } from 'react'
import { scales, bands } from '../shared/ratings.js'
import { Play, Pause, PenLine, Plus, Workflow, ListFilter } from 'lucide-react'
import {
  useApp,
  api,
  SourceIcon,
  fmt,
  useJob,
  Btn,
  Header,
  ErrorBox,
  Modal,
  Field,
  Select,
  Panel,
  Empty,
  group,
  memberOptions,
  themeOptions,
} from './ui.jsx'
import { fields, dimensions } from '../shared/model.js'
import { matchesRule } from '../shared/routing.js'

function RuleForm({ rule, onClose }) {
  const { options, members, themes, feedback, save } = useApp()
  const { run, busy, error } = useJob()
  const [name, rename] = useState(rule?.name || '')
  const [conditions, conditionsSet] = useState(rule?.when || {})
  const [actions, actionsSet] = useState(rule?.then || {})
  const [text, words] = useState(conditions.phrases?.join(', ') || '')
  const choices = {
    ...options,
    ratingKind: Object.keys(scales),
    ratingBand: bands,
    ownerId: memberOptions(members),
    themeId: themeOptions(themes),
    source: group(feedback, 'source').map(([k]) => k),
    segment: group(feedback, 'segment').map(([k]) => k),
  }
  const when = {
    ...conditions,
    phrases: text
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean),
  }
  const preview = feedback.filter((f) => matchesRule({ when }, f))
  const selects = (keys, values, set, empty) =>
    keys.map((k) => (
      <Field key={k} label={fields[k]}>
        {['source', 'segment'].includes(k) ? (
          <>
            <input
              list={'route-' + k}
              value={values[k] || ''}
              placeholder={empty}
              onChange={(e) => set({ ...values, [k]: e.target.value })}
            />
            <datalist id={'route-' + k}>
              {choices[k].map((v) => (
                <option key={v} value={v} />
              ))}
            </datalist>
          </>
        ) : (
          <Select
            options={choices[k]}
            value={values[k] || ''}
            empty={empty}
            onChange={(e) => set({ ...values, [k]: e.target.value })}
          />
        )}
      </Field>
    ))
  return (
    <Modal title={rule ? 'Edit rule' : 'New routing rule'} wide onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const data = { name, when, then: actions, version: rule?.version }
          run(async () => {
            await save(
              '/rules' + (rule ? '/' + rule.id : ''),
              data,
              'Routing rule saved',
              rule ? 'PATCH' : 'POST',
            )
            onClose()
          })
        }}
      >
        <div className="formbody">
          <Field label="Rule name">
            <input
              data-focus
              value={name}
              onChange={(e) => rename(e.target.value)}
              required
              maxLength={80}
              placeholder="Checkout issues to Payments"
            />
          </Field>
          <h3>When all conditions match</h3>
          <Field
            label="Contains any phrase"
            help="Separate phrases with commas. Matches the subject, feedback text or tags."
          >
            <input
              value={text}
              onChange={(e) => words(e.target.value)}
              placeholder="checkout, payment declined"
            />
          </Field>
          <div className="formgrid">
            {selects(
              ['source', 'segment', 'category', 'area', 'sentiment', 'urgency', 'ratingKind', 'ratingBand'],
              conditions,
              conditionsSet,
              'Any',
            )}
          </div>
          <div className="notice">
            <b>{preview.length} existing reports match</b>
            <p>
              Saving this rule applies it to new arrivals. Use Preview backlog separately for unreviewed
              reports.
            </p>
            {preview.slice(0, 2).map((f) => (
              <p key={f.id} className="previewtext">
                {f.text}
              </p>
            ))}
          </div>
          <h3>Then set these fields</h3>
          <div className="formgrid">
            {selects(
              ['ownerId', 'themeId', 'area', 'category', 'urgency'],
              actions,
              actionsSet,
              'Keep current',
            )}
            <Field label="Add a tag">
              <input
                maxLength={60}
                placeholder="Optional tag"
                value={actions.tag || ''}
                onChange={(e) => actionsSet({ ...actions, tag: e.target.value })}
              />
            </Field>
          </div>
          <ErrorBox error={error} />
        </div>
        <footer className="foot">
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn type="submit" kind="primary" busy={busy}>
            {rule ? 'Save changes' : 'Create rule'}
          </Btn>
        </footer>
      </form>
    </Modal>
  )
}
function AddLabel({ onClose }) {
  const { save } = useApp()
  const { busy, run, error } = useJob()
  return (
    <Modal title="Add a label" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const body = Object.fromEntries(new FormData(e.currentTarget))
          run(async () => {
            await save('/taxonomy', body, 'Workspace label added')
            onClose()
          })
        }}
      >
        <div className="formbody">
          <Field label="Field">
            <Select
              name="key"
              options={[
                { value: 'area', label: 'Product area' },
                { value: 'category', label: 'Category' },
              ]}
            />
          </Field>
          <Field
            label="Name"
            help="Shared across your workspace. Use a rule to apply this label to new reports."
          >
            <input data-focus required maxLength={60} name="value" placeholder="e.g. Checkout" />
          </Field>
          <ErrorBox error={error} />
        </div>
        <footer className="foot">
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn type="submit" kind="primary" busy={busy}>
            Add label
          </Btn>
        </footer>
      </form>
    </Modal>
  )
}
function Backfill({ rule, close }) {
  const { byId, feedback, members, save, refresh } = useApp()
  const [preview, set] = useState(null)
  const [chosen, choose] = useState([])
  const { run, error, busy } = useJob()
  const load = () =>
    run(async () => {
      await refresh()
      const data = await api('/rules/' + rule.id + '/preview')
      set(data)
      choose([])
    })
  useEffect(() => {
    load()
  }, [rule.id])
  const catalog = new Map(feedback.map((f) => [f.id, f]))
  const proposals = preview?.proposals || []
  const ready = proposals.filter((p) => catalog.get(p.id)?.version === p.version)
  const value = (k, v) =>
    k === 'ownerId'
      ? members.find((m) => m.id === v)?.name || 'Unassigned'
      : k === 'themeId'
        ? byId[v]?.title || 'No theme'
        : k === 'tags'
          ? v?.join(', ') || 'No tags'
          : v
  const selected = ready.filter((p) => chosen.includes(p.id))
  const apply = () =>
    run(async () => {
      const count = selected.length
      await save(
        '/rules/' + rule.id + '/apply',
        { items: selected, version: preview.version },
        'Rule applied to ' + count + (count === 1 ? ' report' : ' reports'),
      )
      close()
    })
  return (
    <Modal title="Preview backlog" onClose={close} wide>
      <div className="formbody route-preview">
        <h3>{rule.name}</h3>
        <p>
          Only unreviewed reports where this rule wins are eligible. Supplied or edited fields, assigned
          owners and linked themes are protected. Older reports without field history keep their
          classifications.
        </p>
        <ErrorBox error={error} />
        {preview && (
          <>
            <b>
              {fmt(preview.total)} eligible reports{preview.total > 250 ? ' · first 250 shown' : ''}
            </b>
            {ready.length < proposals.length && (
              <p>Some reports changed since the preview. Refresh to see the current values.</p>
            )}
            {!!ready.length && (
              <label className="checkrow">
                <input
                  type="checkbox"
                  checked={selected.length === ready.length}
                  onChange={(e) => choose(e.target.checked ? ready.map((p) => p.id) : [])}
                />
                Select all shown
              </label>
            )}
            {ready.map((p) => {
              const f = catalog.get(p.id)
              return (
                <label key={p.id} className="route-proposal">
                  <input
                    type="checkbox"
                    checked={chosen.includes(p.id)}
                    onChange={(e) =>
                      choose(e.target.checked ? [...chosen, p.id] : chosen.filter((id) => id !== p.id))
                    }
                  />
                  <span>
                    <b>
                      <SourceIcon name={f.source} size={16} />
                      {f.person || f.email || f.source}
                    </b>
                    <span>{f.text}</span>
                    {Object.entries(p.patch).map(([k, v]) => (
                      <small key={k}>
                        {fields[k] || 'Tags'} · {value(k, f[k])} → {value(k, v)}
                      </small>
                    ))}
                  </span>
                </label>
              )
            })}
          </>
        )}
      </div>
      <footer className="foot">
        <Btn kind="ghost" onClick={load} disabled={busy}>
          Refresh
        </Btn>
        <span className="grow" />
        <Btn onClick={close}>Cancel</Btn>
        <Btn kind="primary" busy={busy} disabled={!selected.length} onClick={apply}>
          Apply to {selected.length}
        </Btn>
      </footer>
    </Modal>
  )
}
export function Routing() {
  const { rules, options, admin, save, byId, members, semantic } = useApp()
  const [batch, chooseBatch] = useState(null)
  const [edit, set] = useState(null),
    [add, toggle] = useState(false)
  const { busy, error, run } = useJob()
  const explain = (values) =>
    Object.entries(values)
      .map(([key, value]) => {
        if (key === 'phrases') return 'Contains ' + value.map((v) => '“' + v + '”').join(' or ')
        if (key === 'ownerId')
          return 'Assign to ' + (members.find((m) => m.id === value)?.name || 'unavailable member')
        if (key === 'themeId') return 'Link to ' + byId[value]?.title
        return (fields[key] || key) + ' · ' + value
      })
      .join('  /  ')
  return (
    <>
      <Header title="Routing" sub="Classify incoming reports and send them to the right owner.">
        {admin && (
          <Btn kind="primary" icon={Plus} onClick={() => set({})}>
            New rule
          </Btn>
        )}
      </Header>
      <ErrorBox error={error} />
      {batch && <Backfill rule={batch} close={() => chooseBatch(null)} />}
      <Panel title="Routing rules" className="rulepanel">
        <p>
          The first enabled rule that matches a new report runs. Newer rules take precedence. Explicit fields
          supplied with a report are preserved.
        </p>
        {rules.map((r) => (
          <div className="rulerow" key={r.id}>
            <div className="row spread">
              <h3>{r.name}</h3>
              <span className={'status ' + (r.enabled ? 'Shipped' : 'Closed')}>
                {r.enabled ? 'Active' : 'Paused'}
              </span>
            </div>
            <p>{explain(r.when)}</p>
            <p>
              <b>Then</b> {explain(r.then)}
            </p>
            {admin && (
              <div className="row routebuttons">
                {r.enabled && (
                  <Btn kind="small" icon={ListFilter} onClick={() => chooseBatch(r)}>
                    Preview backlog
                  </Btn>
                )}
                <Btn kind="small" icon={PenLine} onClick={() => set(r)}>
                  Edit
                </Btn>
                <Btn
                  kind="small"
                  disabled={busy}
                  icon={r.enabled ? Pause : Play}
                  onClick={() =>
                    run(() =>
                      save(
                        '/rules/' + r.id,
                        { enabled: !r.enabled, version: r.version },
                        r.enabled ? 'Rule paused' : 'Rule enabled',
                        'PATCH',
                      ),
                    )
                  }
                >
                  {r.enabled ? 'Pause' : 'Enable'}
                </Btn>
              </div>
            )}
          </div>
        ))}
        {!rules.length && (
          <Empty title="No custom rules yet" icon={Workflow}>
            For example, assign critical issues from enterprise customers to a PM and flag them for triage.
          </Empty>
        )}
      </Panel>
      <Panel
        title="Workspace labels"
        className="rulepanel"
        action={
          admin && (
            <Btn kind="small" icon={Plus} onClick={() => toggle(true)}>
              Add label
            </Btn>
          )
        }
      >
        {['area', 'category'].map((k) => (
          <div key={k} className="labels">
            <b>{fields[k]}</b>
            <div className="fbtags">
              {options[k].map((v) => (
                <span key={v} className={dimensions[k].includes(v) ? '' : 'custom'}>
                  {v}
                </span>
              ))}
            </div>
          </div>
        ))}
      </Panel>
      <p className="note">
        Automatic matching uses local English phrase rules.{' '}
        {semantic
          ? 'An offline language model also suggests related themes for review.'
          : 'Optional semantic suggestions are off.'}{' '}
        Customer text stays on this server during classification.
      </p>
      {edit && <RuleForm rule={edit.id ? edit : null} onClose={() => set(null)} />}
      {add && <AddLabel onClose={() => toggle(false)} />}
    </>
  )
}
