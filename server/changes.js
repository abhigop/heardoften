// Keep each sync response bounded. Filtering by a single increasing version
// lets a client fetch changes that arrived while an earlier page was in flight.
export function changeFeed(db) {
  db.exec('CREATE INDEX IF NOT EXISTS change_feed ON records(space,version)')
  const page = db.prepare(
    `SELECT kind, data, version FROM records WHERE space=? AND version>? AND kind IN ('feedback','theme','account') ORDER BY version LIMIT ?`,
  )
  return (space, since, version, size) => {
    const out = { version, since, feedback: [], themes: [], accounts: [], more: false }
    let count = 0,
      bytes = 0,
      last = since
    for (const row of page.iterate(space, since, size + 1)) {
      const length = Buffer.byteLength(row.data)
      if (count >= size || (bytes + length > 1024 * 1024 && count > 0)) {
        out.more = true
        out.version = last
        break
      }
      count++
      bytes += length
      last = row.version
      out[row.kind === 'theme' ? 'themes' : row.kind === 'account' ? 'accounts' : 'feedback'].push(
        JSON.parse(row.data),
      )
    }
    return out
  }
}
