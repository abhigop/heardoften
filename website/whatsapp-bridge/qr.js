import qrCode from 'qrcode-generator'

export function renderCode(text) {
  const qr = qrCode(0, 'M')
  qr.addData(text)
  qr.make()
  return qr.createDataURL(6)
}
