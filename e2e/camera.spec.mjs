import { test, expect } from '@playwright/test'
import { passTalk, startDemoCheckIn, startVisit } from './helpers.mjs'

// The guided camera (public/camera.mjs) with Chromium's fake camera (--use-fake-device-for-media-stream in
// playwright.config.mjs): one capture button, a frame per subject, a level from deviceorientation, shutter,
// Retake / Use, and the same photo pipeline as a file. The model is stubbed: /api/analyze-photo answers with
// the subject the test wants, so the verdict is the real one (photoVerdict) on a known observation.
test.use({ permissions: ['microphone', 'camera'] })

const SUBJECTS = {
  cabinet: { en: 'a meter cabinet', de: 'ein Zählerschrank' },
  roof: { en: 'a roof', de: 'ein Dach' },
}
async function stub(page, seen) {
  await page.route(url => !['127.0.0.1', 'localhost'].includes(url.hostname), route => route.abort())
  await page.route('**/api/bootstrap', async route => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...await response.json(), connected: false, visionAvailable: true, transcription: null, realtime: { available: false } } })
  })
  await page.route('**/api/analyze-photo', async route => {
    const role = seen.role
    await route.fulfill({ json: { status: 'accepted', role, slots: [], quality: [], observation: { role, subject: SUBJECTS[role], slotTitles: [], issues: seen.issues || [], confidence: 0.93, read: [], source: 'model' } } })
  })
  await page.route('**/api/investigate-photo', route => route.fulfill({ status: 503, json: { error: 'off' } }))
}

async function photoStep(page, name) {
  await page.goto('/#home')
  await startVisit(page)
  await page.getByLabel('Customer name').fill(name)
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByRole('button', { name: /Let’s start/ }).click()
  // The real Talk gate, passed the shared way (helpers.mjs): a one-line transcript, costly questions marked.
  await passTalk(page)
  await expect(page.getByRole('heading', { name: 'The photos' })).toBeVisible()
}
const sheet = page => page.locator('.cam')
const tilt = (page, beta, gamma) => page.evaluate(([b, g]) => dispatchEvent(new DeviceOrientationEvent('deviceorientation', { beta: b, gamma: g, alpha: 0 })), [beta, gamma])
async function shoot(page) {
  await expect(sheet(page).locator('.cam-shutter')).toBeEnabled()
  await sheet(page).locator('.cam-shutter').click()
  await expect(sheet(page).locator('.cam-still')).toBeVisible()
  await sheet(page).locator('[data-cam="use"]').click()
}

test('consultant: one capture button opens one camera with no subject label; the app names what the photo shows', async ({ page }) => {
  const seen = { role: 'cabinet' }
  await stub(page, seen)
  await photoStep(page, 'Camera')
  // One capture button, no per-row Take buttons; the rows are status only.
  await expect(page.locator('[data-action="photo"]')).toHaveCount(1)
  await expect(page.locator('.guide-photo')).toHaveCount(6)
  await page.locator('.guide-capture').getByRole('button', { name: 'Take photo' }).click()
  await expect(sheet(page)).toBeVisible()
  // No subject (no "Meter cabinet" at the top): a generic title, a count, one line.
  await expect(sheet(page).locator('.cam-subject b')).toHaveText('Take a photo')
  await expect(sheet(page).locator('.cam-subject small')).toContainText('0 of 6 done')
  await expect(sheet(page).locator('.cam-line')).toHaveText('Show what the planner should see. The app works out what it is.')
  await expect(sheet(page).getByRole('button', { name: 'Next photo' })).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => document.querySelector('.cam-video').videoWidth)).toBeGreaterThan(0)
  // The level: green when upright.
  await tilt(page, 90, 0)
  await expect(sheet(page).locator('.cam-frame')).toHaveAttribute('data-level', 'level')
  // Shutter, Retake, shutter again, Use: the frame goes through addPhoto and the verdict, which names the slot.
  await sheet(page).getByRole('button', { name: 'Take the photo' }).click()
  await sheet(page).getByRole('button', { name: 'Retake' }).click()
  await expect(sheet(page).locator('.cam-video')).toBeVisible()
  await shoot(page)
  await expect(sheet(page).locator('.cam-result')).toContainText('Meter cabinet, accepted.')
  await expect(sheet(page).locator('.cam-chip')).toHaveText('5 photos still needed')
  await sheet(page).getByRole('button', { name: 'Close camera' }).click()
  await expect(sheet(page)).toHaveCount(0)
  await expect(page.locator('.guide-photo').filter({ hasText: 'Meter cabinet' })).toHaveClass(/done/)
  await expect(page.locator('.guide-verdict .verdict')).toContainText('In: Meter cabinet')
  await expect(page.locator('.guide-verdict .verdict-thumb')).toHaveAttribute('aria-label', /camera-other-\d+\.jpg/)
  // The camera is stopped when the sheet closes.
  expect(await page.evaluate(() => document.querySelectorAll('video').length)).toBe(0)
})

test('consultant: a roof photo taken with the free camera goes to the roof slot, not the meter cabinet', async ({ page }) => {
  const seen = { role: 'roof' }
  await stub(page, seen)
  await photoStep(page, 'Wrong subject')
  await page.locator('.guide-capture').getByRole('button', { name: 'Take photo' }).click()
  await shoot(page)
  await expect(sheet(page).locator('.cam-result')).toContainText('Roof overview, accepted.')
  await sheet(page).getByRole('button', { name: 'Close camera' }).click()
  await expect(page.locator('.guide-photo').filter({ hasText: 'Roof overview' })).toHaveClass(/done/)
  await expect(page.locator('.guide-photo').filter({ hasText: 'Meter cabinet' })).not.toHaveClass(/done/)
})

test('German: the sheet speaks German', async ({ page }) => {
  await stub(page, { role: 'cabinet' })
  await photoStep(page, 'Deutsch')
  await page.locator('.lang-switch').getByRole('button', { name: 'DE', exact: true }).click()
  await expect(page.locator('.guide-capture').getByRole('button', { name: 'Aus der Galerie wählen' })).toBeVisible()
  await page.locator('.guide-capture').getByRole('button', { name: 'Foto aufnehmen' }).click()
  await expect(sheet(page).locator('.cam-subject b')).toHaveText('Foto aufnehmen')
  await expect(sheet(page).locator('.cam-line')).toHaveText('Zeigen Sie, was die Planung sehen soll. Die App erkennt selbst, was es ist.')
  await shoot(page)
  await expect(sheet(page).locator('.cam-result')).toContainText('Zählerschrank, übernommen.')
  await expect(sheet(page).locator('.cam-chip')).toHaveText('Noch 5 Fotos nötig')
})

test('fallback: without getUserMedia the capture button opens the phone camera (file input) and the list stays', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true }))
  await stub(page, { role: 'cabinet' })
  await photoStep(page, 'Fallback')
  await expect(page.locator('#photo-input')).toHaveAttribute('capture', 'environment')
  const chooser = page.waitForEvent('filechooser')
  await page.locator('.guide-capture').getByRole('button', { name: 'Take photo' }).click()
  const data = await page.evaluate(async () => { const image = new Image(); image.src = '/photo/19'; await image.decode(); const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }); canvas.getContext('2d').drawImage(image, 0, 0); return canvas.toDataURL('image/jpeg', .9) })
  await (await chooser).setFiles({ name: 'IMG_0001.jpeg', mimeType: 'image/jpeg', buffer: Buffer.from(data.split(',')[1], 'base64') })
  await expect(sheet(page)).toHaveCount(0)
  await expect(page.locator('.guide-verdict .verdict')).toContainText('In: Meter cabinet')
  await expect(page.locator('.guide-photo')).toHaveCount(6)
})

test('fallback: a camera that cannot start offers the phone camera instead', async ({ page }) => {
  await page.addInitScript(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError')) })
  await stub(page, { role: 'cabinet' })
  await photoStep(page, 'Denied')
  await page.locator('.guide-capture').getByRole('button', { name: 'Take photo' }).click()
  await expect(sheet(page).locator('.cam-result')).toContainText('The camera could not start')
  const chooser = page.waitForEvent('filechooser')
  await sheet(page).getByRole('button', { name: 'Open phone camera' }).click()
  await chooser
  await expect(sheet(page)).toHaveCount(0)
})

test('homeowner: the photo part has one capture button over the list; the camera follows the check-in, plain words', async ({ page }) => {
  const seen = { role: 'cabinet' }
  await stub(page, seen)
  await page.goto('/')
  await startDemoCheckIn(page)
  await page.locator('#customer-new-form input[name=name]').fill('Huber')
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await page.getByRole('button', { name: /Let’s get started/ }).click()
  const capture = page.locator('[data-action="customer-camera"]')
  for (let step = 0; step < 40 && !(await capture.count()); step++) {
    await page.getByRole('button', { name: 'I don’t know' }).click()
    await page.waitForTimeout(80)
  }
  await expect(capture).toHaveText('Take photo')
  const rows = page.locator('.customer-need')
  await expect(rows).toHaveCount(5)
  await expect(rows.first()).toHaveClass(/now/)
  await expect(rows.first()).toContainText('Roof')
  // A row shows the example.
  await rows.nth(1).getByRole('button').click()
  await expect(page.locator('#dialog img.guide-example')).toBeVisible()
  await page.locator('#dialog [data-action="close"]').click()
  // The camera starts at the photo asked for now. A meter cabinet for the roof: plain words, no percentage.
  await capture.click()
  await expect(sheet(page).locator('.cam-subject b')).toHaveText('Roof')
  await expect(sheet(page).locator('[data-cam="next"]')).toHaveCount(0)
  await shoot(page)
  await expect(sheet(page).locator('.cam-result')).toHaveText('The photo shows a meter cabinet, but we need a different view. Please take it once more.')
  await expect(sheet(page).locator('.cam-result')).not.toContainText('%')
  // The right one: accepted, on to the next photo of the check-in.
  seen.role = 'roof'
  await sheet(page).getByRole('button', { name: 'Take again' }).click()
  await shoot(page)
  await expect(sheet(page).locator('.cam-result')).toHaveText('Perfect, thank you.')
  await expect(sheet(page).locator('.cam-chip')).toHaveText('Next: Meter cabinet')
  await sheet(page).getByRole('button', { name: 'Close camera' }).click()
  await expect(rows.first()).toHaveClass(/done/)
  await expect(rows.nth(1)).toHaveClass(/now/)
  await expect(page.locator('.bubble.you img')).toHaveCount(2)
})

for (const width of [360, 390]) test('mobile ' + width + ': photo step, camera sheet and check-in photo part fit without sideways scroll', async ({ page }) => {
  await page.setViewportSize({ width, height: 780 })
  await stub(page, { role: 'cabinet' })
  await photoStep(page, 'Phone')
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(await overflow()).toBe(0)
  await page.locator('.lang-switch').getByRole('button', { name: 'DE', exact: true }).click()
  expect(await overflow()).toBe(0)
  await page.locator('.guide-capture').getByRole('button', { name: 'Foto aufnehmen' }).click()
  await expect(sheet(page).locator('.cam-shutter')).toBeEnabled()
  for (const selector of ['.cam-top', '.cam-line', '.cam-bottom', '.cam-frame']) {
    const box = await sheet(page).locator(selector).boundingBox()
    expect(box.x, selector).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width, selector).toBeLessThanOrEqual(width + 0.5)
  }
  await shoot(page)
  await expect(sheet(page).locator('.cam-result')).toBeVisible()
  const result = await sheet(page).locator('.cam-result').boundingBox()
  expect(result.x + result.width).toBeLessThanOrEqual(width + 0.5)
  expect(await overflow()).toBe(0)
})
