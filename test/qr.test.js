import { test } from 'node:test'
import assert from 'node:assert/strict'
import jsQR from 'jsqr'
import { qrGrid } from '../shared/qr.js'
test('local QR images decode to exact customer destinations without external rendering', () => {
  for (const hash of [
    'survey/abcd-efg_123',
    'portal/wQnveQ5U1j56Q7qSZlm1gInuUnP0uZbrJn65544FTtW',
    'portal/link?updates=1',
    'portal/link?share=1',
    'portal/link?survey=1',
    'portal/link?roadmap=1',
  ]) {
    const url = 'https://feedback.example/#/' + hash
    const grid = qrGrid(url)
    const n = grid.length * 5
    const rgba = new Uint8ClampedArray(n * n * 4)
    rgba.fill(255)
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const start = (y * n + x) * 4
        if (grid[Math.floor(y / 5)][Math.floor(x / 5)]) rgba.fill(0, start, start + 3)
      }
    assert.equal(jsQR(rgba, n, n)?.data, url)
  }
  for (const hash of ['invite/key', 'portal/link?receipt=sensitive', 'themes/t1'])
    assert.throws(() => qrGrid('https://example.com/#/' + hash))
})
