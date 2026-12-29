import { useState } from 'react'
import {
  Bell,
  BellRing,
  Check,
  CheckCheck,
  AlarmClock,
  ChevronRight,
  CalendarDays,
  AtSign,
  ArrowUpRight,
  TrendingUp,
  Inbox,
  UsersRound,
  CircleCheck,
  MessagesSquare,
  ClipboardCheck,
  Layers,
  Handshake,
} from 'lucide-react'
import {
  Header,
  Panel,
  Btn,
  IconBtn,
  ThemeIcon,
  Avatar,
  SourceIcon,
  ErrorBox,
  Empty,
  Status,
  Select,
  useApp,
  useJob,
  ago,
  dateLabel,
  fmt,
} from './ui.jsx'
import { dayKey, owners, linked } from '../shared/model.js'
import { workQueues, risingThemes } from '../shared/work.js'
import { renewalDays, formatARR, accountIndex, accountKey } from '../shared/accounts.js'
import './work.css'

export function WatchButton({ theme }) {
  const { work, save } = useApp()
  const active = work.watches.some((w) => w.id === theme.id)
  const { busy, run, error } = useJob()
  return (
    <>
      <Btn
        kind={active ? 'tinted small' : 'small'}
        icon={active ? BellRing : Bell}
        busy={busy}
        aria-pressed={active}
        onClick={() =>
          run(() =>
            save(
              '/watches/' + theme.id,
              { active: !active },
              active ? 'Stopped following theme' : 'Following theme in My work',
            ),
          )
        }
      >
        {active ? 'Following' : 'Follow'}
      </Btn>
      {error && <ErrorBox error={error} />}
    </>
  )
}
const showPerson = (f) => f.person || f.email || f.company || 'Anonymous'
function WorkReports({ items, review = false, team }) {
  const { byId, openFeedback, members, edit, go, save, user, show } = useApp()
  const { busy, run, error } = useJob()
  const today = dayKey(Date.now())
  const update = (f, patch, message) =>
    run(() => save('/feedback/bulk', { items: [{ id: f.id, version: f.version }], patch }, message))
  const [count, set] = useState(12)
  return (
    <>
      <ErrorBox error={error} />
      {items.slice(0, count).map((f) => {
        const owner = members.find((m) => m.id === owners(f, byId))
        const shipped = byId[f.themeId]?.status === 'Shipped'
        const due = f.followUpDue
        return (
          <article key={f.id} className="workline">
            <button className="workopen" onClick={() => openFeedback(f.id)}>
              <SourceIcon name={f.source} size={23} />
              <div>
                <div className="workname">
                  <b>{showPerson(f)}</b>
                  {f.company && f.company !== showPerson(f) && <span>{f.company}</span>}
                  {!review && due && (
                    <b className={'badge-date ' + (due <= today ? 'soon' : '')}>
                      {due === today
                        ? 'Due today'
                        : (due < today ? 'Overdue · ' : 'Due ') + dateLabel(due + 'T12:00:00')}
                    </b>
                  )}
                  {shipped && !review && <b className="shipped">Shipped</b>}
                  {review && ['Critical', 'High'].includes(f.urgency) && (
                    <b className="badge-date soon">{f.urgency}</b>
                  )}
                </div>
                <p>{f.text}</p>
                <small>
                  {[
                    byId[f.themeId]?.title || f.area,
                    team ? owner?.name || 'Unassigned' : '',
                    ago(f.createdAt),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </div>
            </button>
            {edit && (
              <div className="work-actions">
                {!owner && team && (
                  <Btn
                    kind="small"
                    busy={busy}
                    onClick={() => update(f, { ownerId: user.id }, 'Assigned to you')}
                  >
                    Assign to me
                  </Btn>
                )}
                {!review && !f.viaPortal && (
                  <Btn kind="small" icon={MessagesSquare} onClick={() => show('contact', { item: f })}>
                    Follow up
                  </Btn>
                )}
                {!review && f.viaPortal && (
                  <Btn kind="small" icon={MessagesSquare} onClick={() => go('collect', { respond: f.id })}>
                    Reply
                  </Btn>
                )}
                <IconBtn
                  icon={Check}
                  disabled={busy}
                  label={(review ? 'Mark reviewed for ' : 'Mark follow-up done for ') + showPerson(f)}
                  onClick={() =>
                    update(
                      f,
                      review ? { reviewed: true } : { followUp: 'Done' },
                      review ? 'Marked reviewed' : 'Follow-up completed',
                    )
                  }
                />
              </div>
            )}
          </article>
        )
      })}
      {!items.length && (
        <Empty title={review ? 'Nothing waiting for review' : 'No open follow-ups'} icon={CircleCheck}>
          {review
            ? 'New reports will appear here as they arrive.'
            : 'Set a follow-up and due date on a report to keep track of it here.'}
        </Empty>
      )}
      {count < items.length && (
        <Btn kind="text" onClick={() => set(count + 24)}>
          Show more · {fmt(items.length - count)} left
        </Btn>
      )}
    </>
  )
}

function RenewalList({ upcoming }) {
  const { go } = useApp()
  const [limit, set] = useState(10)
  return (
    <>
      {upcoming.slice(0, limit).map(({ a, days, rows, unresolved }) => (
        <button
          className="workopen renewal-link"
          key={a.id}
          onClick={() => go('customers', { tab: 'companies', accountId: a.id })}
        >
          <Avatar name={a.name} size={35} />
          <div>
            <b>{a.name}</b>
            <p>
              {days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : 'In ' + days + ' days'} ·{' '}
              {dateLabel(a.renewal + 'T12:00:00')}
              {a.arr != null ? ' · ' + formatARR(a.arr, a.currency, true) + ' ARR' : ''}
            </p>
            <small>
              {rows.length} reports · {unresolved} open follow-ups
            </small>
          </div>
          <ChevronRight size={15} />
        </button>
      ))}
      {!upcoming.length && (
        <Empty
          icon={CalendarDays}
          title="No renewals in 30 days"
          action={
            <Btn kind="small" onClick={() => go('customers', { tab: 'companies' })}>
              View companies
            </Btn>
          }
        >
          Add renewal dates in Companies.
        </Empty>
      )}
      {upcoming.length > limit && (
        <Btn kind="text" onClick={() => set(limit + 10)}>
          Show more
        </Btn>
      )}
    </>
  )
}
function Workload() {
  const { feedback, byId, go, members } = useApp()
  const lookup = new Map(members.map((m) => [m.id, m]))
  const [limit, expand] = useState(8)
  const totals = new Map()
  const today = dayKey(new Date())
  for (const f of feedback) {
    if (f.reviewed && f.followUp !== 'Requested') continue
    const id = owners(f, byId) || 'none'
    if (!totals.has(id)) totals.set(id, { id, member: lookup.get(id), review: 0, follow: 0, late: 0 })
    const item = totals.get(id)
    if (!f.reviewed) item.review++
    if (f.followUp === 'Requested') {
      item.follow++
      if (f.followUpDue && f.followUpDue < today) item.late++
    }
  }
  const groups = [...totals.values()].sort(
    (a, b) =>
      Number(b.id === 'none') - Number(a.id === 'none') ||
      b.late - a.late ||
      b.review - a.review ||
      b.follow - a.follow,
  )
  return (
    <Panel title="Team queues" action={<UsersRound size={18} />}>
      {groups.length ? (
        <>
          <p className="worknote">Select a count to review the matching reports.</p>
          <div className="workload label">
            <span>Owner</span>
            <span>Review</span>
            <span>Follow-up</span>
          </div>
          {groups.slice(0, limit).map(({ id, member, review, follow, late }) => {
            const name = id === 'none' ? 'Unassigned' : member?.name || 'Former teammate'
            return (
              <div className="workload" key={id}>
                <div>
                  <b>{name}</b>
                  {member && (!member.active || member.role === 'viewer') && (
                    <small>Needs reassignment</small>
                  )}
                  {!!late && <small>{late} overdue</small>}
                </div>
                <button
                  disabled={!review}
                  title={name + ' · Review'}
                  onClick={() => go('feedback', { ownerId: [id], reviewed: ['Needs review'] })}
                >
                  {fmt(review)}
                  <span className="driver-access"> to review for {name}</span>
                </button>
                <button
                  disabled={!follow}
                  title={name + ' · Follow-up'}
                  onClick={() => go('feedback', { ownerId: [id], followUp: ['Requested'] })}
                >
                  {fmt(follow)}
                  <span className="driver-access"> follow-ups for {name}</span>
                </button>
              </div>
            )
          })}
          {groups.length > limit && (
            <Btn kind="text" onClick={() => expand(limit + 12)}>
              More owners
            </Btn>
          )}
        </>
      ) : (
        <p className="worknote">No reviews or follow-ups outstanding.</p>
      )}
    </Panel>
  )
}
export function MyWork() {
  const app = useApp()
  const {
    user,
    feedback,
    themes,
    accounts,
    byId,
    go,
    save,
    edit,
    filters,
    setFilters,
    openTheme,
    openFeedback,
  } = app
  const team = filters.scope === 'team'
  const { review, follow, owned, overdue, mentions, watching, alerts } = workQueues(app, team)
  const spikes = risingThemes(feedback, themes)
  const index = accountIndex(accounts)
  const reportGroups = new Map()
  for (const f of feedback) {
    const a = index.get(accountKey(f.company))
    if (a) {
      if (!reportGroups.has(a.id)) reportGroups.set(a.id, [])
      reportGroups.get(a.id).push(f)
    }
  }
  const upcoming = accounts
    .flatMap((a) => {
      const days = renewalDays(a.renewal)
      if (days === null || days < 0 || days > 30 || (!team && a.ownerId !== user.id)) return []
      const rows = reportGroups.get(a.id) || []
      return [{ a, days, rows, unresolved: rows.filter((f) => f.followUp === 'Requested').length }]
    })
    .sort((a, b) => a.days - b.days)
  const { error, run, busy } = useJob()
  const tabs = [
    ['follow', 'Follow-ups', follow.length, AlarmClock],
    ['review', 'Needs review', review.length, ClipboardCheck],
    ['themes', 'Active themes', owned.length, Layers],
    ['watching', 'Following', watching.length + alerts.length, Bell],
    ['mentions', 'Mentions', mentions.length, AtSign],
  ]
  const selected =
    tabs.find((a) => a[0] === filters.tab) ||
    (mentions.length ? tabs[4] : follow.length ? tabs[0] : review.length ? tabs[1] : tabs[2])
  const tab = selected[0]
  const switchTab = (tab) => setFilters({ ...filters, tab })
  const openMention = (m) => (byId[m.subject] ? openTheme(m.subject) : openFeedback(m.subject))
  const read = (m) => run(() => save('/mentions/' + m.n + '/read', {}, 'Marked read'))
  const lookup = new Map()
  for (const f of feedback)
    for (const id of [f.themeId, ...(f.otherThemes || [])]) if (id) lookup.set(id, (lookup.get(id) || 0) + 1)
  const updateCount = watching.filter((w) => w.unread).length + alerts.filter((v) => v.incoming.length).length
  return (
    <>
      <Header title="My work" sub="Assignments, customer commitments and updates">
        <Select
          aria-label="Assignment scope"
          value={team ? 'team' : 'mine'}
          options={[
            { value: 'mine', label: 'Assigned to me' },
            { value: 'team', label: 'Entire team' },
          ]}
          onChange={(e) => setFilters({ ...filters, scope: e.target.value })}
        />
        <Btn
          kind="primary"
          icon={Inbox}
          onClick={() => go('feedback', { ...(team ? {} : { ownerId: ['me'] }), reviewed: ['Needs review'] })}
        >
          Open review queue
        </Btn>
      </Header>
      <div className="work-summary">
        {[
          [overdue.length, 'Overdue follow-ups', 'follow', AlarmClock],
          [review.length, 'Reports to review', 'review', Inbox],
          [updateCount, 'Following updates', 'watching', BellRing],
          [mentions.length, 'Unread mentions', 'mentions', AtSign],
        ].map(([count, label, to, Icon]) => (
          <button key={label} onClick={() => switchTab(to)}>
            <Icon />
            <div>
              <b>{fmt(count)}</b>
              <span>{label}</span>
            </div>
          </button>
        ))}
      </div>
      <div className="workgrid">
        <section className="work-main">
          <div className="tabs worktabs">
            {tabs.map(([key, label, count]) => (
              <button key={key} className={tab === key ? 'active' : ''} onClick={() => switchTab(key)}>
                {label} <small>{count}</small>
              </button>
            ))}
          </div>
          <ErrorBox error={error} />
          {['following', 'watching', 'mentions'].includes(tab) && team && (
            <p className="worknote">Following and mentions are personal to your account.</p>
          )}
          {['review', 'follow'].includes(tab) && (
            <WorkReports
              key={tab + team}
              items={tab === 'review' ? review : follow}
              team={team}
              review={tab === 'review'}
            />
          )}
          {tab === 'themes' && (
            <>
              {owned.map((t) => (
                <button className="workopen work-single" key={t.id} onClick={() => openTheme(t.id)}>
                  <ThemeIcon theme={t} />
                  <div>
                    <b>{t.title}</b>
                    <p>
                      {t.area} · {lookup.get(t.id) || 0} reports · {t.priority} priority
                    </p>
                  </div>
                  <Status value={t.status} />
                </button>
              ))}
              {!owned.length && (
                <Empty
                  title="No active assignments"
                  icon={Layers}
                  action={<Btn onClick={() => go('themes')}>Browse themes</Btn>}
                />
              )}
            </>
          )}
          {tab === 'watching' && (
            <>
              {alerts.map((v) => (
                <article key={v.id} className="workline">
                  <button className="workopen" onClick={() => go('feedback', { ...v.filters, view: v.id })}>
                    <span className="viewdot" style={{ background: v.color }} />
                    <div>
                      <b>{v.name}</b>
                      <p>
                        {v.incoming.length
                          ? v.incoming.length +
                            ' new matching ' +
                            (v.incoming.length === 1 ? 'report' : 'reports')
                          : 'No new matches'}
                      </p>
                      {!!v.incoming.length && <small>{v.incoming[0].text}</small>}
                    </div>
                  </button>
                  {!!v.incoming.length && (
                    <Btn
                      kind="small"
                      busy={busy}
                      onClick={() =>
                        run(() =>
                          save(
                            '/views/' + v.id + '/alerts',
                            { active: true, through: app.revision },
                            'Marked seen',
                          ),
                        )
                      }
                    >
                      Mark seen
                    </Btn>
                  )}
                </article>
              ))}
              {watching.map(({ theme: t, incoming, changed, notes, unread }) => (
                <article key={t.id} className="workline">
                  <button className="workopen" onClick={() => openTheme(t.id)}>
                    <ThemeIcon theme={t} />
                    <div>
                      <b>{t.title}</b>
                      <p>
                        {unread
                          ? [
                              incoming.length ? incoming.length + ' new reports' : '',
                              changed ? 'Theme updated' : '',
                              notes ? notes + ' new notes' : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')
                          : 'Up to date'}
                      </p>
                      {incoming.length > 0 && <small>{incoming[0].text}</small>}
                    </div>
                  </button>
                  <div className="work-actions">
                    {unread && (
                      <IconBtn
                        icon={CheckCheck}
                        disabled={busy}
                        label={'Mark updates read for ' + t.title}
                        onClick={() => run(() => save('/watches/' + t.id, { active: true }, 'Marked read'))}
                      />
                    )}
                    <WatchButton theme={t} />
                  </div>
                </article>
              ))}
              {!watching.length && !alerts.length && (
                <Empty
                  icon={Bell}
                  title="Follow a theme to track new reports"
                  action={<Btn onClick={() => go('themes')}>Browse themes</Btn>}
                >
                  Follow from a theme’s detail panel or track a saved feedback view. Updates stay in Heard Often.
                </Empty>
              )}
            </>
          )}
          {tab === 'mentions' && (
            <>
              {mentions.map((m) => (
                <article className="workline" key={m.n}>
                  <button className="workopen" onClick={() => openMention(m)}>
                    <Avatar name={m.actor} />
                    <div>
                      <b>{m.actor}</b>
                      <p>{m.detail}</p>
                      <small>
                        {byId[m.subject]?.title || 'Feedback'} · {ago(m.at)}
                      </small>
                    </div>
                  </button>
                  <IconBtn
                    icon={CheckCheck}
                    disabled={busy}
                    label={'Mark mention from ' + m.actor + ' read'}
                    onClick={() => read(m)}
                  />
                </article>
              ))}
              {!mentions.length && (
                <Empty icon={AtSign} title="No unread mentions">
                  People can notify you from the internal notes on feedback and themes.
                </Empty>
              )}
            </>
          )}
        </section>
        <aside className="work-aside">
          {team && <Workload />}
          <Panel title="Renewals in 30 days" action={<Handshake size={18} />}>
            <RenewalList upcoming={upcoming} />
          </Panel>
          <Panel title="Rising this week" action={<TrendingUp size={18} />}>
            <p className="worknote">Across the workspace, compared with the previous seven full days.</p>
            {spikes.slice(0, 5).map(({ theme, current, previous, increase, voices }) => (
              <button className="workopen renewal-link" key={theme.id} onClick={() => openTheme(theme.id)}>
                <div>
                  <b>{theme.title}</b>
                  <p>
                    {previous.length} → {current.length} reports · {voices} customers
                  </p>
                </div>
                <strong>+{increase}</strong>
              </button>
            ))}
            {!spikes.length && (
              <p className="worknote">
                No theme grew by 40% and three reports with at least two identified customers.
              </p>
            )}
          </Panel>
        </aside>
      </div>
    </>
  )
}
