// Regenerate product screenshots after an app build. No external providers or live data.
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { createApp } from '../server/app.js'

const app = createApp({ demo: true, autoSync: false, analystEnv: {} })
const server = app.app.listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = 'http://127.0.0.1:' + server.address().port
let browser
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 970 }, locale: 'en-US', reducedMotion: 'reduce' })
  page.setDefaultTimeout(8000)
  await page.route('**/*', (r) => r.request().url().startsWith(origin + '/') ? r.continue() : r.abort())
  const save = async (name) => {
    await page.mouse.move(0, 0)
    await page.evaluate(() => document.fonts.ready)
    const path = fileURLToPath(new URL('public/assets/' + name + '.png', import.meta.url))
    await page.screenshot({ path, animations: 'disabled', caret: 'hide' })
    console.log('Saved', name)
  }
  await page.goto(origin)
  await page.getByText('Feedback volume').first().waitFor()
  await page.getByText('Heard Often', { exact: true }).first().waitFor()
  await save('overview')
  await page.locator('.toprow').nth(1).click()
  await page.getByText('Theme details').first().waitFor()
  await page.locator('.evidence button').first().waitFor()
  await save('theme')
  await page.goto(origin + '/#/themes?layout=plan')
  const rows = page.locator('.plan-row:not(.plan-labels)')
  await rows.nth(0).getByRole('checkbox').check()
  await rows.nth(1).getByRole('checkbox').check()
  await page.getByLabel('Capacity (person-months)').fill('3')
  await page.getByText(/over capacity/).waitFor()
  await page.getByText('Quarterly shortlist').click()
  await save('planning')
  await page.goto(origin + '/#/collect')
  const url = await page.getByRole('link', { name: 'Open portal' }).getAttribute('href')
  await page.goto(url)
  await page.getByRole('link', { name: 'Share feedback' }).first().waitFor()
  await save('portal')
} finally {
  await browser?.close()
  server.close()
  server.closeAllConnections()
  app.close()
}
