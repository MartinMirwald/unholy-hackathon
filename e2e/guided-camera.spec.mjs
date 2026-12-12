import { expect, test } from '@playwright/test'

async function startVisit(page) {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/')
  await page.getByRole('button', { name: /I’m the consultant/ }).click()
  await page.getByLabel('Customer name').fill('Camera test')
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.waitForURL('**/#guide/0')
  await page.goto('/#photos')
}

test('the in-app camera takes a photo and both library entry points remain available', async ({ page, request }) => {
  await page.addInitScript(() => {
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    window.testCameraStreams = []
    navigator.mediaDevices.getUserMedia = async options => {
      const stream = await open(options)
      window.testCameraStreams.push(stream)
      return stream
    }
  })
  await startVisit(page)
  await page.getByRole('button', { name: 'Take photo', exact: true }).click()
  const camera = page.getByRole('dialog', { name: 'AI Camera' })
  await expect(camera.getByRole('button', { name: 'Capture photo' })).toBeEnabled()
  await expect(camera.getByRole('status')).not.toHaveText('Opening camera…')
  await camera.getByRole('button', { name: 'Capture photo' }).click()
  await expect(camera).toHaveCount(0)
  await expect(page.locator('.photo-card')).toHaveCount(1)
  expect(await page.evaluate(() => window.testCameraStreams.every(stream => stream.getTracks().every(track => track.kind === 'video' && track.readyState === 'ended')))).toBe(true)

  const image = await (await request.get('/photo/11')).body()
  await page.getByRole('button', { name: 'Take photo', exact: true }).click()
  const importFromCamera = page.waitForEvent('filechooser')
  await camera.getByRole('button', { name: 'Choose from library' }).click()
  await (await importFromCamera).setFiles({ name: 'camera-library.jpg', mimeType: 'image/jpeg', buffer: image })
  await expect(page.locator('.photo-card')).toHaveCount(2)
  await expect(page.locator('#main .inline-status')).toHaveCount(0)
  const directImport = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Import photos', exact: true }).click()
  await (await directImport).setFiles({ name: 'direct-library.jpg', mimeType: 'image/jpeg', buffer: image })
  await expect(page.locator('.photo-card')).toHaveCount(3)
})

test('an unavailable camera still offers the phone camera and library', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Denied', 'NotAllowedError'))
  })
  await startVisit(page)
  await page.getByRole('button', { name: 'Take photo', exact: true }).click()
  const camera = page.getByRole('dialog', { name: 'AI Camera' })
  await expect(camera.getByRole('status')).toContainText('Live camera unavailable')
  await expect(camera.getByRole('button', { name: 'Capture photo' })).toBeDisabled()
  await expect(camera.getByRole('button', { name: 'Choose from library' })).toBeEnabled()
  await expect(camera.getByRole('button', { name: 'Use phone camera' })).toBeEnabled()
})

test('AI subject finding sends one preview only when requested', async ({ page }) => {
  const frames = []
  await page.route('**/api/bootstrap', async route => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...await response.json(), visionAvailable: true } })
  })
  await page.route('**/api/photo-frame', route => {
    frames.push(route.request().postDataJSON())
    return route.fulfill({ json: { found: false } })
  })
  await startVisit(page)
  await page.getByRole('button', { name: 'Take photo', exact: true }).click()
  const camera = page.getByRole('dialog', { name: 'AI Camera' })
  await expect(camera.getByRole('button', { name: 'Capture photo' })).toBeEnabled()
  expect(frames).toHaveLength(0)
  await camera.getByRole('button', { name: 'Find subject with AI' }).click()
  await expect(camera.getByRole('status')).toContainText('Subject unclear')
  expect(frames).toHaveLength(1)
  expect(frames[0].image).toMatch(/^data:image\/jpeg;base64,/)
  await camera.getByRole('button', { name: 'Close camera' }).click()
  await expect(page.locator('.photo-card')).toHaveCount(0)
})
