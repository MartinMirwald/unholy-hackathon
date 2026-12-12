import { expect, test } from '@playwright/test'

// Deyan's guided camera (public/guided-camera.mjs) is the camera of the spatial survey (survey.html). The main app
// (index.html) has its own guided camera (public/camera.mjs, e2e/camera.spec.mjs). These tests keep his checks on the
// page that uses his camera: capture, both library ways in, the unavailable-camera fallback, and AI subject finding
// that sends one preview only when asked.
async function openCapture(page, kind = 'meter') {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.route(url => !['localhost', '127.0.0.1'].includes(url.hostname), route => route.abort())
  await page.goto('/survey')
  await expect(page.getByRole('heading', { name: 'Home site survey' })).toBeVisible()
  await page.getByRole('button', { name: 'Use room template' }).click()
  await page.getByRole('button', { name: 'Close plan editor' }).click()
  await page.getByRole('button', { name: 'Confirm layout', exact: true }).click()
  await page.getByRole('button', { name: '+ Add electricity meter', exact: true }).click()
  await page.getByLabel('Meter label').fill('Camera meter')
  await page.getByRole('button', { name: 'Save meter', exact: true }).click()
  await page.getByRole('button', { name: 'Confirm this position', exact: true }).click()
  const take = () => page.locator(`.capture-slot [data-action="capture"][data-kind="${kind}"]`).click()
  await take()
  return take
}

test('the survey camera takes a photo and both library entry points remain available', async ({ page, request }) => {
  await page.addInitScript(() => {
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    window.testCameraStreams = []
    navigator.mediaDevices.getUserMedia = async options => {
      const stream = await open(options)
      window.testCameraStreams.push(stream)
      return stream
    }
  })
  const take = await openCapture(page)
  const camera = page.getByRole('dialog', { name: 'AI Camera' })
  await expect(camera.getByRole('button', { name: 'Capture photo' })).toBeEnabled()
  await expect(camera.getByRole('status')).not.toHaveText('Opening camera…')
  await camera.getByRole('button', { name: 'Capture photo' }).click()
  await expect(camera).toHaveCount(0)
  await expect(page.locator('.capture-slot img')).toHaveCount(1)
  expect(await page.evaluate(() => window.testCameraStreams.every(stream => stream.getTracks().every(track => track.kind === 'video' && track.readyState === 'ended')))).toBe(true)

  // "Replace photo" opens the camera again; its library button opens the file chooser.
  const image = await (await request.get('/photo/11')).body()
  await take()
  const importFromCamera = page.waitForEvent('filechooser')
  await camera.getByRole('button', { name: 'Choose from library' }).click()
  await (await importFromCamera).setFiles({ name: 'camera-library.jpg', mimeType: 'image/jpeg', buffer: image })
  await expect(camera).toHaveCount(0)
  await expect(page.locator('.capture-slot img')).toHaveCount(1)
  await expect(page.locator('.capture-slot img').first()).toHaveAttribute('src', /^data:image\/jpeg/)
})

test('an unavailable camera still offers the phone camera and library', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Denied', 'NotAllowedError'))
  })
  await openCapture(page)
  const camera = page.getByRole('dialog', { name: 'AI Camera' })
  await expect(camera.getByRole('status')).toContainText('Live camera unavailable')
  await expect(camera.getByRole('button', { name: 'Capture photo' })).toBeDisabled()
  await expect(camera.getByRole('button', { name: 'Choose from library' })).toBeEnabled()
  await expect(camera.getByRole('button', { name: 'Use phone camera' })).toBeEnabled()
})

test('AI subject finding sends one preview only when requested', async ({ page }) => {
  const frames = []
  await page.route('**/api/survey/config', async route => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...await response.json(), visionAvailable: true } })
  })
  await page.route('**/api/photo-frame', route => {
    frames.push(route.request().postDataJSON())
    return route.fulfill({ json: { found: false } })
  })
  await openCapture(page)
  const camera = page.getByRole('dialog', { name: 'AI Camera' })
  await expect(camera.getByRole('button', { name: 'Capture photo' })).toBeEnabled()
  expect(frames).toHaveLength(0)
  await camera.getByRole('button', { name: 'Find subject with AI' }).click()
  await expect(camera.getByRole('status')).toContainText('Subject unclear')
  expect(frames).toHaveLength(1)
  expect(frames[0].image).toMatch(/^data:image\/jpeg;base64,/)
  expect(frames[0].expected).toBe('meter')
  await camera.getByRole('button', { name: 'Close camera' }).click()
  await expect(page.locator('.capture-slot img')).toHaveCount(0)
})
