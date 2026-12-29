import { useState, useEffect, useRef } from 'react'
import { QrCode, Download } from 'lucide-react'
import { Btn, Modal, ErrorBox, CopyButton } from './ui.jsx'
import { qrGrid } from '../shared/qr.js'
function Code({ url, title, close }) {
  const ref = useRef()
  const [error, warn] = useState('')
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
  useEffect(() => {
    try {
      const grid = qrGrid(url),
        size = grid.length
      const px = Math.ceil(900 / size)
      const canvas = ref.current
      canvas.width = canvas.height = px * size
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.fillStyle = '#17182c'
      grid.forEach((line, y) =>
        line.forEach((dark, x) => {
          if (dark) ctx.fillRect(x * px, y * px, px, px)
        }),
      )
    } catch (e) {
      warn(e.message || 'Unable to generate this QR code.')
    }
  }, [url])
  function download() {
    const a = document.createElement('a')
    a.href = ref.current.toDataURL('image/png')
    a.download = 'heardoften-' + (url.includes('#/survey/') ? 'survey' : 'portal') + '.png'
    a.click()
  }
  return (
    <Modal title="Share QR code" onClose={close}>
      <div className="formbody" style={{ textAlign: 'center', alignItems: 'center' }}>
        <h3>{title}</h3>
        {!error && (
          <canvas
            ref={ref}
            role="img"
            aria-label="QR code for the customer link"
            style={{
              width: 'min(100%,245px)',
              height: 'auto',
              borderRadius: 12,
              border: '1px solid var(--line)',
            }}
          />
        )}
        <ErrorBox error={error} />
        <p style={{ fontSize: 13, overflowWrap: 'anywhere', maxWidth: '100%' }}>{url}</p>
        {local ? (
          <div className="notice">
            This address only opens on this computer. Generate a new code from the hosted HTTPS workspace
            before printing or sharing with other devices.
          </div>
        ) : (
          <p>
            Anyone with this code can open the customer link. Replacing the link will invalidate printed
            codes.
          </p>
        )}
      </div>
      <footer className="foot">
        <CopyButton value={url}>Copy link</CopyButton>
        <Btn kind="primary" icon={Download} disabled={!!error} onClick={download}>
          Download PNG
        </Btn>
      </footer>
    </Modal>
  )
}
export function QRButton({ url, title }) {
  const [open, set] = useState(false)
  return (
    <>
      <Btn icon={QrCode} onClick={() => set(true)}>
        QR code
      </Btn>
      {open && <Code url={url} title={title} close={() => set(false)} />}
    </>
  )
}
