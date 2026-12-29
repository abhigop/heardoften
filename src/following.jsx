import { useEffect, useState } from 'react'
import { Bell, BellRing, ArrowUpRight, Download } from 'lucide-react'
import './following.css'

// The local list holds public idea IDs and the timestamp of the last update read.
// No receipt, customer identity or text is retained here.
const stamp = (idea) => idea.updates[0]?.at || idea.createdAt
function read(key) {
  try {
    const entries = JSON.parse(localStorage.getItem(key) || '[]')
    return new Map(
      entries.filter((e) => Array.isArray(e) && e.length === 2 && e.every((v) => typeof v === 'string')),
    )
  } catch {
    return new Map()
  }
}
export function useFollowing(token, ideas, open) {
  const key = 'sonora-follow:' + token
  const [seen, set] = useState(() => read(key))
  const [temporary, temporaryOnly] = useState(false)
  const active = ideas.find((i) => i.id === open)
  const isFollowing = (id) => seen.has(id)
  const unread = (idea) => isFollowing(idea.id) && stamp(idea) > seen.get(idea.id)
  const list = ideas
    .filter((i) => isFollowing(i.id))
    .sort((a, b) => Number(unread(b)) - Number(unread(a)) || stamp(b).localeCompare(stamp(a)))
  function change(idea, follow) {
    const next = new Map(temporary ? seen : read(key))
    if (follow) next.set(idea.id, stamp(idea))
    else next.delete(idea.id)
    try {
      localStorage.setItem(key, JSON.stringify([...next]))
      temporaryOnly(false)
    } catch {
      temporaryOnly(true)
    }
    set(next)
  }
  useEffect(() => {
    if (active && unread(active)) change(active, true)
  }, [active?.id, active?.updates[0]?.at])
  useEffect(() => {
    const sync = (e) => {
      if (e.key === key || e.key === null) set(read(key))
    }
    addEventListener('storage', sync)
    return () => removeEventListener('storage', sync)
  }, [key])
  return { list, temporary, unread, isFollowing, toggle: (idea) => change(idea, !isFollowing(idea.id)) }
}
export function FollowIdea({ idea, watch }) {
  const followed = watch.isFollowing(idea.id)
  return (
    <div className="vp-follow-toggle">
      <button type="button" className="vp-btn" aria-pressed={followed} onClick={() => watch.toggle(idea)}>
        {followed ? <BellRing /> : <Bell />}
        {followed ? 'Following' : 'Follow idea'}
      </button>
      <small>
        {watch.temporary
          ? 'Browser storage unavailable. This list lasts for this tab only.'
          : followed
            ? 'Check the board on this browser to see new updates. No emails.'
            : 'See changes on this browser without voting or giving an email.'}
      </small>
    </div>
  )
}
export function Following({ watch, link }) {
  const { list, unread } = watch
  if (!list.length) return null
  const count = list.filter(unread).length
  return (
    <details className="vp-following" key={count} open={count > 0}>
      <summary>
        <BellRing size={17} />
        Following on this browser ({list.length}){count > 0 && <b>{count} new</b>}
      </summary>
      {list.map((i) => (
        <a key={i.id} href={link(i.id)}>
          <div>
            <strong>{i.title}</strong>
            <small>{i.stage}</small>
          </div>
          {unread(i) && <b>New update</b>}
          <ArrowUpRight size={17} />
        </a>
      ))}
    </details>
  )
}
export function DownloadReceipt({ url }) {
  function save() {
    const value =
      'Your private feedback receipt\r\n\r\nOpen this link to check for replies or send a message. Anyone with this file can access your private conversation. Keep it safe.\r\n\r\n' +
      url +
      '\r\n'
    const file = URL.createObjectURL(new Blob([value], { type: 'text/plain;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = file
    a.download = 'private-feedback-link.txt'
    a.click()
    setTimeout(() => URL.revokeObjectURL(file), 5000)
  }
  return (
    <button type="button" className="vp-btn" onClick={save}>
      <Download />
      Download private link
    </button>
  )
}
