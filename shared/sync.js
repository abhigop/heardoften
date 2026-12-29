const tables = ['feedback', 'themes', 'accounts']
export async function readChanges(request, since, user, current, progress) {
  let cursor = since,
    first = true
  const collected = Object.fromEntries(tables.map((t) => [t, new Map()]))
  while (current()) {
    const data = await request('/workspace?since=' + cursor + '&take=750')
    if (!current()) return null
    if (data.user.id !== user.id || data.user.role !== user.role) return { reauth: true }
    if (first || data.since === 0) {
      since = data.since
      for (const t of tables) collected[t].clear()
    }
    first = false
    for (const t of tables) for (const row of data[t] || []) collected[t].set(row.id, row)
    if (!data.more) {
      const batches = Object.fromEntries(tables.map((t) => [t, [...collected[t].values()]]))
      return { ...data, ...batches, since }
    }
    if (data.version <= data.since)
      throw Error('The server returned an invalid update cursor. Please reload.')
    cursor = data.version
    progress(collected.feedback.size)
  }
  return null
}
