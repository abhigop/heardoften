import { useState, useEffect } from 'react'
import { CalendarDays, ChevronDown, SlidersHorizontal, X, Plus, Bookmark, Check, Search } from 'lucide-react'
import {
  Btn,
  Modal,
  Menu,
  Option,
  Field,
  TextSearch,
  Avatar,
  SourceIcon,
  ThemeIcon,
  ErrorBox,
  Empty,
  useApp,
  useJob,
  group,
} from './ui.jsx'
import {
  ArrowRight,
  Building2,
  ClipboardCheck,
  FileChartColumn,
  MessageCircleQuestion,
  Plug,
  FileUp,
  Layers,
  MessagesSquare,
  FolderOpen,
  AudioLines,
  Workflow,
  BookmarkCheck,
  UsersRound,
  ChartSpline,
  SearchCheck,
  ClipboardList,
  LayoutDashboard,
  Kanban,
  ChartNoAxesCombined,
} from 'lucide-react'
import { band } from '../shared/ratings.js'
import { fields, dimensions, personKey, keyText, filterItems } from '../shared/model.js'

export function DateButton({ days, set, allTime = true, custom, openCustom }) {
  return (
    <Menu
      trigger={(props) => (
        <Btn icon={CalendarDays} {...props}>
          {custom ? 'Custom dates' : days ? 'Last ' + days + ' days' : 'All time'}
          <ChevronDown className="sm" />
        </Btn>
      )}
    >
      {[7, 14, 30, 60, 90, 180, 365, ...(allTime ? [0] : [])].map((n) => (
        <Option key={n} active={!custom && n === days} onClick={() => set(n)}>
          {n ? 'Last ' + n + ' days' : 'All time'}
        </Option>
      ))}
      {openCustom && (
        <Option icon={CalendarDays} active={!!custom} onClick={openCustom}>
          Custom dates
        </Option>
      )}
    </Menu>
  )
}
export function FilterButton({ filters, set, theme = false }) {
  const { show } = useApp()
  const count = Object.keys(filters).filter((k) => Array.isArray(filters[k]) && filters[k].length).length
  return (
    <Btn
      icon={SlidersHorizontal}
      kind={count ? 'tinted' : ''}
      onClick={() => show('filters', { filters, set, theme })}
    >
      Filters{count > 0 && <span className="count">{count}</span>}
    </Btn>
  )
}
export function AddButton() {
  const { show, edit } = useApp()
  return edit ? (
    <Btn
      kind="primary"
      icon={Plus}
      aria-label="Add feedback"
      title="Add feedback"
      onClick={() => show('add')}
    >
      <span>Add feedback</span>
    </Btn>
  ) : null
}
export function Filters({ filters, set, theme = false, onClose }) {
  const { members, themes, feedback, options: dimensions } = useApp()
  const [draft, update] = useState(filters)
  const [q, query] = useState('')
  const [key, choose] = useState(theme ? 'status' : 'area')
  const keys = theme
    ? [
        'status',
        'priority',
        'ownerId',
        'area',
        'source',
        'category',
        'segment',
        'sentiment',
        'urgency',
        'company',
        'tag',
      ]
    : [
        'area',
        'category',
        'source',
        'sentiment',
        'urgency',
        'themeId',
        'segment',
        'ownerId',
        'reviewed',
        'followUp',
        'company',
        'tag',
      ]
  const ratings = feedback.filter((f) => f.rating).map((f) => f.rating)
  if (ratings.length) keys.push('ratingKind', 'ratingBand')
  let options = dimensions[key] || []
  const custom = {
    ownerId: [['me', 'Assigned to me'], ['none', 'Unassigned'], ...members.map((m) => [m.id, m.name])],
    themeId: [['none', 'No theme'], ...themes.map((t) => [t.id, t.title])],
    ratingKind: [...new Set(ratings.map((r) => r.kind)), ['none', 'No rating']],
    ratingBand: [...new Set(ratings.map(band))],
    reviewed: ['Needs review', 'Reviewed'],
    followUp: ['Requested', 'Done', 'None'],
    tag: [...new Set(feedback.flatMap((f) => f.tags || []))].sort(),
  }
  if (custom[key]) options = custom[key]
  if (['segment', 'company', 'source'].includes(key))
    options = group(feedback, key)
      .map(([v]) => v)
      .sort()
  const matches = options
    .map((v) => (Array.isArray(v) ? v : [v, v]))
    .filter(([, label]) => keyText(label).includes(keyText(q)))
  const toggle = (v) => {
    const prev = draft[key] || []
    const values = prev.includes(v) ? prev.filter((x) => x !== v) : [...prev, v]
    const next = { ...draft, [key]: values }
    if (!values.length) delete next[key]
    update(next)
  }
  return (
    <Modal title="Filters" onClose={onClose} className="filtersmodal">
      <div className="filterbody">
        <div className="filterkeys">
          {keys.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                choose(k)
                query('')
              }}
              className={key === k ? 'chosen' : ''}
            >
              {fields[k]}
              {draft[k]?.length > 0 && <b>{draft[k].length}</b>}
            </button>
          ))}
        </div>
        <div className="filteritems">
          <TextSearch value={q} onChange={query} placeholder={'Find ' + fields[key].toLowerCase() + '…'} />
          <div>
            {matches.map(([v, label]) => (
              <label key={v} className="checkrow">
                <input type="checkbox" checked={!!draft[key]?.includes(v)} onChange={() => toggle(v)} />
                {key === 'source' && <SourceIcon name={label} size={17} />}
                {label}
              </label>
            ))}
            {!matches.length && <p className="muted">No values found</p>}
          </div>
        </div>
      </div>
      <footer className="foot">
        <Btn
          kind="ghost"
          onClick={() =>
            update(
              Object.fromEntries(
                Object.entries(filters).filter(([k, v]) => !Array.isArray(v) && k !== 'view'),
              ),
            )
          }
        >
          Clear filters
        </Btn>
        <div className="grow" />
        <Btn onClick={onClose}>Cancel</Btn>
        <Btn
          kind="primary"
          onClick={() => {
            set(draft)
            onClose()
          }}
        >
          Apply filters
        </Btn>
      </footer>
    </Modal>
  )
}
export function Chips({ filters, set }) {
  const { byId, members } = useApp()
  const pairs = Object.entries(filters).filter(([key, v]) => Array.isArray(v) && v.length)
  if (!pairs.length) return null
  return (
    <div className="chips">
      {pairs.map(([key, v]) => {
        const values = v.map((x) =>
          key === 'ownerId'
            ? members.find((m) => m.id === x)?.name || (x === 'me' ? 'Me' : 'Unassigned')
            : key === 'themeId'
              ? byId[x]?.title || 'No theme'
              : x,
        )
        return (
          <button
            className="chip"
            title={'Remove ' + fields[key]}
            key={key}
            onClick={() => {
              const next = { ...filters }
              delete next[key]
              set(next)
            }}
          >
            <span>
              {fields[key]} ·{' '}
              {key === 'batch'
                ? values.length + ' ' + (values.length === 1 ? 'report' : 'reports')
                : values.join(key === 'period' ? ' and ' : ', ')}
            </span>
            <X />
          </button>
        )
      })}
      <Btn
        kind="text"
        onClick={() =>
          set(
            Object.fromEntries(Object.entries(filters).filter(([k, v]) => !Array.isArray(v) && k !== 'view')),
          )
        }
      >
        Clear all
      </Btn>
    </div>
  )
}
export function SaveView({ filters, onClose }) {
  const { save } = useApp()
  const [color, pick] = useState('#8262df')
  const { run, busy, error } = useJob()
  return (
    <Modal title="Save personal view" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const name = e.currentTarget.elements.name.value
          const alerts = e.currentTarget.elements.alerts.checked
          run(async () => {
            await save(
              '/views',
              {
                name,
                color,
                alerts,
                filters: Object.fromEntries(
                  Object.entries(filters).filter(([k]) => Object.hasOwn(fields, k) || k === 'sort'),
                ),
              },
              'Saved to your sidebar',
            )
            onClose()
          })
        }}
      >
        <div className="formbody">
          <Field label="View name" help="Keep this search and its filters in your sidebar.">
            <input name="name" maxLength={48} required data-focus placeholder="Enterprise onboarding" />
          </Field>
          <label className="checkrow">
            <input type="checkbox" name="alerts" defaultChecked />
            Track new matches in My work
          </label>
          <div className="row">
            {['#8262df', '#27b29c', '#558ef1', '#f18c50', '#e07084', '#68718a'].map((c) => (
              <button
                key={c}
                className="swatch"
                type="button"
                style={{ background: c }}
                onClick={() => pick(c)}
                aria-label={'Select color ' + c}
              >
                {c === color && <Check />}
              </button>
            ))}
          </div>
          <ErrorBox error={error} />
        </div>
        <footer className="foot">
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn type="submit" icon={Bookmark} kind="primary" busy={busy}>
            Save view
          </Btn>
        </footer>
      </form>
    </Modal>
  )
}
export function SearchAll({ onClose }) {
  const { go, show, openFeedback, openTheme, feedback, themes, user, byId, accounts, views, edit } = useApp()
  const [q, set] = useState(''),
    [index, choose] = useState(-1)
  const query = q.trim()
  const words = keyText(query).split(' ').filter(Boolean)
  const matches = (...parts) => words.every((w) => keyText(parts.join(' ')).includes(w))
  const found = filterItems(feedback, { q: query }, byId, user.id)
  const results = () => go('feedback', query ? { q: query } : {})
  const select = (action) => {
    onClose()
    action()
  }
  const rows = []
  const add = (group, label, icon, run, hint = '') => rows.push({ group, label, icon, run, hint })
  const actions = [
    ...(edit
      ? [
          ['Add feedback', Plus, () => show('add'), 'new report'],
          ['Import CSV', FileUp, () => show('import'), 'spreadsheet upload bulk'],
          ['Import interview', AudioLines, () => show('transcript'), 'meeting transcript call'],
        ]
      : []),
    ['My work', ClipboardCheck, () => go('work'), 'assigned queue follow up mentions'],
    ['Review feedback', SearchCheck, () => go('feedback', { reviewed: ['Needs review'] }), 'inbox triage'],
    [
      'Prioritize themes',
      ChartNoAxesCombined,
      () => go('themes', { layout: 'plan' }),
      'rice planning effort shortlist reach',
    ],
    ['Theme board', Kanban, () => go('themes', { layout: 'board' }), 'kanban workflow status'],
    [
      'Create a brief',
      FileChartColumn,
      () => go('insights', { tab: 'briefs' }),
      'weekly report PDF team digest',
    ],
    [
      'Integrations',
      Plug,
      () => go('integrations'),
      'connect sources slack zendesk intercom github jira linear webhooks api app store freshdesk hubspot typeform google play',
    ],
    [
      'Customer portal',
      MessagesSquare,
      () => go('collect'),
      'public roadmap votes ideas conversations widget',
    ],
    ['Surveys', ClipboardList, () => go('surveys'), 'share link nps csat ces stars'],
    ['Customers', UsersRound, () => go('customers'), 'people contacts'],
    ['Companies', Building2, () => go('customers', { tab: 'companies' }), 'accounts revenue arr renewals'],
    ['Themes', Layers, () => go('themes'), 'requests'],
    ...(edit ? [['Discover themes', FolderOpen, () => show('discover'), 'related feedback']] : []),
    ['Overview', LayoutDashboard, () => go('overview'), 'home dashboard'],
    ['Ask Heard Often', MessageCircleQuestion, () => go('ask'), 'analysis questions research ai'],
    ['Routing', Workflow, () => go('routing'), 'rules custom categories product areas'],
    ['Team', UsersRound, () => go('team'), 'invite access'],
    [
      'Compare groups',
      ChartNoAxesCombined,
      () => go('insights', { tab: 'compare' }),
      'insights cohorts matrix',
    ],
    ['Release outcomes', ChartSpline, () => go('insights', { tab: 'outcomes' }), 'shipped impact'],
    [
      'Data quality',
      ClipboardCheck,
      () => go('insights', { tab: 'quality' }),
      'duplicate reports missing source',
    ],
  ]
  for (const [label, Icon, run, terms] of actions
    .filter(([label, , , terms]) => matches(label, terms))
    .slice(0, query ? 5 : 4)) {
    add('Quick actions', label, <Icon />, run, 'Go')
  }
  if (query) {
    for (const v of views.filter((v) => matches(v.name)).slice(0, 3))
      add('Saved views', v.name, <BookmarkCheck />, () => go('feedback', { ...v.filters, view: v.id }))
    for (const a of accounts.filter((a) => matches(a.name, ...(a.aliases || []))).slice(0, 3))
      add(
        'Companies',
        a.name,
        <Building2 />,
        () => go('customers', { tab: 'companies', accountId: a.id }),
        'Company',
      )
    for (const [key, items] of group(feedback, personKey)
      .filter(([, r]) => matches(r[0].person, r[0].email, r[0].company))
      .slice(0, 3)) {
      const f = items[0]
      add(
        'Customers',
        [f.person || f.email, f.company].filter(Boolean).join(' · '),
        <Avatar name={f.person || f.email} size={23} />,
        () => go('feedback', { customerKey: [key] }),
        items.length + ' reports',
      )
    }
  }
  for (const t of themes.filter((t) => matches(t.title, t.description, t.area)).slice(0, query ? 5 : 3))
    add('Themes', t.title, <ThemeIcon theme={t} size={24} />, () => openTheme(t.id), t.status)
  for (const f of found.slice(0, query ? 6 : 3))
    add(
      query ? 'Feedback' : 'Recent feedback',
      f.text,
      <SourceIcon name={f.source} />,
      () => openFeedback(f.id),
      f.source,
    )
  if (query)
    add(
      'Research',
      'Ask Heard Often about “' + query + '”',
      <MessageCircleQuestion />,
      () => go('ask', { q: query }),
      'Local',
    )
  const active = index >= 0 && index < rows.length ? index : -1
  useEffect(() => {
    if (active >= 0) document.getElementById('jump-' + active)?.scrollIntoView({ block: 'nearest' })
  }, [active])
  const onKey = (e) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      choose(e.key === 'ArrowDown' ? (active + 1) % rows.length : active < 1 ? rows.length - 1 : active - 1)
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      select(active >= 0 ? rows[active].run : query && found.length ? results : rows[0].run)
    }
  }
  return (
    <Modal title="Search workspace" onClose={onClose} className="searchmodal">
      <div className="formbody">
        <div className="textsearch">
          <Search />
          <input
            type="search"
            value={q}
            maxLength={450}
            data-focus
            onChange={(e) => {
              set(e.target.value)
              choose(-1)
              document.getElementById('jump-list')?.scrollTo(0, 0)
            }}
            onKeyDown={onKey}
            role="combobox"
            aria-autocomplete="list"
            aria-controls="jump-list"
            aria-expanded="true"
            aria-activedescendant={active < 0 ? undefined : 'jump-' + active}
            aria-label="Search workspace"
            placeholder="Search feedback, themes, companies and actions…"
          />
        </div>
        <div className="searchresults" role="listbox" id="jump-list" aria-label="Workspace results">
          {rows.map(({ group, label, run, icon, hint }, i) => (
            <div role="presentation" key={group + i}>
              {rows[i - 1]?.group !== group && <h4 aria-hidden="true">{group}</h4>}
              <button
                id={'jump-' + i}
                tabIndex={-1}
                role="option"
                aria-selected={active === i}
                onClick={() => select(run)}
              >
                {icon}
                <span>{label}</span>
                {hint && <small>{hint}</small>}
                {active === i && <ArrowRight size={15} />}
              </button>
            </div>
          ))}
        </div>
      </div>
      <footer className="foot jump-hints">
        <span>↑ ↓ Move · Enter Open</span>
        {query && (
          <Btn kind="text" onClick={() => select(results)}>
            See all {found.length} feedback results
          </Btn>
        )}
      </footer>
    </Modal>
  )
}
