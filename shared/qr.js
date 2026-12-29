import qrcode from 'qrcode-generator'

export function qrGrid(url) {
  // Share only the intended customer destinations. Receipt and invitation
  // secrets never belong on a reusable code.
  const address = new URL(url)
  if (
    !['https:', 'http:'].includes(address.protocol) ||
    address.username ||
    address.password ||
    address.search ||
    !/^#\/(portal|survey)\/[\w-]+(?:\?(?:roadmap|updates|share|survey)=1)?$/.test(address.hash)
  )
    throw Error('Choose a public board, form or survey link.')
  const code = qrcode(0, 'M')
  code.addData(address.href, 'Byte')
  code.make()
  const side = code.getModuleCount() + 8
  return Array.from({ length: side }, (_, y) =>
    Array.from(
      { length: side },
      (_, x) => y >= 4 && y < side - 4 && x >= 4 && x < side - 4 && code.isDark(y - 4, x - 4),
    ),
  )
}
