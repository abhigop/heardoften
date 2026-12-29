import { useState, useRef, useMemo, useEffect, useCallback } from 'react'
import { createRoot } from 'react-dom/client'
import { webDemo } from './web-demo.js'
import {
  LayoutDashboard,
  Search,
  Inbox,
  Layers,
  Plug,
  HelpCircle,
  Menu as MenuIcon,
  ChevronsUpDown,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  UsersRound,
  UserRoundCog,
  X,
} from 'lucide-react'
import {
  readPreference,
  savePreference,
  AppContext,
  Logo,
  Btn,
  IconBtn,
  Avatar,
  ErrorBox,
  api,
  useApp,
} from './ui.jsx'
import { PortalAdmin, CustomerPortal } from './portal.jsx'
import { Surveys, SurveyForm } from './surveys.jsx'
import { Analyst } from './analyst.jsx'
import { AiPolicy } from './ai-policy.jsx'
import { AiReview } from './ai-review.jsx'
import { ShieldCheck, ClipboardList } from 'lucide-react'
import { Transcript } from './transcript.jsx'
import { MessageCircleQuestion, MessagesSquare, ListChecks } from 'lucide-react'
import { MyWork } from './work.jsx'
import { workQueues } from '../shared/work.js'
import { ClipboardCheck } from 'lucide-react'
import { Overview } from './dashboard.jsx'
import { Feedback, AddFeedback, FeedbackDetail, BulkEdit, ImportCSV } from './feedback.jsx'
import { Themes, ThemeDetail, ThemeEdit, MergeTheme, Customers } from './themes.jsx'
import { Integrations, Team, Account, Login, Help, ResetPassword } from './settings.jsx'
import { Filters, SaveView, SearchAll } from './filters.jsx'
import { readChanges } from '../shared/sync.js'
import { initialViews, fields, filterItems } from '../shared/model.js'
import { Routing } from './routing.jsx'
import { Workflow, ChartNoAxesCombined } from 'lucide-react'
import { Analysis } from './analysis.jsx'
import { CalendarRange } from './calendar.jsx'
import { AdvancedSearch, ShareSearch } from './search.jsx'
import { Contact } from './contact.jsx'
import { Grouping } from './grouping.jsx'
import { Related } from './related.jsx'
import { Discover } from './discovery.jsx'
import { vocab } from '../shared/routing.js'
import '@fontsource-variable/geist/index.css'
import './style.css'
import './shell.css'
import './entry.css'
import './review.css'
const screens = {
  overview: Overview,
  work: MyWork,
  ask: Analyst,
  automation: AiPolicy,
  'ai-review': AiReview,
  collect: PortalAdmin,
  surveys: Surveys,
  insights: Analysis,
  feedback: Feedback,
  themes: Themes,
  customers: Customers,
  team: Team,
  routing: Routing,
  integrations: Integrations,
}
const dialogs = {
  discover: Discover,
  related: Related,
  grouping: Grouping,
  contact: Contact,
  advanced: AdvancedSearch,
  calendar: CalendarRange,
  shareSearch: ShareSearch,
  add: AddFeedback,
  import: ImportCSV,
  transcript: Transcript,
  theme: ThemeEdit,
  merge: MergeTheme,
  bulk: BulkEdit,
  filters: Filters,
  saveview: SaveView,
  search: SearchAll,
  account: Account,
  help: Help,
}
const menu = [
  ['overview', 'Overview', LayoutDashboard],
  ['work', 'My work', ClipboardCheck],
  ['feedback', 'Feedback', Inbox],
  ['themes', 'Themes', Layers],
  ['customers', 'Customers', UsersRound],
  ['insights', 'Insights', ChartNoAxesCombined],
  ['ask', 'Ask Heard Often', MessageCircleQuestion],
  ['ai-review', 'AI review', ClipboardList],
]
const collect = [
  ['collect', 'Customer portal', MessagesSquare],
  ['surveys', 'Surveys', ListChecks],
  ['integrations', 'Integrations', Plug],
]
const settings = [
  ['routing', 'Routing', Workflow],
  ['automation', 'AI policy', ShieldCheck],
  ['team', 'Team', UserRoundCog],
  ['help', 'Help & shortcuts', HelpCircle],
]
const titles = Object.fromEntries([...menu, ...collect, ...settings].map(([k, t]) => [k, t]))
const readRoute = () => {
  const [path, query] = (webDemo ? webDemo.route() : location.hash).slice(1).split('?')
  const [, page, id] = path.split('/')
  const params = new URLSearchParams(query)
  const filters = {}
  for (const key of new Set(params.keys())) {
    if (key === 'days') {
      const n = Number(params.get(key))
      if ([7, 14, 30, 60, 90, 180, 365].includes(n)) filters.days = n
    } else if (
      [
        'view',
        'q',
        'breakdown',
        'sort',
        'publish',
        'respond',
        'tab',
        'scope',
        'accountId',
        'layout',
        'currency',
        'across',
        'metric',
        'brief',
        'plan',
        'capacity',
      ].includes(key)
    )
      filters[key] = params.get(key).slice(0, 500)
    else if (key === 'archived') filters.archived = true
    else if (Object.hasOwn(fields, key)) filters[key] = params.getAll(key)
  }
  if (webDemo && webDemo.blocked.has(page)) return { page: 'overview', filters: {} }
  if (page === 'invite') return { page: 'overview', token: id, filters: {} }
  const detail =
    params.get('detail')?.split('/') || ((page === 'themes' || page === 'feedback') && id ? [page, id] : null)
  return { page: Object.hasOwn(screens, page) ? page : 'overview', filters, detail }
}
function href(page, filters = {}, detail) {
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(filters))
    if (v) for (const x of [].concat(v)) if (x) params.append(k, x)
  if (detail) params.set('detail', detail.join('/'))
  return '#/' + page + (params.size ? '?' + params : '')
}
function Sidebar({ expanded, toggle, collapsed, collapse }) {
  const { auth, user, views, feedback, page, filters, go, show, edit, admin, aiCount } = useApp()
  const workCount = workQueues(useApp()).count
  const unreviewed = feedback.filter((f) => !f.reviewed).length
  const nav = ([key, label, Icon]) =>
    webDemo?.blocked.has(key) ? null : (
      <button
        key={key}
        title={label}
        aria-current={page === key && !filters.view ? 'page' : undefined}
        data-page={key}
        className={'navitem ' + (page === key && !filters.view ? 'current' : '')}
        onClick={() => {
          toggle(false)
          key === 'help' ? show('help') : go(key)
        }}
      >
        <Icon />
        <span>{label}</span>
        {key === 'ai-review' && aiCount > 0 && <small title="Requests needing attention">{aiCount}</small>}
        {key === 'work' && workCount > 0 && <small title="Updates and overdue follow-ups">{workCount}</small>}
        {key === 'feedback' && !!unreviewed && (
          <small title={unreviewed + ' need review'}>{unreviewed}</small>
        )}
      </button>
    )
  return (
    <>
      {expanded && <button className="scrim" onClick={() => toggle(false)} aria-label="Close sidebar" />}
      <aside className={'sidebar ' + (expanded ? 'expanded' : '')}>
        <div className="logorow">
          <button className="home" aria-label="Heard Often overview" onClick={() => go('overview')}>
            <Logo />
          </button>
          <IconBtn
            label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            icon={collapsed ? PanelLeftOpen : PanelLeftClose}
            onClick={() => collapse(!collapsed)}
            className="collapse"
          />
          <IconBtn label="Close navigation" icon={X} onClick={() => toggle(false)} className="mobile" />
        </div>
        <button
          className="navsearch"
          title="Search workspace"
          onClick={() => {
            toggle(false)
            show('search')
          }}
        >
          <Search />
          <span>Search</span>
          <kbd>{navigator.platform.includes('Mac') ? '⌘ K' : 'Ctrl K'}</kbd>
        </button>
        <div className="navscroll">
          <nav aria-label="Workspace">{menu.filter(([key]) => key !== 'ai-review' || edit).map(nav)}</nav>
          {!webDemo && (
            <nav aria-label="Collect" className="collect-nav">
              <div className="nav-label">Collect</div>
              {collect.map(nav)}
            </nav>
          )}
          <div className="saved">
            <div className="savedhead">
              <span>Saved views</span>
              <IconBtn
                label="Create saved view"
                icon={Plus}
                onClick={() => {
                  toggle(false)
                  go('feedback')
                  show('filters', {
                    filters: {},
                    set: (draft) => {
                      go('feedback', draft)
                      setTimeout(() => show('saveview', { filters: draft }), 0)
                    },
                  })
                }}
              />
            </div>
            {views.map((v) => (
              <button
                key={v.id}
                className={'navitem view ' + (v.id === filters.view ? 'current' : '')}
                title={v.name}
                onClick={() => {
                  toggle(false)
                  go('feedback', { ...v.filters, view: v.id })
                }}
              >
                <span className="viewdot" style={{ background: v.color }} />
                <span>{v.name}</span>
                {!!v.incoming?.length && (
                  <small title={v.incoming.length + ' new matches'}>{v.incoming.length}</small>
                )}
              </button>
            ))}
          </div>
        </div>
        <nav className="lower" aria-label="Administration">
          {settings.filter(([key]) => key !== 'automation' || admin).map(nav)}
        </nav>
        <button
          className="profile"
          title={webDemo ? 'About this demo' : 'Your account'}
          onClick={() => {
            toggle(false)
            show(webDemo ? 'help' : 'account')
          }}
        >
          <Avatar name={user.name} size={35} />
          <div>
            <b>{user.name}</b>
            <span>
              {auth.workspace?.name}
              {auth.demo ? ' · Demo' : ''}
            </span>
          </div>
          <ChevronsUpDown />
        </button>
      </aside>
    </>
  )
}
const blank = () => ({ version: 0, feedback: [], themes: [], members: [], views: [], accounts: [] })
function combine(rows, incoming) {
  if (!incoming.length) return rows
  const updates = new Map(incoming.map((r) => [r.id, r]))
  return [...rows.filter((r) => !updates.has(r.id)), ...incoming]
}
function HeardOften() {
  const [auth, authenticate] = useState(null),
    [state, set] = useState(blank)
  const [route, routeTo] = useState(readRoute)
  const [modal, dialog] = useState(null),
    [message, notify] = useState(''),
    [error, warn] = useState('')
  const [loaded, progress] = useState(0)
  const [ready, done] = useState(false),
    [expanded, toggle] = useState(false)
  const [collapsed, collapse] = useState(() => readPreference('sonora-nav') === 'small')
  const sequence = useRef(0),
    applied = useRef(0),
    loading = useRef(0)
  const version = useRef(0),
    epoch = useRef(0),
    timer = useRef(0)
  const { page, detail, filters, token } = route
  const user = auth?.user
  const edit = user?.role !== 'viewer',
    admin = user?.role === 'admin'
  const go = (page, filters = {}, detail, replace = false) => {
    if (webDemo?.blocked.has(page)) {
      toggle(false)
      return show('help', { feature: titles[page] })
    }
    const hash = href(page, filters, detail)
    if (webDemo) webDemo.navigate(hash, replace)
    else if (location.hash !== hash) history[replace ? 'replaceState' : 'pushState'](null, '', hash)
    routeTo(readRoute())
    toggle(false)
    if (!replace && !detail) window.scrollTo({ top: 0, behavior: 'instant' })
  }
  const setFilters = (filters) => go(page, filters, null, true)
  const show = (type, props = {}) => dialog({ type, props })
  const onClose = () => dialog(null)
  const toast = (text) => {
    clearTimeout(timer.current)
    notify(text)
    timer.current = setTimeout(() => notify(''), 3500)
  }
  function session(data) {
    epoch.current++
    version.current = 0
    progress(0)
    warn('')
    done(false)
    set(blank())
    authenticate(data)
    routeTo(readRoute())
    dialog(null)
  }
  const refresh = useCallback(async () => {
    const request = epoch.current
    const start = version.current
    const serial = ++sequence.current
    loading.current++
    try {
      const current = () => request === epoch.current && serial >= applied.current
      const data = await readChanges(api, start, user, current, progress)
      if (!data || !current() || (data.version < version.current && start !== version.current)) return
      if (data.reauth) {
        session(await api('/auth/me'))
        return
      }
      applied.current = serial
      version.current = data.version
      set((old) => ({
        ...data,
        feedback: data.since ? combine(old.feedback, data.feedback) : data.feedback,
        themes: data.since ? combine(old.themes, data.themes) : data.themes,
        accounts: data.since ? combine(old.accounts, data.accounts) : data.accounts,
      }))
      warn('')
      done(true)
    } catch (e) {
      if (request !== epoch.current || serial < applied.current) return
      if (e.status === 401) {
        session(await api('/auth/me'))
        return
      }
      warn(e.message)
    } finally {
      loading.current--
    }
  }, [user?.id, user?.role])
  async function save(path, body, message, method) {
    try {
      const result = await api(path, body, method)
      await refresh()
      if (message) toast(message)
      return result
    } catch (e) {
      if (e.status === 409 || e.status === 401) await refresh()
      throw e
    }
  }
  useEffect(() => {
    api('/auth/me')
      .then(session)
      .catch((e) => warn(e.message))
    const read = () => {
      routeTo(readRoute())
      dialog(null)
      toggle(false)
    }
    window.addEventListener('popstate', read)
    window.addEventListener('hashchange', read)
    return () => {
      window.removeEventListener('popstate', read)
      window.removeEventListener('hashchange', read)
    }
  }, [])
  useEffect(() => {
    if (!user) return
    refresh()
    const tick = () => {
      if (!document.hidden && !loading.current) refresh()
    }
    const timer = setInterval(tick, 12000)
    window.addEventListener('focus', tick)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', tick)
    }
  }, [refresh, auth])
  useEffect(() => {
    document.title = (titles[page] || 'Workspace') + ' · Heard Often'
    const key = (e) => {
      if (!user || token || modal || document.querySelector('dialog[open]')) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        show('search')
      }
      if (e.target.closest('input,textarea,select,[contenteditable]') || e.ctrlKey || e.metaKey || e.altKey)
        return
      if (e.key === 'n' && edit) show('add')
      if (e.key === 'Escape') toggle(false)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [page, token, user, edit, modal])
  const all = useMemo(
    () => [...state.feedback].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [state.feedback],
  )
  const feedback = useMemo(() => all.filter((f) => !f.archived), [all])
  const themes = useMemo(() => state.themes.filter((t) => !t.mergedInto), [state.themes])
  const byId = useMemo(() => Object.fromEntries(state.themes.map((t) => [t.id, t])), [state.themes])
  // A coworker can share a URL to a report newer than the current poll.
  const detailTheme = detail?.[0] === 'themes' && Object.hasOwn(byId, detail[1]) ? byId[detail[1]] : null
  const detailReport = detail?.[0] === 'feedback' ? all.find((f) => f.id === detail[1]) : null
  useEffect(() => {
    if (
      ready &&
      user &&
      detail?.[1] &&
      ['themes', 'feedback'].includes(detail[0]) &&
      !detailReport &&
      !detailTheme
    )
      refresh()
  }, [ready, detail?.[0], detail?.[1], refresh])
  if (auth && (!user || token)) return <Login auth={auth} token={token} session={session} />
  if (!user || !ready)
    return (
      <div className="loading">
        <Logo />
        {loaded > 0 && !error && (
          <p role="status">Loading feedback · {loaded.toLocaleString()} reports received</p>
        )}
        {error && (
          <>
            <ErrorBox error={error} />
            <Btn onClick={() => location.reload()}>Retry</Btn>
          </>
        )}
      </div>
    )
  const views = [
    ...initialViews.map((v) => ({ ...v, builtin: true })),
    ...state.views
      .filter((v) => !v.hidden)
      .map((v) =>
        v.alerts
          ? {
              ...v,
              incoming: filterItems(
                feedback.filter((f) => f.receivedVersion > (v.seenThrough || 0)),
                v.filters,
                byId,
                user.id,
              ),
            }
          : v,
      ),
  ]
  const Page =
      (page === 'automation' && !admin) || (page === 'ai-review' && !edit) ? Overview : screens[page],
    Dialog = modal && dialogs[modal.type]
  const closeDetail = () => go(page, filters, null, true)
  const openTheme = (id) => go(page, filters, ['themes', id])
  const openFeedback = (id, replace = false) => go(page, filters, ['feedback', id], replace)
  const context = {
    user,
    auth,
    session,
    admin,
    edit,
    all,
    feedback,
    themes,
    byId,
    revision: state.version,
    members: state.members,
    accounts: state.accounts || [],
    analyst: !!state.analyst,
    aiPolicyVersion: state.aiPolicyVersion,
    aiProvider: state.aiProvider,
    aiMode: state.aiMode,
    aiSimulated: state.aiSimulated,
    aiCount: state.aiCount,
    work: state.work || { watches: [], mentions: [] },
    views,
    rules: state.rules,
    options: vocab(state.taxonomy),
    semantic: state.semantic,
    go,
    show,
    filters,
    setFilters,
    refresh,
    save,
    toast,
    openFeedback,
    openTheme,
    page,
  }
  return (
    <AppContext.Provider value={context}>
      <div className={'workspace' + (collapsed ? ' collapsed' : '')}>
        <Sidebar
          expanded={expanded}
          toggle={toggle}
          collapsed={collapsed}
          collapse={(small) => {
            collapse(small)
            savePreference('sonora-nav', small ? 'small' : 'large')
          }}
        />
        <div className="mobilebar">
          <IconBtn label="Open navigation" icon={MenuIcon} onClick={() => toggle(true)} />
          <Logo />
          <IconBtn label="Search" icon={Search} onClick={() => show('search')} />
        </div>
        <main>
          {webDemo && <webDemo.Bar />}
          <div className="wrap" data-screen={page}>
            <ErrorBox error={error} />
            <Page key={page} />
          </div>
        </main>
      </div>
      {detail?.[0] === 'feedback' && (
        <FeedbackDetail key={detail[1]} item={detailReport} onClose={closeDetail} />
      )}
      {detail?.[0] === 'themes' && <ThemeDetail key={detail[1]} item={detailTheme} onClose={closeDetail} />}
      {Dialog && <Dialog {...modal.props} onClose={onClose} />}
      {message && (
        <div className="toast" role="status">
          {message}
        </div>
      )}
    </AppContext.Provider>
  )
}
function publicRoute() {
  if (webDemo) return ''
  const match = location.hash.match(/^#\/(portal|survey|reset)\/([^/?]*)/)
  return match ? match[1] + '/' + match[2] : ''
}
function Entry() {
  const [publicPage, set] = useState(publicRoute)
  useEffect(() => {
    const update = () => set(publicRoute())
    window.addEventListener('hashchange', update)
    window.addEventListener('popstate', update)
    return () => {
      window.removeEventListener('hashchange', update)
      window.removeEventListener('popstate', update)
    }
  }, [])
  const [page, token] = publicPage.split('/')
  if (page === 'reset') return <ResetPassword key={publicPage} token={token} />
  if (page === 'portal') return <CustomerPortal key={publicPage} token={token} />
  if (page === 'survey') return <SurveyForm key={publicPage} token={token} />
  return <HeardOften />
}
createRoot(document.getElementById('root')).render(<Entry />)
