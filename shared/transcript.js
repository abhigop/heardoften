// This module runs in the browser. Only the selected rows go to the import API.
export const transcriptLimits = { bytes: 1_000_000, speakers: 80, quotes: 4000, batch: 500, text: 20000 }

const encoder = new TextEncoder()
const timestamp = String.raw`(?:\d{1,3}:)?\d{1,3}:[0-5]\d(?:[.,]\d{1,3})?`
const cue = new RegExp('^(' + timestamp + ')\\s*-->\\s*(' + timestamp + ')(?:\\s+.*)?$')
const timePrefix = new RegExp(
  '^[\\[(]?(' + timestamp + ')(?:\\s*[–—-]\\s*' + timestamp + ')?(?:\\]|\\)|(?=[\\s:–—-]|$))\\s*[:–—-]?\\s*',
)
const afterName = new RegExp(
  '^([^:：]{1,80}?)\\s+[\\[(]?(' + timestamp + ')(?:[\\])]\\s*[:–—-]?|:|(?=\\s|$))\\s*(.*)$',
)
const nameLabel = /^([\p{L}\p{N}][\p{L}\p{N}\p{M} .'’_+@&()-]{0,79})[:：](?!\/)\s*(.*)$/u

function milliseconds(value) {
  const [s, m, h = 0] = value.replace(',', '.').split(':').reverse().map(Number)
  if (value.split(':').length === 3 && m > 59) throw Error('Check the minutes in timestamp ' + value + '.')
  return Math.round(1000 * (s + m * 60 + h * 3600))
}

function label(ms) {
  if (ms == null) return ''
  const pad = (n) => String(n).padStart(2, '0')
  const hours = Math.floor(ms / 3600000)
  return (
    (hours ? pad(hours) + ':' : '') +
    pad(Math.floor(ms / 60000) % 60) +
    ':' +
    pad(Math.floor(ms / 1000) % 60) +
    (ms % 1000 ? '.' + String(ms % 1000).padStart(3, '0') : '')
  )
}

function speakerLabel(line) {
  const match = line.match(nameLabel) || line.match(/^\[([^\]]{1,80})\]\s*:?\s+(.+)$/)
  if (match && /\p{L}/u.test(match[1]) && match[1].split(/\s+/).length <= 7) {
    return { speaker: match[1].trim(), text: match[2].trim() }
  }
}

function leadingTime(line) {
  // Keep wall-clock times such as "4:00 PM is too late" in the quote.
  if (/^\d{1,2}:\d{2}\s*[ap]\.?m\.?\b/i.test(line)) return null
  return line.match(timePrefix)
}

function parseLines(input, add) {
  let turn
  function finish() {
    if (turn?.lines.length) add(turn.speaker || '', turn.time, turn.lines.join(' '))
    turn = null
  }
  for (let line of input.split('\n')) {
    line = line.trim()
    if (!line) {
      finish()
      continue
    }
    const prefix = leadingTime(line)
    let time = prefix && milliseconds(prefix[1])
    if (prefix) line = line.slice(prefix[0].length)
    line = line.replace(/^[-–—]\s+/, '')
    const suffix = !prefix && line.match(afterName)
    let speaker
    if (
      suffix &&
      /\p{L}/u.test(suffix[1]) &&
      !/\b(?:at|by|until|from|to|before|after)$/i.test(suffix[1]) &&
      !/^[ap]\.?m\.?\b/i.test(suffix[3])
    ) {
      speaker = suffix[1].trim()
      time = milliseconds(suffix[2])
      line = suffix[3].replace(/^[-–—]\s+/, '')
    } else {
      const named = !suffix && speakerLabel(line)
      if (named) {
        speaker = named.speaker
        line = named.text
        const inside = !prefix && leadingTime(line)
        if (inside) {
          time = milliseconds(inside[1])
          line = line.slice(inside[0].length)
        }
      }
    }
    if ((speaker || time != null) && turn?.lines.length) finish()
    turn ??= { lines: [] }
    if (speaker) turn.speaker = speaker
    if (time != null) turn.time = time
    if (line) turn.lines.push(line)
  }
  finish()
}

function captionText(value) {
  const entities = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    nbsp: ' ',
    '#39': "'",
    lrm: '\u200e',
    rlm: '\u200f',
  }
  return value
    .replace(/<\/?(?:b|i|u|c|v|ruby|rt|font)(?:[. \t][^>]{0,256})?>|<\d{1,3}:[\d:.]+>/gi, '')
    .replace(/&(amp|lt|gt|quot|nbsp|#39|lrm|rlm);/g, (_, k) => entities[k])
    .trim()
}

function captionTurns(lines) {
  const turns = []
  function append(raw, voice) {
    const line = captionText(raw)
    if (!line && !voice) return
    const dialogue = /^[-–—]\s+/.test(line)
    const body = dialogue ? line.slice(1).trim() : line
    const named = !voice && speakerLabel(body)
    if (!turns.length || voice || named || dialogue) {
      turns.push({ speaker: voice || named?.speaker || '', text: named ? named.text : body, dialogue })
    } else {
      turns.at(-1).text += ' ' + body
    }
  }
  for (const line of lines) {
    let start = 0
    let who = ''
    for (const match of line.matchAll(/<v(?:\.[^>\s]+)*[ \t]+([^>]{1,100})>/gi)) {
      append(line.slice(start, match.index), who)
      who = captionText(match[1])
      start = match.index + match[0].length
    }
    append(line.slice(start), who)
  }
  return turns.filter((t) => t.text)
}

function parseCaptions(input, add) {
  let previous
  for (const block of input.split(/\n[ \t]*\n/)) {
    const lines = block
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
    if (!lines.length || /^(?:NOTE|STYLE|REGION)(?:\s|$)/.test(lines[0])) continue
    let active
    function flush() {
      if (!active) return
      for (const { speaker, text, dialogue } of captionTurns(active.lines)) {
        // Only rejoin nearby sentence fragments, never merge different speakers.
        const gap = previous && active.start - previous.end
        if (
          previous &&
          !dialogue &&
          previous.speaker === speaker &&
          gap >= 0 &&
          gap <= 1800 &&
          !/[.!?…。！？]$/.test(previous.text) &&
          previous.text.length + text.length < 600
        ) {
          previous.text += ' ' + text
          previous.end = active.end
        } else {
          previous = add(speaker, active.start, text, active.end)
        }
      }
    }
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      const timing = line.match(cue)
      if (timing) {
        flush()
        const [, start, end] = timing
        active = { start: milliseconds(start), end: milliseconds(end), lines: [] }
        if (active.end < active.start) throw Error('A caption ends before it starts at ' + start + '.')
      } else if (line.includes('-->')) {
        throw Error('Check the caption timestamps. Use a VTT or SRT export.')
      } else if (active && !(/^\d+$/.test(line) && cue.test(lines[i + 1] || ''))) {
        active.lines.push(line)
      }
    }
    if (!active && !/^WEBVTT(?:\s|$)/.test(lines[0]))
      throw Error('A caption block has no timestamps. Check the file or paste speaker-labelled text.')
    flush()
  }
}

// Skipped by default but visible and selectable in the preview.
export function isSmallTalk(value) {
  const flat = value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
  return /^(?:m+h+m*|mm hmm|uh huh|uh|um+|hi|hello|hey|ok(?:ay)?|right|yeah|yep|yes|sure|great|cool|goodbye|bye|thanks(?: so much)?|thank you(?: so much)?|sounds good|laughs?|laughter|inaudible|applause|silence|music|crosstalk)$/.test(
    flat,
  )
}

function personFor(speaker) {
  const customer =
    /^(?:customer|client|buyer|interviewee)(?:[\s_-]*\d+)?$|\((?:customer|client|buyer|interviewee)\)$/i.test(
      speaker,
    )
  const name = speaker.replace(/\s*\((?:customer|client|buyer|interviewee)\)$/i, '').trim()
  const placeholder =
    /^(?:speaker|participant|customer|client|buyer|host|agent|interviewer|interviewee|moderator|guest|caller|user|anonymous|unknown)(?:[\s_-]*(?:\d+|[\s_-][a-z]))?$/i.test(
      name,
    )
  return { person: placeholder ? '' : name, email: '', customer }
}

export function parseTranscript(raw) {
  if (typeof raw !== 'string' || !raw.trim()) throw Error('Paste a transcript or choose a text file.')
  if (raw.length > transcriptLimits.bytes || encoder.encode(raw).length > transcriptLimits.bytes)
    throw Error('Use a transcript up to 1 MB. Split longer calls into smaller files.')
  if (raw.includes('\0')) throw Error('Choose a UTF-8 text, VTT or SRT file.')
  const input = raw.trim().replace(/\r\n?/g, '\n')
  const captions = /^WEBVTT(?:\s|$)/.test(input) || /^[ \t]*\d{1,3}:[\d:.,]+\s*-->/m.test(input)
  const rows = []
  const profiles = new Map()
  function add(speaker, start, value, end) {
    const text = value.replace(/\s+/g, ' ').trim()
    if (!profiles.has(speaker)) profiles.set(speaker, personFor(speaker))
    if (profiles.size > transcriptLimits.speakers)
      throw Error('More than 80 speakers detected. Check speaker labels or split the file.')
    if (rows.length >= transcriptLimits.quotes)
      throw Error('Preview up to 4,000 quotes at once. Split this transcript into smaller parts.')
    const row = { index: rows.length, speaker, time: label(start), text, end }
    rows.push(row)
    return row
  }
  if (captions) parseCaptions(input, add)
  else parseLines(input, add)
  if (!rows.length) throw Error('No spoken text found. Include dialogue in the transcript.')
  const quotes = rows.map(({ index, speaker, time, text }) => {
    const noise = isSmallTalk(text)
    return { index, speaker, time, text, noise, selected: !noise && profiles.get(speaker).customer }
  })
  return { profiles, quotes, captions }
}

// A review aid, applied only on request. Keep names and other context for manual review.
export function maskContacts(text) {
  return text
    .replace(/\b[\w.+%-]{1,64}@[\w.-]{1,190}\.[a-z]{2,24}\b/gi, '[email]')
    .replace(/[+(]?\d(?:[ \t().-]{0,3}\d){9,}/g, '[number]')
}

function sourceUrl(value) {
  const raw = (value || '').trim()
  if (!raw) return ''
  if (/^https?:\/\/[^/\\\s]/i.test(raw) && !/[\u0000-\u001f\\]/.test(raw) && URL.canParse(raw)) {
    const url = new URL(raw)
    if (!url.username && !url.password && url.href.length <= 2048) return url.href
  }
  throw Error('Enter a full HTTP or HTTPS link without login details, or leave the link blank.')
}

export function callDetails(details) {
  const { source, company, name, segment, date, url, reference } = details
  const created = date && new Date(date + 'T00:00:00')
  if (
    date &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(+created) ||
      +created > Date.now() ||
      created.getDate() !== Number(date.slice(-2)))
  )
    throw Error('Choose a valid call date up to today.')
  return {
    source: source?.trim() || 'Interview',
    company: company?.trim() || '',
    name: name?.trim() || '',
    reference: reference?.trim() || '',
    segment: segment || '',
    url: sourceUrl(url),
    createdAt: created ? created.toISOString() : undefined,
  }
}

async function digest(values) {
  const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(JSON.stringify(values)))
  return Array.from(new Uint8Array(bytes), (v) => v.toString(16).padStart(2, '0')).join('')
}

export async function transcriptItems({ original, quotes, profiles, details }) {
  const call = callDetails(details)
  const selected = quotes.filter((q) => q.selected)
  if (!selected.length || selected.length > transcriptLimits.batch)
    throw Error('Choose between 1 and 500 quotes per import.')
  // A retry can use a different selection, corrected metadata or redacted copy.
  // Identity follows the original turns, never the selected subset or current time.
  const fingerprint = await digest([call.reference, original.map((q) => [q.speaker, q.time, q.text])])
  const items = selected.map(({ index, speaker, text, time }) => {
    const profile = profiles.get(speaker)
    const row = 'Quote ' + (index + 1) + ' · '
    if (!text.trim() || text.length > transcriptLimits.text)
      throw Error(row + 'use 1 to 20,000 characters, or deselect it.')
    const email = profile.email.trim()
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw Error(row + 'check the customer email.')
    return {
      externalId: 'transcript:v1:' + fingerprint + ':' + index,
      text: text.trim(),
      person: profile.person.trim(),
      email,
      company: profile.company?.trim() || call.company,
      segment: profile.segment || call.segment,
      title: (call.name || call.source) + ' · ' + (time || 'Quote ' + (index + 1)),
      createdAt: call.createdAt,
      source: call.source,
      url: call.url,
    }
  })
  if (encoder.encode(JSON.stringify({ items })).length > 3 * 1024 * 1024)
    throw Error('Selected quotes exceed 3 MB. Select fewer and import in batches.')
  return items
}
