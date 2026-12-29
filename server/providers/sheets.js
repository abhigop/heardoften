import { ConnectorError, badResponse, request } from './transport.js'
import { googleSheetsHeaders } from './service-accounts.js'
import { feedback } from '../../shared/record.js'
import { parseColumns } from '../../shared/sheets.js'
import { scales } from '../../shared/ratings.js'

const issue = (message) => {
  throw new ConnectorError('invalid_record', message)
}
const pageSize = 100
const columnNumber = (name) => [...name].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0)
export async function googlesheets(config, cursor, fetch, now) {
  const headers = await googleSheetsHeaders(fetch, config.token, now)
  const base = 'https://sheets.googleapis.com/v4/spreadsheets/' + config.spreadsheetId
  const url = new URL(base)
  url.searchParams.set('fields', 'sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)))')
  const { data } = await request(fetch, url, { headers })
  if (!Array.isArray(data?.sheets)) badResponse()
  const tab = data.sheets.find((s) => s?.properties?.title === config.tab)?.properties
  if (!tab) issue('Check the tab name and share the spreadsheet with the service account as a viewer.')
  const { rowCount, columnCount } = tab.gridProperties || {}
  if (
    !Number.isSafeInteger(tab.sheetId) ||
    !Number.isSafeInteger(rowCount) ||
    !Number.isSafeInteger(columnCount)
  )
    badResponse()
  if (cursor.tabId !== undefined && cursor.tabId !== tab.sheetId)
    issue('This tab was replaced. Check the sheet before connecting a new source.')
  const fields = Object.entries(parseColumns(config.columns))
  if (fields.some(([, v]) => columnNumber(v) > columnCount))
    issue('A mapped column is outside the sheet. Check the column letters.')
  const first = cursor.next ?? 2
  const end = Math.min(rowCount, first + pageSize - 1)
  const next = (row) => ({ next: row, tabId: tab.sheetId })
  if (first > rowCount + 1)
    issue('The sheet is shorter than the saved position. Restore the original append-only rows.')
  if (first > end) return { items: [], cursor: next(first), hasMore: false }
  const input = new URL(base + '/values:batchGet')
  input.searchParams.set('majorDimension', 'ROWS')
  input.searchParams.set('valueRenderOption', 'FORMATTED_VALUE')
  const name = "'" + config.tab.replaceAll("'", "''") + "'!"
  for (const [, col] of fields) input.searchParams.append('ranges', name + col + first + ':' + col + end)
  const { data: result } = await request(fetch, input, { headers })
  const ranges = result?.valueRanges
  if (
    result?.spreadsheetId !== config.spreadsheetId ||
    !Array.isArray(ranges) ||
    ranges.length !== fields.length
  )
    badResponse()
  const columns = ranges.map((r) => {
    if (!r || typeof r.range !== 'string' || r.majorDimension !== 'ROWS') badResponse()
    const rows = r.values ?? []
    if (!Array.isArray(rows) || rows.length > end - first + 1) badResponse()
    return rows.map((cells) => {
      if (!Array.isArray(cells) || cells.length > 1 || (cells.length && typeof cells[0] !== 'string'))
        badResponse()
      return cells[0]?.trim() || ''
    })
  })
  const items = [],
    seen = new Set()
  let position = first
  const size = Math.max(...columns.map((c) => c.length))
  for (let i = 0; i < size; i++) {
    const row = first + i
    const raw = Object.fromEntries(fields.map(([key], j) => [key, columns[j][i]]).filter(([, v]) => v))
    if (!Object.keys(raw).length) continue
    if (Object.values(raw).some((v) => /^#(?:REF!|N\/A|VALUE!|DIV\/0!|NAME\?|NUM!|NULL!|ERROR!)$/.test(v)))
      issue('Check a formula in row ' + row + ' before syncing.')
    if (raw.score) {
      if (!/^\d{1,3}(?:\.\d+)?$/.test(raw.score) || Number(raw.score) < (config.ratingKind === 'NPS' ? 0 : 1))
        issue('Enter a numeric rating in row ' + row + '.')
      raw.rating = { kind: config.ratingKind, max: scales[config.ratingKind], value: Number(raw.score) }
    }
    if (raw.tags)
      raw.tags = raw.tags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
    try {
      const f = feedback(raw, true)
      if (f.createdAt && Date.parse(f.createdAt) > now * 1000 + 300000)
        issue('The report date is in the future.')
      if (seen.has(f.externalId)) issue('Use a distinct ID for each submission.')
      seen.add(f.externalId)
      items.push(f)
    } catch (e) {
      if (e instanceof ConnectorError) issue('Row ' + row + ' · ' + e.publicMessage)
      throw e
    }
    position = row + 1
  }
  return { items, cursor: next(position), hasMore: position > end && rowCount > end }
}
