import { initialize } from './runtime.js'

async function launch() {
  await initialize()
  await import('../../src/app.jsx')
}
launch().catch((error) => {
  console.error('Could not open the browser demo.', error)
  document.getElementById('startup').hidden = true
  document.getElementById('launch-error').hidden = false
})
