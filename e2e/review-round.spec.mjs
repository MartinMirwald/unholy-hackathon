import { expect, test } from '@playwright/test'
import { signIn, startOwnCheckIn, startVisit, passTalk, recordWithConsent, markCostly } from './helpers.mjs'

// Findings of the UI review: browser Back, empty record pages, strict but never stuck homeowner chat,
// one way of counting, long names, dialogs and the plain words people see.
test.use({ viewport: { width: 390, height: 844 } })

async function newVisit(page, name = 'Weber', place = '') {
  await page.goto('/')
  await startVisit(page)
  await page.locator('#customer-new-form input[name=name]').fill(name)
  if (place) await page.locator('#customer-new-form input[name=place]').fill(place)
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
}

async function checkIn(page, name = 'Huber') {
  await page.goto('/')
  await startOwnCheckIn(page)
  await page.locator('#customer-new-form input[name=name]').fill(name)
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await page.getByRole('button', { name: /Let’s get started/ }).click()
}

test('record pages without a record lead Home, never to a demo or an empty record', async ({ page }) => {
  // Signed out, they lead to the sign-in instead (see auth.spec.mjs); here a consultant without an open record.
  await signIn(page)
  for (const hash of ['visit', 'guide', 'guide/2', 'customer', 'conversation', 'checklist', 'photos', 'handover', 'nonsense', '']) {
    await page.goto('/#' + hash)
    await expect(page.getByRole('heading', { name: /fills in its own checklist/ })).toBeVisible()
    await expect(page.locator('.demo-banner, .record-bar')).toHaveCount(0)
  }
})

test('browser Back walks the guided steps, and a finished visit never reopens its review', async ({ page }) => {
  await newVisit(page)
  await page.getByRole('button', { name: /Let’s start/ }).click()
  await expect(page).toHaveURL(/#guide\/1$/)
  await passTalk(page)
  await expect(page).toHaveURL(/#guide\/2$/)
  await page.getByRole('button', { name: /Continue to review/ }).click()
  await expect(page.getByRole('heading', { name: 'Review' })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'The photos' })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'What the conversation left open' })).toBeVisible()
  await page.goForward(); await page.goForward()
  await markCostly(page)
  await page.getByRole('button', { name: 'Finish visit' }).click()
  await expect(page.locator('.flash-line')).toHaveText('Visit finished and saved.')
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Review' })).toHaveCount(0)
  await expect(page.locator('.record-who')).toContainText('Weber')
  // Back to the very first page (no hash) is Home.
  await page.goto('/#customers')
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /fills in its own checklist/ })).toBeVisible()
})

test('a dialog closes when the page changes, starts on its close button and gives focus back', async ({ page }) => {
  await page.goto('/')
  const demo = page.getByRole('button', { name: 'See a demo' })
  await demo.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('#dialog')).toBeVisible()
  await expect(page.locator('#dialog .dialog-close')).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(page.locator('#dialog :focus')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(demo).toBeFocused()
  await demo.click()
  await page.evaluate(() => { location.hash = 'customers' })
  await expect(page.locator('#dialog')).not.toBeVisible()
})

test('the homeowner chat never loops: "I don’t know" is always there, three unclear replies leave the item open', async ({ page }) => {
  const turns = []
  page.on('request', request => { if (request.url().includes('/api/customer-turn')) turns.push(request.url()) })
  await checkIn(page)
  // Answer the questions with options until the first question without options.
  for (let step = 0; step < 20 && (await page.locator('.customer-chips button').count()) > 1; step++) {
    await page.locator('.customer-chips button').first().click()
    await page.waitForTimeout(80)
  }
  await expect(page.locator('.customer-chips button')).toHaveText(['I don’t know'])
  const count = await page.locator('.customer-count').textContent()
  const send = async text => { await page.locator('#customer-form input').fill(text); await page.locator('#customer-form button.primary').click() }
  await send('Yes')
  await send('Yes')
  await expect(page.locator('.bubble.them').last()).toContainText('I don’t know')
  await send('Yes')
  await expect(page.locator('.bubble.them').last()).toContainText('leave that one open')
  await expect(page.locator('.customer-count')).not.toHaveText(count)
  // Without a model key the chat never calls the assistant endpoint.
  expect(turns).toEqual([])
  // The input row fits a small phone.
  await page.setViewportSize({ width: 360, height: 740 })
  const row = await page.locator('#customer-form').boundingBox()
  expect(row.x + row.width).toBeLessThanOrEqual(360)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

test('a bare number is not an answer to "anything else, for example a battery or a wallbox"', async ({ page }) => {
  await checkIn(page)
  for (let step = 0; step < 30; step++) {
    const asked = await page.locator('.bubble.them').last().textContent()
    if (/battery or a wallbox/.test(asked)) break
    if ((await page.locator('.customer-chips button').count()) > 1) await page.locator('.customer-chips button').first().click()
    else await page.getByRole('button', { name: 'I don’t know' }).click()
    await page.waitForTimeout(80)
  }
  await expect(page.locator('.bubble.them').last()).toContainText('battery or a wallbox')
  const count = await page.locator('.customer-count').textContent()
  await page.locator('#customer-form input').fill('120')
  await page.locator('#customer-form button.primary').click()
  await expect(page.locator('.bubble.them').last()).not.toContainText('noted')
  await expect(page.locator('.bubble.them').last()).not.toContainText('Just to check')
  await expect(page.locator('.customer-count')).toHaveText(count)
})

test('the homeowner done screen has no installer view; the record counts like the checklist and the customer list', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'See a demo' }).click()
  await page.getByRole('button', { name: /^Visit 1/ }).click()
  await expect(page.getByRole('region', { name: 'Pipeline progress' }).getByRole('heading')).toHaveText('Checklist filled from this visit')
  // One banner names the demo; no second badge, no breadcrumb repeating the tab.
  await expect(page.getByText('Demo visit')).toHaveCount(0)
  await expect(page.locator('.record-who b')).toHaveText('Visit 1 · Heat pump and PV')
  const toCheck = await page.locator('.figure', { hasText: 'to check' }).locator('b').textContent()
  const photos = await page.locator('.figure', { hasText: 'photo' }).locator('b').textContent()
  await page.locator('.record-tabs a[href="#checklist"]').click()
  await expect(page.getByRole('button', { name: /To check/ }).locator('i')).toHaveText(toCheck)
  await page.locator('.record-tabs a[href="#photos"]').click()
  await expect(page.locator('.page-head p')).toContainText(photos + ' photo')
})

test('long names and addresses wrap or shorten, never scroll the page sideways', async ({ page }) => {
  const long = 'Weber-Schmidt-Oberhausen-Langname '.repeat(4).trim()
  await newVisit(page, long, 'Sehr lange Straße mit einem außergewöhnlich langen Namen 123, 86150 Augsburg-Innenstadt-Nord')
  for (const target of ['guide/0', 'visit', 'conversation', 'checklist', 'photos', 'handover', 'customers']) {
    await page.evaluate(hash => { location.hash = hash }, target)
    await page.waitForTimeout(150)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), target).toBe(true)
  }
})

test('a recording that could not be transcribed says one plain thing in the guide and in the record', async ({ page }) => {
  await page.route('**/api/bootstrap', async route => { const response = await route.fetch(); await route.fulfill({ response, json: { ...(await response.json()), transcription: null } }) })
  await newVisit(page)
  await page.getByRole('button', { name: /Let’s start/ }).click()
  await recordWithConsent(page)
  await expect(page.getByText('Copilot is listening')).toBeVisible()
  await page.waitForTimeout(1500)
  await page.getByRole('button', { name: 'Stop recording' }).click()
  const plain = 'We could not turn this recording into text yet. You can upload a transcript or try again.'
  await expect(page.locator('.guide-note')).toHaveText(plain)
  await page.getByRole('link', { name: 'Back' }).click()
  await page.locator('.record-tabs a[href="#conversation"]').click()
  await expect(page.locator('.recording-card [role=status]')).toHaveText(plain)
  await expect(page.getByText(/OpenAI key|Configure local/)).toHaveCount(0)
})
