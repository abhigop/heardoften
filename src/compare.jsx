import { useState } from 'react'
import { Grid2X2, ArrowUpRight, FileDown } from 'lucide-react'
import Papa from 'papaparse'
import { useApp, Btn, Select, Empty, fmt, ThemeIcon, SourceIcon } from './ui.jsx'
import { fields } from '../shared/model.js'
import { cohortMatrix, groupBys, comparedBy, measures } from '../shared/cohorts.js'
import './compare.css'

function shade(value, measure, max) {
  const alpha =
    0.11 +
    0.64 *
      Math.min(
        1,
        measure === 'NPS' ? Math.abs(value) / 100 : measure.endsWith('share') ? value / 100 : value / max,
      )
  const hue =
    measure === 'NPS'
      ? value >= 0
        ? '31 169 135'
        : '228 83 94'
      : measure.endsWith('share')
        ? '240 140 80'
        : '151 121 241'
  return { backgroundColor: 'rgb(' + hue + ' / ' + alpha + ')' }
}
export function Comparison({ items }) {
  const { go, filters, setFilters, byId } = useApp()
  const [limit, show] = useState(15)
  const [start, turn] = useState(0)
  const { tab, breakdown, across, metric, sort, ...base } = filters
  const x = comparedBy.includes(across) ? across : 'segment'
  const y = groupBys.includes(breakdown) ? breakdown : 'themeId'
  const measure = measures.includes(metric) ? metric : 'Reports'
  const { columns, rows, max, overall } = cohortMatrix(items, y, x, measure, filters.themeId)
  const page = start >= columns.length ? 0 : start
  const visible = columns.slice(page, page + 8)
  const title = (k) =>
    k === 'none'
      ? y === 'themeId'
        ? 'No theme'
        : 'Unspecified'
      : y === 'themeId'
        ? byId[k]?.title || 'Other theme'
        : k
  const label = (k) => (k === 'none' ? 'Unknown' : k)
  const update = (patch) => {
    turn(0)
    show(15)
    setFilters({ ...filters, ...patch })
  }
  const drill = (r, c) =>
    go('feedback', {
      ...base,
      days: base.days || 30,
      ...(r ? { [y]: [r] } : {}),
      ...(c ? { [x]: [c] } : {}),
      ...(measure === 'NPS' ? { ratingKind: ['NPS'] } : {}),
    })
  const ratio = measure.endsWith('share')
  const nonAdditive = ratio || measure === 'NPS'
  const format = (value) =>
    value == null ? '—' : (measure === 'NPS' && value > 0 ? '+' : '') + fmt(value) + (ratio ? '%' : '')
  const csv = () => {
    const data = rows.flatMap((r) =>
      columns.flatMap((c) => {
        const v = r.values.get(c.key)
        if (!v) return []
        return [
          {
            [fields[y]]: title(r.key),
            [fields[x]]: label(c.key),
            measure,
            value: v.value,
            observations: v.base,
          },
        ]
      }),
    )
    const url = URL.createObjectURL(
      new Blob(['\ufeff', Papa.unparse(data, { escapeFormulae: true })], { type: 'text/csv;charset=utf-8;' }),
    )
    const link = document.createElement('a')
    link.href = url
    link.download = 'heardoften-comparison.csv'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 2500)
  }
  const cell = ({ value, base: count } = {}, row, col, total = false) => {
    if (value == null || !count) return <span className="matrix-blank">—</span>
    const small = nonAdditive && count < 5
    const detail = [
      row ? title(row) : 'All',
      col ? label(col) : 'All',
      measure + ' ' + format(value),
      count + (measure === 'NPS' ? ' ratings' : ' reports'),
      small ? 'Small sample' : '',
    ]
      .filter(Boolean)
      .join(' · ')
    return (
      <button
        key={(row || '') + (col || '')}
        className="matrix-cell"
        onClick={() => drill(row, col)}
        title={detail}
        aria-description={detail}
        style={!total && !small ? shade(value, measure, max) : undefined}
      >
        <b>
          {format(value)}
          {small ? '*' : ''}
        </b>
        {nonAdditive && <span>n={fmt(count)}</span>}
      </button>
    )
  }
  return (
    <>
      <div className="comparison-controls">
        {[
          [y, 'breakdown', 'Rows', groupBys],
          [x, 'across', 'Columns', comparedBy],
          [measure, 'metric', 'Measure', measures],
        ].map(([selected, k, name, values]) => (
          <label key={k}>
            {name}
            <Select
              aria-label={name}
              value={selected}
              options={values.map((v) => ({ label: fields[v] || v, value: v }))}
              onChange={(e) => update({ [k]: e.target.value })}
            />
          </label>
        ))}
        <Btn icon={FileDown} onClick={csv} disabled={!rows.length}>
          Export comparison
        </Btn>
      </div>
      {!rows.length ? (
        <Empty title="No matching reports" icon={Grid2X2}>
          Change the filters or try another date range.
        </Empty>
      ) : (
        <section className="panel matrix-panel">
          <div className="matrix-intro">
            <div>
              <h2>
                {measure} by {fields[y].toLowerCase()} and {fields[x].toLowerCase()}
              </h2>
              <p>
                {measure === 'NPS'
                  ? 'Only 0–10 NPS ratings count. Positive scores are green and negative scores are coral.'
                  : measure === 'Customers'
                    ? 'Each identified customer counts once per cell. Totals count distinct people across groups.'
                    : ratio
                      ? (measure === 'Urgent share' ? 'High or critical urgency' : 'Negative sentiment') +
                        ' as a share of reports in each cell.'
                      : 'Darker cells contain more reports.'}{' '}
                Select a cell to see its evidence.
              </p>
            </div>
            {columns.length > 8 && (
              <div className="row">
                <Btn kind="small" disabled={!page} onClick={() => turn(page - 8)}>
                  Previous
                </Btn>
                <Btn kind="small" disabled={page + 8 >= columns.length} onClick={() => turn(page + 8)}>
                  Next
                </Btn>
              </div>
            )}
          </div>
          <div className="matrix-scroll" tabIndex={0} role="region" aria-label="Cohort comparison">
            <table style={{ minWidth: 250 + 98 * visible.length }}>
              <thead>
                <tr>
                  <th scope="col">{fields[y]}</th>
                  {visible.map((c) => (
                    <th key={c.key} scope="col">
                      {label(c.key)}
                    </th>
                  ))}
                  <th scope="col">Overall</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, limit).map((r) => (
                  <tr key={r.key}>
                    <th scope="row">
                      <button onClick={() => drill(r.key)}>
                        {y === 'themeId' && r.key !== 'none' && <ThemeIcon theme={byId[r.key]} size={26} />}
                        <span>{title(r.key)}</span>
                      </button>
                    </th>
                    {visible.map((c) => (
                      <td key={c.key}>{cell(r.values.get(c.key), r.key, c.key)}</td>
                    ))}
                    <td>{cell(r, r.key, null, true)}</td>
                  </tr>
                ))}
                <tr>
                  <th scope="row">Overall</th>
                  {visible.map((c) => (
                    <td key={c.key}>{cell(c, null, c.key, true)}</td>
                  ))}
                  <td>{cell(overall, null, null, true)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          {rows.length > limit && (
            <Btn kind="text" onClick={() => show(limit + 20)}>
              Show more groups
            </Btn>
          )}
          <p className="matrix-foot">
            {nonAdditive ? '* Fewer than five observations. Interpret small samples with caution. ' : ''}
            {y === 'themeId' ? 'One report can support several themes. ' : ''}Overall includes all matching
            reports, including groups outside the visible table.
          </p>
        </section>
      )}
    </>
  )
}
