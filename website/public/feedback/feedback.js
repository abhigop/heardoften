const one = (selector) => document.querySelector(selector)
const form = one('#note')
const message = one('#message')
const email = one('#email')
const fields = one('#fields')
const submit = form.querySelector('button')
const failure = one('#send-error')
const sent = one('.sent')
const source = new URLSearchParams(location.search).get('source') === 'demo' ? 'demo' : 'site'
const hints = {
  idea: 'What would make Heard Often more useful?',
  bug: 'What did you try, what happened and what did you expect?',
  praise: 'What worked especially well for you?',
  other: 'Tell us about your experience with Heard Often.',
}
if (source === 'demo') {
  const back = one('#return')
  back.href = '/demo/'
  back.textContent = one('[data-demo]').textContent = 'Back to demo'
  one('.intro .lead').textContent = 'What worked in the demo? What got in your way? Your note goes to the team and stays out of the sample workspace.'
}

async function contactOptions() {
  try {
    const response = await fetch('/api/channels', { cache: 'no-store', credentials: 'omit', redirect: 'error' })
    if (!response.ok) return
    const options = await response.json()
    if (typeof options.email === 'string' && /^[a-z0-9._+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(options.email)) {
      one('#mail').href = 'mailto:' + options.email
      one('#address').textContent = options.email
      one('#mail').parentElement.hidden = false
    }
    if (typeof options.whatsapp === 'string' && /^https:\/\/wa\.me\/[1-9]\d{6,14}(?:\?text=[^\s#]*)?$/.test(options.whatsapp)) {
      one('#whatsapp').href = options.whatsapp
      one('#whatsapp').parentElement.hidden = false
    }
  } catch {
    // The form and GitHub link do not depend on optional contact channels.
  }
}

function syncLabels() {
  one('#count').textContent = message.value.length.toLocaleString('en-US') + ' / 4,000'
  one('#prompt-message').textContent = hints[form.elements.type.value]
}

function invalid(input, reason) {
  const node = one('#' + input.id + '-error')
  if (node.textContent !== reason) node.textContent = reason
  if (reason) input.setAttribute('aria-invalid', 'true')
  else input.removeAttribute('aria-invalid')
}

function validate() {
  const size = message.value.trim().length
  invalid(message, size < 5 ? 'Please write at least 5 characters.' : size > 4000 ? 'Limit your feedback to 4,000 characters.' : '')
  const address = email.value.trim()
  const badEmail = address && (!email.validity.valid || address.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address))
  invalid(email, badEmail ? 'Enter a valid email address or leave this blank.' : '')
  const first = form.querySelector('[aria-invalid="true"]')
  if (first) first.focus()
  return !first
}

form.addEventListener('input', (event) => {
  if (event.target === message || event.target === email) invalid(event.target, '')
  failure.textContent = ''
  submit.querySelector('span').textContent = 'Send feedback'
  syncLabels()
})

// Keep a retry key only in this page. An unchanged retry after a lost response
// should find the original entry instead of creating a second copy.
let attempt
function submission() {
  const note = {
    type: form.elements.type.value,
    message: message.value.trim(),
    email: email.value.trim(),
    source,
    website: one('#website').value,
  }
  const content = JSON.stringify(note)
  if (attempt?.content !== content) attempt = { content, id: crypto.randomUUID() }
  return JSON.stringify({ ...note, id: attempt.id })
}

function pending(busy) {
  fields.disabled = submit.disabled = busy
  form.setAttribute('aria-busy', String(busy))
  submit.querySelector('span').textContent = busy ? 'Sending…' : 'Send feedback'
}

function feedbackError(response, data) {
  if (response.status === 429) return 'Too many messages. Please wait 10 minutes and try again.'
  if (response.status === 413) return 'That message is too long. Please shorten it and try again.'
  if (response.status === 400 && typeof data?.error === 'string') return data.error.slice(0, 200)
  return 'We couldn’t confirm delivery. Your note is still here. Please try again.'
}

form.addEventListener('submit', async (event) => {
  event.preventDefault()
  if (submit.disabled || !validate()) return
  failure.textContent = ''
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15000)
  let reference
  let warning
  try {
    const body = submission()
    pending(true)
    const response = await fetch('/api/feedback', {
      method: 'POST',
      credentials: 'omit',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body,
      signal: controller.signal,
    })
    const data = await response.json().catch(() => null)
    if (response.ok && data?.ok === true && typeof data.reference === 'string' && data.reference.trim()) {
      reference = data.reference
    } else {
      warning = feedbackError(response, data)
    }
  } catch {
    warning = 'We couldn’t confirm delivery. Check your connection and retry from this page.'
  } finally {
    clearTimeout(timer)
    pending(false)
  }
  if (!reference) {
    failure.textContent = warning || 'Please check your note and try again.'
    submit.querySelector('span').textContent = 'Try again'
    submit.focus()
    return
  }
  attempt = null
  form.reset()
  syncLabels()
  form.hidden = true
  one('#reference').textContent = reference
  sent.hidden = false
  sent.querySelector('h2').focus()
})

one('#again').addEventListener('click', () => {
  sent.hidden = true
  one('#reference').textContent = ''
  form.hidden = false
  form.querySelector('input:checked').focus()
})

syncLabels()
form.hidden = false
contactOptions()
