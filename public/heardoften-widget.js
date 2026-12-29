/* Heard Often feedback launcher. No tracker, cookies, injected iframe, or authentication keys. */
;(() => {
  const script = document.currentScript
  if (!script?.src) return
  const { portal, label, mode, side, tone } = script.dataset
  if (!/^[a-zA-Z0-9_-]{43}$/.test(portal || '')) return
  const url = new URL(script.src)
  if (!['http:', 'https:'].includes(url.protocol)) return
  const suffix =
    mode === 'form' ? '?share=1' : ['survey', 'roadmap', 'updates'].includes(mode) ? '?' + mode + '=1' : ''
  function install() {
    if (document.querySelector('[data-sonora-launcher]')) return
    const host = document.createElement('div')
    host.dataset.sonoraLauncher = ''
    const root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host
    const link = document.createElement('a')
    link.href = url.origin + '/#/portal/' + portal + suffix
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    link.referrerPolicy = 'no-referrer'
    link.textContent = label?.trim().slice(0, 44) || 'Give feedback'
    link.setAttribute('aria-label', link.textContent + ' (opens in a new tab)')
    link.style.cssText =
      'position:fixed;z-index:2147483000;bottom:max(18px,env(safe-area-inset-bottom));' +
      'display:inline-flex;align-items:center;gap:9px;max-width:calc(100vw - 36px);min-height:44px;' +
      'font:600 14px/1.3 system-ui,sans-serif;box-sizing:border-box;padding:12px 18px;' +
      'color:#fff;border:1px solid #ffffff4a;border-radius:28px;text-decoration:none;' +
      'box-shadow:0 4px 20px #2d11633b;outline-offset:4px;overflow-wrap:anywhere'
    link.style.background = tone === 'Lagoon' ? '#006c63' : tone === 'Berry' ? '#a32e65' : '#5434b8'
    link.style[side === 'left' ? 'left' : 'right'] = '18px'
    const ns = 'http://www.w3.org/2000/svg'
    const icon = document.createElementNS(ns, 'svg')
    icon.setAttribute('viewBox', '0 0 24 24')
    icon.setAttribute('width', '18')
    icon.setAttribute('height', '18')
    icon.setAttribute('aria-hidden', 'true')
    icon.style.flex = 'none'
    const path = document.createElementNS(ns, 'path')
    path.setAttribute(
      'd',
      'M5 3h14a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-8l-6 4v-4a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3Z M7 9h10 M7 13h6',
    )
    path.setAttribute('fill', 'none')
    path.setAttribute('stroke', 'currentColor')
    path.setAttribute('stroke-linecap', 'round')
    path.setAttribute('stroke-linejoin', 'round')
    path.setAttribute('stroke-width', '2')
    icon.append(path)
    link.prepend(icon)
    root.append(link)
    document.body.append(host)
  }
  if (document.body) install()
  else document.addEventListener('DOMContentLoaded', install, { once: true })
})()
