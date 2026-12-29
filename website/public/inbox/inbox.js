const byId = (id) => document.getElementById(id)
const channels = { website: 'Website', github: 'GitHub', whatsapp: 'WhatsApp', email: 'Email' }
const statuses = { new: 'New', reviewing: 'Reviewing', planned: 'Planned', closed: 'Closed', spam: 'Spam' }
const types = { idea: 'Idea', bug: 'Bug', praise: 'Praise', other: 'Other' }
const categories = { idea: 'Feature request', bug: 'Bug', praise: 'Praise', other: 'Other' }
const narrow = matchMedia('(max-width: 860px)')
const workspace = byId('workspace')
const dialog = byId('download-dialog')
const query = byId('query')
const statusFilter = byId('filter-status')
const typeFilter = byId('filter-type')
const status = byId('status')
const reports = byId('reports')
let session = null
let selected = null
let channel = ''
let visible = []
let downloads = []

function el(tag, text, className) {
  const element = document.createElement(tag)
  if (text != null) element.textContent = text
  if (className) element.className = className
  return element
}

function icon(key) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const use = document.createElementNS(svg.namespaceURI, 'use')
  use.setAttribute('href', key === 'github' ? '/assets/icons.svg#github' : '#' + key)
  svg.setAttribute('aria-hidden', 'true')
  svg.dataset.channel = key
  svg.append(use)
  return svg
}

function note(message = '') {
  byId('notice').textContent = message
}

function clearFilters() {
  channel = query.value = statusFilter.value = typeFilter.value = ''
}

function lock(message = '') {
  session?.abort.abort()
  session = null
  selected = null
  visible = []
  dialog.close()
  clearDownloads()
  byId('export-count').textContent = ''
  byId('include-contacts').checked = false
  workspace.hidden = byId('logout').hidden = true
  workspace.classList.remove('reading')
  byId('gate').hidden = false
  byId('token').value = ''
  byId('login-error').textContent = message
  byId('unlock').disabled = false
  clearFilters()
  for (const key of ['reports', 'reader', 'channels', 'channel-note', 'totals', 'notice', 'problem', 'update-error', 'empty-title', 'empty-text'])
    byId(key).replaceChildren()
  byId('token').focus({ preventScroll: true })
}

// Only same-origin inbox requests receive the token. Never follow a redirect with credentials.
async function request(active, path, payload) {
  const url = new URL('/api/inbox' + path, location.origin)
  const result = await fetch(url, {
    method: payload ? 'PATCH' : 'GET',
    headers: {
      Authorization: 'Bearer ' + active.token,
      ...(payload ? { 'Content-Type': 'application/json' } : {}),
    },
    body: payload ? JSON.stringify(payload) : undefined,
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.any([active.abort.signal, AbortSignal.timeout(20000)]),
  })
  if (session !== active) throw new Error('Session ended')
  if (result.status === 401 || result.status === 403) {
    lock('Access denied. Check your owner token and try again.')
    throw new Error('Access denied')
  }
  if (result.status === 429) throw new Error('rate')
  if (!result.ok) throw new Error('Request failed')
  return result.json()
}

function time(date, full = false) {
  const value = new Date(date)
  if (isNaN(+value)) return el('span', 'Unknown date')
  const long = value.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
  const short = value.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
  const t = el('time', full ? long : short)
  t.dateTime = value.toISOString()
  t.title = long
  return t
}

function nameOf(item) {
  return item.author || item.contact || 'Anonymous'
}

function channelLabel(item) {
  return item.channel === 'website' && item.source === 'demo' ? 'Web demo' : channels[item.channel]
}

function githubUrl(item) {
  if (item.channel !== 'github' || !item.url) return ''
  try {
    const url = new URL(item.url)
    if (url.origin === 'https://github.com' && !url.username && !url.password &&
        /^\/abhigop\/heardoften\/issues\/[0-9]+\/?$/i.test(url.pathname)) {
      if (!/^#issuecomment-\d+$/.test(url.hash)) url.hash = ''
      url.search = ''
      return url.href
    }
  } catch {}
  return ''
}

function row(item) {
  const li = el('li')
  const button = el('button', null, 'row')
  button.dataset.id = item.id
  if (item === selected) button.setAttribute('aria-current', 'true')
  const meta = el('span', null, 'meta')
  const sender = el('span', null, 'sender')
  const name = el('b', nameOf(item))
  name.dir = 'auto'
  sender.append(icon(item.channel), name)
  meta.append(sender, time(item.createdAt))
  const sub = el('span', null, 'sub')
  const state = el('span', statuses[item.status], 'state')
  state.dataset.status = item.status
  sub.append(el('span', channelLabel(item)), el('span', '·'), el('span', types[item.type]), state)
  const excerpt = el('span', item.message.slice(0, 200), 'excerpt')
  excerpt.dir = 'auto'
  button.append(meta, excerpt, sub)
  button.addEventListener('click', () => {
    reports.querySelector('[aria-current]')?.removeAttribute('aria-current')
    button.setAttribute('aria-current', 'true')
    selected = item
    note()
    renderDetail()
    if (narrow.matches) {
      workspace.classList.add('reading')
      byId('back').focus()
      workspace.scrollIntoView()
    } else byId('reader').querySelector('h2').focus({ preventScroll: true })
  })
  li.append(button)
  return li
}

function renderDetail() {
  const reader = byId('reader')
  const item = selected
  reader.replaceChildren()
  byId('detail').hidden = !item
  byId('update-error').textContent = ''
  if (!item) {
    workspace.classList.remove('reading')
    return
  }
  const origin = el('div', null, 'origin')
  origin.append(icon(item.channel), channelLabel(item), el('span', item.reference))
  const title = el('h2', nameOf(item))
  title.tabIndex = -1
  title.dir = 'auto'
  const text = el('p', item.message, 'message')
  text.dir = 'auto'
  const info = el('dl')
  function field(label, value) {
    const dd = el('dd')
    dd.append(value)
    info.append(el('dt', label), dd)
  }
  field('Received', time(item.createdAt, true))
  field('Type', types[item.type])
  if (item.author || !item.contact) field('Contact', item.contact || 'Not provided')
  const url = githubUrl(item)
  if (url) {
    const link = el('a', 'Open issue ')
    link.href = url
    link.rel = 'noopener noreferrer'
    link.target = '_blank'
    link.append(icon('external'))
    field('Source', link)
  }
  reader.append(origin, title, text, info)
  status.value = item.status
  setBusy()
}

function setBusy() {
  const busy = session.loading || session.updating
  byId('more').disabled = byId('refresh').disabled = !!busy
  byId('export').disabled = !!busy || !visible.length
  byId('save').disabled = !!busy || !selected || status.value === selected.status
  status.disabled = !!busy
}

function renderChannels() {
  const container = byId('channels')
  container.replaceChildren()
  for (const [key, label] of Object.entries({ all: 'All', ...channels })) {
    const button = el('button')
    button.dataset.key = key === 'all' ? '' : key
    button.append(icon(key), label)
    if (key !== 'all') {
      const connected = session.connected?.[key]
      const chatOnly = key === 'whatsapp' && !connected && session.connected?.whatsappChat
      const linked = key === 'whatsapp' && connected && session.connected?.whatsappLinked
      const state = chatOnly ? 'Chat link only' : linked ? 'Linked' : connected ? 'On' : connected === false ? 'Off' : 'Unknown'
      const tag = el('span', state, 'connection' + (connected ? ' on' : ''))
      tag.title = chatOnly ? 'Messages stay in WhatsApp until you connect the inbox' :
        connected ? 'Set up' : connected === false ? 'Not connected' : 'Connection status unavailable'
      button.append(tag)
    }
    button.addEventListener('click', () => {
      channel = button.dataset.key
      render()
    })
    container.append(button)
  }
}

function count(n) { return n + (n === 1 ? ' report' : ' reports') }

function render() {
  note()
  byId('problem').textContent = ''
  const term = query.value.trim().toLowerCase()
  const filtering = !!(term || channel || statusFilter.value || typeFilter.value)
  for (const button of byId('channels').children)
    button.setAttribute('aria-pressed', String(channel === button.dataset.key))
  byId('channel-note').textContent = session.connected?.[channel] !== false ? '' :
    channel === 'whatsapp' && session.connected.whatsappChat
      ? 'The chat link opens WhatsApp. New messages stay there until you connect WhatsApp to this inbox.'
      : channels[channel] + ' is disconnected. Only previously collected reports are available.'
  const all = [...session.items.values()]
  visible = all.filter(item =>
    (!channel || channel === item.channel) &&
    (!statusFilter.value || statusFilter.value === item.status) &&
    (!typeFilter.value || typeFilter.value === item.type) &&
    (!term || [item.author, item.contact, item.message, item.reference, item.source, channels[item.channel]]
      .some(value => value?.toLowerCase().includes(term))))
  const hasMore = !!session.cursor
  const amount = filtering ? visible.length + ' of ' + count(all.length) : count(all.length)
  byId('totals').textContent = amount + (hasMore ? ' loaded · More available' : '')
  byId('clear').hidden = !filtering
  byId('more').hidden = !hasMore
  if (!visible.includes(selected)) selected = visible[0] || null
  byId('empty').hidden = !!visible.length
  byId('index').hidden = !visible.length && !hasMore
  if (!visible.length) {
    const empty = !all.length && !filtering
    byId('empty-title').textContent = empty ? 'Your inbox is ready' : 'No matching reports'
    byId('empty-text').textContent = empty
      ? 'Share your website’s feedback form with a customer. When they send a report, refresh this page to read it.'
      : hasMore ? 'Try different filters or load more reports.' : 'Try another search or clear the filters.'
    byId('form-link').hidden = !empty
  }
  reports.replaceChildren(...visible.map(row))
  renderDetail()
  setBusy()
}

async function load(mode) {
  const active = session
  if (!active || active.loading || active.updating) return
  const append = mode === 'more'
  active.loading = true
  byId('unlock').disabled = true
  setBusy()
  note(append ? 'Loading more reports…' : 'Refreshing reports…')
  byId('problem').textContent = ''
  try {
    const params = new URLSearchParams({ limit: '100' })
    if (append) params.set('cursor', active.cursor)
    const [result, connected] = await Promise.all([
      request(active, '?' + params),
      append ? active.connected : request(active, '/channels').catch(() => null),
    ])
    if (active !== session) return
    const items = append ? new Map(active.items) : new Map()
    for (const item of result.items) {
      if (!/^[A-Za-z0-9_-]{1,200}$/.test(item.id) || !Object.hasOwn(channels, item.channel) ||
          !Object.hasOwn(statuses, item.status) || !Object.hasOwn(types, item.type) ||
          typeof item.message !== 'string') throw new Error('Invalid inbox response')
      items.set(item.id, item)
    }
    active.items = items
    active.connected = connected
    active.cursor = result.nextCursor
    if (selected) selected = items.get(selected.id)
    byId('gate').hidden = true
    workspace.hidden = byId('logout').hidden = false
    renderChannels()
    render()
    if (mode === 'login') byId('title').focus()
    if (mode === 'refresh') note('Inbox refreshed.')
    if (append) note(count(result.items.length) + ' loaded.')
  } catch (error) {
    if (active !== session) return
    const message = error.message === 'rate' ? 'Too many requests. Wait a moment and try again.' :
      'Couldn’t load the inbox. Check the connection and try again.'
    if (mode === 'login') lock(message)
    else {
      note()
      byId('problem').textContent = message
    }
  } finally {
    if (session === active) {
      active.loading = false
      setBusy()
    }
  }
}

byId('login').addEventListener('submit', event => {
  event.preventDefault()
  const token = byId('token').value.trim()
  if (!token || session) return
  byId('token').value = ''
  byId('login-error').textContent = ''
  session = { token, abort: new AbortController(), items: new Map() }
  load('login')
})

byId('triage').addEventListener('submit', async event => {
  event.preventDefault()
  const active = session
  const item = selected
  const next = status.value
  if (!active || active.loading || active.updating || !item || item.status === next || !Object.hasOwn(statuses, next)) return
  byId('update-error').textContent = ''
  active.updating = true
  setBusy()
  try {
    const result = await request(active, '/' + encodeURIComponent(item.id), { status: next })
    if (active !== session) return
    if (!result.ok) throw new Error('Status was not saved')
    item.status = next
    const moved = item === selected && statusFilter.value && statusFilter.value !== next
    if (moved) workspace.classList.remove('reading')
    render()
    note(item.reference + ' marked ' + statuses[next] + '.')
    if (moved) statusFilter.focus()
  } catch {
    if (session !== active) return
    const errorBox = selected === item ? 'update-error' : 'problem'
    byId(errorBox).textContent = 'Couldn’t confirm the status of ' + item.reference + '. Refresh to check it.'
  } finally {
    if (active === session) {
      active.updating = false
      setBusy()
    }
  }
})

function csvCell(value) {
  const text = String(value || '').replace(/\0/g, '')
  const risky = /^[\s\p{Cf}\p{Cc}]*[=+\-@＝＋－＠]|^[\t\r\n]/u.test(text)
  return '"' + (risky ? "'" : '') + text.replaceAll('"', '""') + '"'
}

function csvLine(fields) { return fields.map(csvCell).join(',') + '\r\n' }

function clearDownloads() {
  for (const url of downloads) URL.revokeObjectURL(url)
  downloads = []
  byId('files').replaceChildren()
}

function makeFiles() {
  clearDownloads()
  const contacts = byId('include-contacts').checked
  const heading = '\ufeff' + csvLine(['text', 'externalId', 'source', 'createdAt', 'category', 'url', 'tags',
    ...(contacts ? ['person', 'email', 'contact'] : [])])
  const files = []
  const encoder = new TextEncoder()
  let lines = [heading]
  let size = encoder.encode(heading).length
  for (const item of visible) {
    const contact = contacts ? item.contact || '' : ''
    const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) ? contact : ''
    const line = csvLine([
      item.message, 'heardoften-' + item.id, channelLabel(item), item.createdAt, categories[item.type],
      githubUrl(item), 'inbox-' + item.status + ', ' + item.reference,
      ...(contacts ? [item.author || (!email ? contact : ''), email, contact] : []),
    ])
    const bytes = encoder.encode(line).length
    if (lines.length > 500 || size + bytes > 2900000) {
      files.push(lines)
      lines = [heading]
      size = encoder.encode(heading).length
    }
    lines.push(line)
    size += bytes
  }
  if (lines.length > 1) files.push(lines)
  for (const [i, part] of files.entries()) {
    const url = URL.createObjectURL(new Blob(part, { type: 'text/csv;charset=utf-8' }))
    downloads.push(url)
    const label = files.length > 1 ? 'Download part ' + (i + 1) + ' of ' + files.length : 'Download CSV'
    const link = el('a', label + ' (' + count(part.length - 1) + ')', 'primary button')
    link.download = 'heard-often-' + new Date().toISOString().slice(0, 10) + '-' + (i + 1) + '.csv'
    link.href = url
    byId('files').append(link)
  }
}

byId('export').addEventListener('click', () => {
  byId('export-count').textContent = count(visible.length) + (visible.length === 1 ? ' matches' : ' match') + ' the current filters.' +
    (session.cursor ? ' Only loaded reports are included. Load more before exporting for a wider search.' : '')
  byId('include-contacts').checked = false
  makeFiles()
  dialog.showModal()
})
byId('include-contacts').addEventListener('change', makeFiles)
byId('dismiss').addEventListener('click', () => dialog.close())
dialog.addEventListener('close', clearDownloads)
byId('logout').addEventListener('click', () => lock())
byId('refresh').addEventListener('click', () => load('refresh'))
byId('more').addEventListener('click', () => load('more'))
byId('clear').addEventListener('click', () => { clearFilters(); render() })
byId('back').addEventListener('click', () => {
  workspace.classList.remove('reading')
  reports.querySelector('[aria-current]')?.focus()
})
for (const [key, label] of Object.entries(statuses)) {
  statusFilter.add(new Option(label, key))
  status.add(new Option(label, key))
}
for (const [key, label] of Object.entries(types)) typeFilter.add(new Option(label, key))
query.addEventListener('input', render)
statusFilter.addEventListener('change', render)
typeFilter.addEventListener('change', render)
status.addEventListener('change', setBusy)
window.addEventListener('pagehide', () => lock())
byId('unlock').disabled = false
