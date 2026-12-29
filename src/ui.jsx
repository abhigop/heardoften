import { createContext, useContext, useEffect, useState, useRef, useId } from 'react'
import { createPortal } from 'react-dom'
import {
  siIntercom,
  siGithub,
  siLinear,
  siZendesk,
  siAppstore,
  siHubspot,
  siTypeform,
  siJira,
  siGoogleplay,
  siGooglesheets,
} from 'simple-icons'
import {
  X,
  ChevronDown,
  Check,
  ArrowUpRight,
  ArrowDownRight,
  CheckCheck,
  ArrowRight,
  Search,
  Smile,
  Frown,
  Meh,
  SmilePlus,
  HeartHandshake,
  Inbox,
  Code2,
  FileText,
  BarChart3,
  CalendarClock,
  LayoutDashboard,
  FileDown,
  Bell,
  Smartphone,
  ShieldCheck,
  Repeat2,
  CalendarSync,
  UsersRound,
  Rocket,
  SearchCheck,
  Wallet,
  SunMoon,
  KeyRound,
  ListChecks,
  Mail,
  Headset,
  MessagesSquare,
  CloudOff,
  Layers,
  CircleDashed,
  CircleDot,
  Clock3,
  CircleCheck,
  CircleX,
  LoaderCircle,
  Copy,
} from 'lucide-react'
import { keyText } from '../shared/model.js'
import { webDemo } from './web-demo.js'
export const AppContext = createContext(null)
export const useApp = () => useContext(AppContext)
export const fmt = (n) => Number(n).toLocaleString('en-US')
export const dateLabel = (v, full = false) =>
  new Date(v).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(full ? { year: 'numeric' } : {}),
  })
export const timeLabel = (v) =>
  new Date(v).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
export function ago(v) {
  if (!v) return 'Never'
  const mins = Math.floor((Date.now() - new Date(v)) / 60000)
  if (mins < 1) return 'Just now'
  if (mins < 60) return mins + 'm ago'
  if (mins < 1440) return Math.floor(mins / 60) + 'h ago'
  if (mins < 10080) return Math.floor(mins / 1440) + 'd ago'
  return dateLabel(v)
}
export function group(list, key) {
  const map = new Map()
  for (const item of list) {
    const value = typeof key === 'function' ? key(item) : item[key]
    if (!value) continue
    if (!map.has(value)) map.set(value, [])
    map.get(value).push(item)
  }
  return [...map].sort((a, b) => b[1].length - a[1].length)
}
export function useJob() {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  async function run(fn) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      return await fn()
    } catch (e) {
      setError(e.message || 'Could not save your changes.')
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run, setError }
}
export async function api(url, body, method = body === undefined ? 'GET' : 'POST') {
  if (webDemo) return webDemo.api(url, body, method)
  let res
  try {
    res = await fetch('/api' + url, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: { 'Content-Type': 'application/json' },
    })
  } catch {
    throw Error('Cannot reach Heard Often. Check your connection and retry.')
  }
  const data = await res.json().catch(() => ({ error: 'The server sent an invalid response.' }))
  if (!res.ok) throw Object.assign(Error(data.error || 'Request failed.'), { status: res.status })
  return data
}
export const logoPath = () => (webDemo ? '/demo/heardoften.svg' : '/heardoften.svg')
export function Logo() {
  return (
    <span className="brand">
      <img src={logoPath()} alt="" />
      Heard Often
    </span>
  )
}
export function Btn({
  icon: Icon,
  kind = '',
  className = '',
  children,
  busy = false,
  disabled,
  type = 'button',
  ...props
}) {
  return (
    <button type={type} className={['btn', kind, className].join(' ')} disabled={disabled || busy} {...props}>
      {busy ? <LoaderCircle className="spin" /> : Icon && <Icon />}
      {children}
    </button>
  )
}
export function IconBtn({ icon: Icon, label, className = '', ...props }) {
  return (
    <button type="button" aria-label={label} title={label} className={'iconbtn ' + className} {...props}>
      <Icon />
    </button>
  )
}
export function CopyButton({ value, children = 'Copy', kind = '' }) {
  const [done, setDone] = useState(false)
  const { toast } = useApp()
  if (webDemo && value?.startsWith(location.origin + '/')) return null
  return (
    <Btn
      kind={kind}
      icon={done ? CheckCheck : Copy}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(webDemo ? webDemo.localCopy(value) : value)
          setDone(true)
          setTimeout(() => setDone(false), 1600)
        } catch {
          toast('Copy unavailable. Select the text and copy it manually.')
        }
      }}
    >
      {done ? 'Copied' : children}
    </Btn>
  )
}
export function ErrorBox({ error }) {
  return error ? (
    <div role="alert" className="errorbox">
      {error}
    </div>
  ) : null
}
export function Empty({ title, children, icon: Icon = Inbox, action }) {
  return (
    <div className="empty">
      <Icon size={30} />
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  )
}
export function Field({ label, help, children, wide = false }) {
  return (
    <label className={'field' + (wide ? ' full' : '')}>
      <span>{label}</span>
      {children}
      {help && <small>{help}</small>}
    </label>
  )
}
export function Select({ options, empty, ...props }) {
  return (
    <span className="select">
      <select {...props}>
        {empty !== undefined && <option value="">{empty}</option>}
        {options.map((v) =>
          typeof v === 'string' ? (
            <option key={v} value={v}>
              {v}
            </option>
          ) : (
            <option key={v.value} value={v.value}>
              {v.label}
            </option>
          ),
        )}
      </select>
      <ChevronDown size={14} />
    </span>
  )
}
export function readPreference(key) {
  if (webDemo) return webDemo.preferences.get(key)
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
export function savePreference(key, value) {
  if (webDemo) return webDemo.preferences.set(key, value)
  try {
    localStorage.setItem(key, value)
  } catch {
    /* Preferences are optional on managed devices. */
  }
}
export function TextSearch({ value, onChange, placeholder = 'Search…', autoFocus = false, action }) {
  return (
    <div className="textsearch">
      <Search />
      <input
        autoFocus={autoFocus}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={placeholder}
        placeholder={placeholder}
      />
      {action}
    </div>
  )
}
export function Modal({ title, onClose, children, wide = false, drawer = false, extra, className = '' }) {
  const ref = useRef(null),
    titleId = useId()
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    dialog.scrollTop = 0
    const esc = (e) => {
      e.preventDefault()
      close.current()
    }
    dialog.addEventListener('cancel', esc)
    dialog.querySelector('[data-focus],input[autofocus]')?.focus()
    return () => {
      dialog.removeEventListener('cancel', esc)
      dialog.close()
    }
  }, [])
  return createPortal(
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={['modal', wide ? 'wide' : '', drawer ? 'drawer' : '', className].join(' ')}
      onMouseDown={(e) => {
        if (e.target === ref.current) {
          const r = ref.current.getBoundingClientRect()
          if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
            onClose()
        }
      }}
    >
      <header className="modalhead">
        <h2 id={titleId}>{title}</h2>
        {extra}
        <IconBtn icon={X} label="Close" onClick={onClose} />
      </header>
      {children}
    </dialog>,
    document.body,
  )
}
export function Menu({ trigger, children, align = 'end', className = '' }) {
  const [open, set] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const click = (e) => {
      if (!ref.current?.contains(e.target)) set(false)
    }
    const key = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        set(false)
      }
    }
    document.addEventListener('pointerdown', click)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', click)
      document.removeEventListener('keydown', key)
    }
  }, [open])
  return (
    <div className={'menu ' + className} ref={ref}>
      {trigger({ onClick: () => set(!open), 'aria-expanded': open })}
      {open && (
        <div
          className={'popover ' + align}
          onClick={(e) => {
            if (e.target.closest('button')) set(false)
          }}
        >
          {children}
        </div>
      )}
    </div>
  )
}
export function Option({ icon: Icon, children, active, ...props }) {
  return (
    <button type="button" className={'option' + (active ? ' active' : '')} {...props}>
      {Icon && <Icon />}
      {children}
      {active && <Check className="check" />}
    </button>
  )
}
export function Avatar({ name, size = 30 }) {
  const n = name || 'Anonymous'
  const initials = n
    .split(/\s+/)
    .slice(0, 2)
    .map((v) => v[0])
    .join('')
    .toUpperCase()
  return (
    <span
      className={'avatar palette' + (Array.from(n).reduce((s, c) => s + c.charCodeAt(0), 0) % 6)}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.385) }}
      title={n}
    >
      {initials}
    </span>
  )
}
const themeIcons = [
  LayoutDashboard,
  FileDown,
  Bell,
  Smartphone,
  ShieldCheck,
  Repeat2,
  CalendarSync,
  UsersRound,
  Rocket,
  SearchCheck,
  Wallet,
  SunMoon,
  KeyRound,
  ListChecks,
  Mail,
  CloudOff,
]
export function ThemeIcon({ theme, size = 32 }) {
  const index = Number(theme?.id?.replace(/^t/, '')) - 1
  const Icon = themeIcons[index] || Layers
  return (
    <span
      className={'themeicon palette' + (Number.isInteger(index) ? index % 6 : 0)}
      style={{ width: size, height: size }}
    >
      <Icon size={size * 0.55} />
    </span>
  )
}
export const sentimentColors = {
  Positive: '#25b692',
  Neutral: '#97a4bd',
  Negative: '#f57b76',
  Mixed: '#f4bd55',
}
export const sentimentIcons = { Positive: Smile, Neutral: Meh, Negative: Frown, Mixed: SmilePlus }
export function Sentiment({ value, mini = false }) {
  const Icon = sentimentIcons[value] || Meh
  return (
    <span className={'sentiment ' + value + (mini ? ' mini' : '')} title={value}>
      <Icon />
      {!mini && value}
    </span>
  )
}
export function Status({ value }) {
  const Icon =
    {
      New: CircleDashed,
      Exploring: CircleDot,
      Planned: CalendarClock,
      'In progress': Clock3,
      Shipped: CircleCheck,
      Closed: CircleX,
    }[value] || CircleDashed
  return (
    <span className={'status ' + value.replace(' ', '')}>
      <Icon />
      {value}
    </span>
  )
}
export function SourceIcon({ name = '', size = 21 }) {
  const source = keyText(name)
  const props = { width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': true }
  if (source.includes('slack'))
    return (
      <svg {...props}>
        {['#36c5f0', '#2eb67d', '#ecb22e', '#e01e5a'].map((color, i) => (
          <g key={color} fill={color} transform={'rotate(' + 90 * i + ' 12 12)'}>
            <rect x=".4" y="6.5" width="10.9" height="4.8" rx="2.4" />
            <path d="M11.3 5.2H8.9a2.4 2.4 0 1 1 2.4-2.4Z" />
          </g>
        ))}
      </svg>
    )
  for (const [key, logo, color] of [
    ['intercom', siIntercom, '#2278f2'],
    ['zendesk', siZendesk, '#073f42'],
    ['google sheets', siGooglesheets, '#148558'],
    ['googlesheets', siGooglesheets, '#148558'],
    ['linear', siLinear, '#585fca'],
    ['github', siGithub, '#242232'],
    ['jira', siJira, '#206be2'],
    ['google play', siGoogleplay, '#108562'],
    ['googleplay', siGoogleplay, '#108562'],
    ['app store', siAppstore, '#1789ed'],
    ['appstore', siAppstore, '#1789ed'],
    ['hubspot', siHubspot, '#f67549'],
    ['typeform', siTypeform, '#242222'],
  ]) {
    if (source.includes(key))
      return (
        <svg {...props} fill={color}>
          <path d={logo.path} />
        </svg>
      )
  }
  const Icon = source.includes('freshdesk')
    ? Headset
    : source.includes('portal')
      ? MessagesSquare
      : source.includes('survey')
        ? BarChart3
        : source.includes('email')
          ? Mail
          : source.includes('api')
            ? Code2
            : source.includes('interview')
              ? HeartHandshake
              : FileText
  return (
    <span
      className="sourceicon"
      style={{
        width: size,
        height: size,
        background: source.includes('freshdesk')
          ? '#078664'
          : source.includes('portal')
            ? '#7154df'
            : source.includes('survey')
              ? '#8d57d9'
              : '#6d77a2',
      }}
    >
      <Icon size={size * 0.73} />
    </span>
  )
}
export function Change({ current, prev, plain = false }) {
  if (!prev) return <span className="muted">{current ? 'New' : '—'}</span>
  const diff = Math.round((100 * (current - prev)) / prev)
  const Icon = diff > 0 ? ArrowUpRight : diff < 0 ? ArrowDownRight : null
  return (
    <span className={'change ' + (diff > 0 ? 'up' : diff < 0 ? 'down' : '') + (plain ? ' plain' : '')}>
      {Icon && <Icon />}
      {Math.abs(diff)}%
    </span>
  )
}
export function Header({ title, children, sub }) {
  return (
    <header className="pagehead">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      <div className="actions">{children}</div>
    </header>
  )
}
export function Panel({ title, action, children, className = '' }) {
  return (
    <section className={'panel ' + className}>
      <header className="panelhead">
        <h2>{title}</h2>
        {action}
      </header>
      {children}
    </section>
  )
}
export function MoreLink({ children = 'View all', onClick }) {
  return (
    <button type="button" className="morelink" onClick={onClick}>
      {children}
      <ArrowRight />
    </button>
  )
}
export const refs = (list) => list.map(({ id, version }) => ({ id, version }))
export const formData = (e) => Object.fromEntries(new FormData(e.currentTarget).entries())
export const memberOptions = (members) =>
  members.filter((m) => m.active).map((m) => ({ value: m.id, label: m.name }))
export const themeOptions = (themes) =>
  themes.map((t) => ({ value: t.id, label: t.title })).sort((a, b) => a.label.localeCompare(b.label))
export const tagsOf = (str) =>
  str
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean)
