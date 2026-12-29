// The examples run entirely in the browser using only the fictional reports on this page.
const one = (selector) => document.querySelector(selector)
const all = (selector) => Array.from(document.querySelectorAll(selector))

const menu = one('.menu')
const links = one('#links')
function toggleMenu(open) {
  links.classList.toggle('collapsed', !open)
  menu.setAttribute('aria-expanded', String(open))
}
toggleMenu(false)
menu.hidden = false
menu.addEventListener('click', () => toggleMenu(links.classList.contains('collapsed')))
links.addEventListener('click', (e) => {
  if (e.target.closest('a')) toggleMenu(false)
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
    toggleMenu(false)
    menu.focus()
  }
})

const reports = all('.report input')
const reset = one('.reset')
const hint = one('.hint')
const initialHint = hint.textContent
hint.hidden = false
function renderTheme() {
  const chosen = reports.filter((r) => r.checked)
  const people = new Set(chosen.map((r) => r.dataset.customer)).size
  const [count, customers] = all('.result strong')
  count.textContent = chosen.length + (chosen.length === 1 ? ' report' : ' reports')
  customers.textContent = people + (people === 1 ? ' customer' : ' customers')
  if (chosen.some((r) => r.dataset.issue === 'export')) {
    hint.textContent = 'Sofia’s export failed. That belongs in a separate theme.'
  } else if (chosen.length === 3) {
    hint.textContent = 'Exactly. Maya reported it twice, so three reports affect two customers.'
  } else if (chosen.length > people) {
    hint.textContent = 'Maya counts once. Leo also reported slow charts.'
  } else if (!reports[0].checked) {
    hint.textContent = 'Maya’s Slack message describes the same delay.'
  } else if (!reports[1].checked) {
    hint.textContent = 'Leo also had to wait for his dashboard. Add his report.'
  } else {
    hint.textContent = initialHint
  }
}
for (const r of reports) {
  r.checked = r.defaultChecked
  r.disabled = false
  r.addEventListener('change', renderTheme)
}
reset.hidden = false
reset.addEventListener('click', () => {
  for (const r of reports) r.checked = r.defaultChecked
  renderTheme()
})

function switcher(selector, update) {
  const group = one(selector)
  const buttons = Array.from(group.children)
  function choose(index) {
    buttons.forEach((btn, i) => btn.setAttribute('aria-pressed', String(index === i)))
    update(index)
  }
  buttons.forEach((btn, i) => btn.addEventListener('click', () => choose(i)))
  choose(buttons.findIndex((btn) => btn.getAttribute('aria-pressed') === 'true'))
  group.hidden = false
}

const outcomes = ['Stays local', 'Sent automatically', 'Needs approval']
const choices = [
  [[0, 0, 0], 'All three reports stay on your server. No provider receives them.'],
  [[1, 1, 0], 'Both Slack reports go through after masking. Masking can miss sensitive details.'],
  [[1, 2, 0], one('.policy-note').textContent],
]
switcher('.policies .switch', (mode) => {
  const [states, explanation] = choices[mode]
  all('.policies li strong').forEach((tag, i) => {
    tag.dataset.state = states[i]
    tag.textContent = outcomes[states[i]]
  })
  one('.policy-note').textContent = explanation
})

const photos = all('.gallery figure')
const dialog = one('dialog')
switcher('.tour .switch', (index) => {
  photos.forEach((photo, i) => { photo.hidden = i !== index })
})
if (typeof dialog.showModal === 'function') {
  for (const photo of photos) {
    const link = photo.querySelector('a')
    link.addEventListener('click', (e) => {
      if (e.ctrlKey || e.shiftKey || e.metaKey || e.altKey) return
      e.preventDefault()
      const image = link.querySelector('img').cloneNode()
      image.loading = 'eager'
      one('#viewer-title').textContent = photo.querySelector('h3').textContent
      one('dialog a').href = link.href
      const frame = one('.zoom')
      frame.replaceChildren(image)
      dialog.showModal()
      frame.scrollTop = frame.scrollLeft = dialog.scrollTop = 0
    })
  }
  one('dialog button').addEventListener('click', () => dialog.close())
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close()
  })
}

const copy = one('.copy')
let timer
if (navigator.clipboard?.writeText) {
  copy.hidden = false
  copy.addEventListener('click', async () => {
    clearTimeout(timer)
    const code = one('pre code')
    const label = copy.querySelector('span')
    try {
      await navigator.clipboard.writeText(code.textContent)
      label.textContent = 'Copied'
    } catch {
      const range = document.createRange()
      range.selectNodeContents(code)
      const selection = window.getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
      label.textContent = 'Copy selected text'
    }
    timer = setTimeout(() => { label.textContent = 'Copy commands' }, 2600)
  })
}
