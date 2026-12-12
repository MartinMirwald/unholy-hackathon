import { test, expect } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const image = fileURLToPath(new URL('../public/survey-icon-192.png', import.meta.url))
const storageRecord = page => page.evaluate(() => new Promise((resolve, reject) => {
  const open = indexedDB.open('reonic-field-atlas', 1)
  open.onerror = () => reject(open.error)
  open.onsuccess = () => {
    const db = open.result, active = db.transaction('settings').objectStore('settings').get('active')
    active.onsuccess = () => { const request = db.transaction('visits').objectStore('visits').get(active.result); request.onsuccess = () => { db.close(); resolve(request.result) } }
  }
}))

async function setup(page) {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route(url => !['localhost','127.0.0.1'].includes(url.hostname), route => route.abort())
  await page.goto('/survey')
  await expect(page.getByRole('heading', { name: 'Home site survey' })).toBeVisible()
  await page.getByRole('button', { name: 'Use room template' }).click()
  await expect(page.locator('.room-directory li')).toHaveCount(5)
  await page.getByRole('button', { name: 'Close plan editor' }).click()
  await page.getByRole('button', { name: 'Confirm layout', exact: true }).click()
  return errors
}
async function meter(page, name) {
  await page.getByRole('button', { name: '+ Add electricity meter', exact: true }).click()
  await page.getByLabel('Meter label').fill(name)
  await page.getByRole('button', { name: 'Save meter', exact: true }).click()
  await page.getByRole('button', { name: 'Confirm this position', exact: true }).click()
}
async function capture(page, kind) {
  await page.locator(`.capture-slot [data-action="capture"][data-kind="${kind}"]`).click()
  await page.locator('#evidence-file').setInputFiles(image)
  await expect.poll(async () => {
    const record = await storageRecord(page)
    return record.document.devices.at(-1)?.photos[kind]?.id
  }).toBeTruthy()
}

test('spatial survey: offline capture survives reload; retake, human approval and every room gate completion', async ({ page, context }) => {
  await page.setViewportSize({ width: 834, height: 1112 })
  const errors = await setup(page)
  let inspectionCalls = 0
  await page.route('**/api/survey/inspect', route => {
    inspectionCalls++
    const { kind } = route.request().postDataJSON()
    return route.fulfill({ json: kind === 'meter' && inspectionCalls === 2
      ? { status: 'retake', reason: 'Serial is cropped. Show serial, register 1.8.0 and reading in one frame.', serial: null, reading: null }
      : { status: 'accepted', reason: 'Required details visible; human review required.', serial: kind === 'meter' ? '001ESY-AB9' : null, reading: kind === 'meter' ? '48312.7' : null } })
  })
  await meter(page, 'Hall meter')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)
  await context.setOffline(true)
  await capture(page, 'cabinet'); await capture(page, 'meter')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Home site survey' })).toBeVisible()
  await expect(page.locator('#connection')).toContainText('Offline')
  await page.getByRole('button', { name: /Hall meter/ }).first().click()
  await expect(page.locator('.capture-slot img')).toHaveCount(2)
  await page.getByRole('button', { name: 'Departure check ↗' }).click()
  await expect(page.getByRole('button', { name: 'Complete visit', exact: true })).toBeDisabled()
  expect(inspectionCalls).toBe(0)
  await context.setOffline(false)
  await page.getByRole('button', { name: 'Check 2 new photos', exact: true }).click()
  await expect(page.getByText('Retake needed', { exact: true }).first()).toBeVisible()
  await page.locator('.review-photo').filter({ has: page.getByRole('heading', { name: 'Cabinet overview', exact: true }) }).getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Confirm photo', exact: true }).click()
  await page.locator('.review-photo').filter({ has: page.getByRole('heading', { name: 'Meter close-up', exact: true }) }).getByRole('button', { name: 'Retake photo', exact: true }).click()
  await page.locator('#evidence-file').setInputFiles(image)
  await expect(page.getByRole('button', { name: 'Check 1 new photo', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Check 1 new photo', exact: true }).click()
  await expect(page.getByLabel('Literal serial number')).toHaveValue('001ESY-AB9')
  await page.getByLabel('1.8.0 reading · kWh').fill('48312.8')
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Confirm values & photo', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Complete visit', exact: true })).toBeDisabled()
  // A photo/AI success never marks unvisited rooms as walked.
  await page.locator('[data-view="walk"]').click()
  for (const row of await page.locator('.room-directory [data-action="room"]').all()) {
    await row.click()
    await page.getByRole('button', { name: '✓ Room walked', exact: true }).click()
  }
  await page.getByRole('button', { name: 'Departure check ↗' }).click()
  await expect(page.getByRole('button', { name: 'Complete visit', exact: true })).toBeEnabled()
  await page.getByRole('button', { name: 'Complete visit', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Visit completed ✓', exact: true })).toBeDisabled()
  const record = await storageRecord(page)
  expect(record.document.devices[0].photos.meter.values).toEqual({ serial: '001ESY-AB9', reading: '48312.8' })
  expect(record.document.completedAt).toBeTruthy()
  // Navigation and unchanged sync do not reopen the completed visit.
  await page.locator('[data-view="walk"]').click()
  await page.locator('[data-view="check"]').click()
  await expect(page.getByRole('button', { name: 'Visit completed ✓', exact: true })).toBeDisabled()
  expect((await storageRecord(page)).document.completedAt).toBe(record.document.completedAt)
  // Replacement reopens the visit and cannot inherit a confirmation.
  await page.locator('.review-photo').last().getByRole('button', { name: 'Retake photo' }).click()
  await page.locator('#evidence-file').setInputFiles(image)
  await expect(page.getByRole('button', { name: 'Complete visit', exact: true })).toBeDisabled()
  await expect.poll(async () => (await storageRecord(page)).document.completedAt).toBeNull()
  expect(errors).toEqual([])
  await page.screenshot({ path: 'test-results/atlas-ipad-check.png', fullPage: true })
})

test('a rejected upload can retry the corrected document rather than an obsolete snapshot', async ({ page }) => {
  await setup(page)
  const uploads = []
  let reject = true
  await page.route('**/api/survey/visits/*', async route => {
    if (route.request().method() !== 'PUT') return route.continue()
    uploads.push(route.request().postDataJSON())
    if (reject) return route.fulfill({ status: 422, json: { error: 'Fixture rejected this snapshot.' } })
    return route.fulfill({ json: { version: uploads.at(-1).expectedVersion + 1 } })
  })
  await page.getByRole('button', { name: '↥ Sync now', exact: true }).click()
  await expect.poll(async () => (await storageRecord(page)).error).toBe('Fixture rejected this snapshot.')
  await meter(page, 'Corrected meter')
  reject = false
  await page.getByRole('button', { name: '↥ Sync now', exact: true }).click()
  await expect(page.locator('#connection')).toContainText('Synced')
  expect(uploads.at(-1).document.devices[0].name).toBe('Corrected meter')
  expect(uploads.at(-1).saveId).not.toBe(uploads[0].saveId)
})

test('one visit keeps recording across spatial navigation and restores audio after offline reload', async ({ page, context }) => {
  const errors = await setup(page)
  await meter(page, 'Shared meter')
  await page.locator('[data-view="conversation"]').click()
  const visit = page.frameLocator('#conversation-host iframe')
  await expect(visit.getByRole('heading', { name: 'Home site survey', exact: true })).toBeVisible()
  await visit.getByRole('button', { name: 'Start recording', exact: true }).click()
  await visit.getByRole('button', { name: 'Everyone agrees. Start recording' }).click()
  await expect(page.locator('#capture-status')).toBeVisible()
  await page.locator('[data-view="walk"]').click()
  await expect(page.locator('.room-directory')).toBeVisible()
  await expect(page.locator('#capture-status')).toBeVisible()
  await page.locator('[data-view="handover"]').click()
  await expect(visit.getByRole('heading', { name: 'Planner handover', exact: true })).toBeVisible()
  await expect(visit.getByRole('heading', { name: 'Room and meter evidence' })).toBeVisible()
  await expect(visit.getByText('Shared meter · position confirmed', { exact: false })).toBeVisible()
  await page.locator('#capture-status [data-action="stop-capture"]').click()
  await expect.poll(async () => (await storageRecord(page)).document.conversation?.recordings[0]?.audioData).toMatch(/^data:audio\//)
  const saved = (await storageRecord(page)).document
  expect(saved.conversation.id).toBe(saved.id)
  await page.reload()
  await page.locator('[data-view="conversation"]').click()
  await expect(visit.getByLabel('Download Visit recording 1')).toBeVisible()
  await page.evaluate(() => navigator.serviceWorker.ready)
  await expect.poll(() => page.evaluate(async () => Boolean(await caches.match('/api/bootstrap')))).toBe(true)
  await context.setOffline(true)
  await page.reload()
  await page.locator('[data-view="conversation"]').click()
  await expect(visit.getByLabel('Download Visit recording 1')).toBeVisible()
  expect(errors).toEqual([])
})

test('multiple meters keep their own evidence; stale cloud writes preserve local edits', async ({ page, browser }) => {
  const errors = await setup(page)
  await meter(page, 'Meter A'); await capture(page, 'meter')
  await meter(page, 'Meter B')
  expect((await storageRecord(page)).document.devices.map(d => Boolean(d.photos.meter))).toEqual([true, false])
  await page.getByRole('button', { name: '↥ Sync now', exact: true }).click()
  await expect(page.locator('#connection')).toContainText('Synced')
  const record = await storageRecord(page)
  const second = await browser.newContext({ serviceWorkers: 'block' })
  const remote = await second.newPage()
  await remote.goto(`/survey?visit=${record.document.id}`)
  await expect(remote.locator('.equipment-list')).toContainText('Meter B')
  await remote.getByRole('button', { name: 'Meter B', exact: false }).first().click()
  await remote.locator('[data-action="edit-device"]').click()
  await remote.getByLabel('Meter label').fill('Renamed on iPad')
  await remote.getByRole('button', { name: 'Save meter', exact: true }).click()
  await remote.getByRole('button', { name: '↥ Sync now', exact: true }).click()
  await expect(remote.locator('#connection')).toContainText('Synced')
  await page.locator('[data-action="edit-device"]').click()
  await page.getByLabel('Meter label').fill('Offline phone edit')
  await page.getByRole('button', { name: 'Save meter', exact: true }).click()
  await page.getByRole('button', { name: '↥ Sync now', exact: true }).click()
  await expect(page.locator('#connection')).toContainText('Cloud conflict')
  expect((await storageRecord(page)).document.devices[1].name).toBe('Offline phone edit')
  const cloud = await page.request.get(`/api/survey/visits/${record.document.id}`)
  expect((await cloud.json()).document.devices[1].name).toBe('Renamed on iPad')
  expect(errors).toEqual([])
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: 'test-results/atlas-phone-spaces.png', fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await second.close()
})

test('AI plan proposal stays editable and unconfirmed; room drawing works with touch-size controls', async ({ page }) => {
  const errors = await setup(page)
  await page.getByRole('button', { name: 'Edit layout', exact: true }).click()
  await page.route('**/api/survey/plan', route => route.fulfill({ json: { floorName: 'Ground floor', rooms: [{ name: 'AI proposed store', x: 10, y: 10, width: 20, depth: 20 }] } }))
  await page.getByRole('button', { name: 'Upload plan', exact: true }).click()
  await page.locator('#plan-file').setInputFiles(image)
  await expect(page.getByRole('button', { name: 'AI room proposal' })).toBeEnabled()
  await page.getByRole('button', { name: 'AI room proposal' }).click()
  await page.getByRole('button', { name: 'Add proposed rooms' }).click()
  await expect(page.locator('.room-directory')).toContainText('AI proposed store')
  expect((await storageRecord(page)).document.layoutConfirmed).toBe(false)
  await page.getByRole('button', { name: '+ Draw room' }).click()
  await page.locator('#plan-editor').scrollIntoViewIfNeeded()
  const box = await page.locator('#plan-editor').boundingBox()
  await page.mouse.move(box.x + box.width * .4, box.y + box.height * .4)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * .6, box.y + box.height * .6, { steps: 6 })
  await page.mouse.up()
  await page.getByLabel('Room name', { exact: true }).fill('Hand-drawn room')
  await page.getByRole('button', { name: 'Save room', exact: true }).click()
  await expect(page.locator('.room-directory')).toContainText('Hand-drawn room')
  await page.setViewportSize({ width: 1024, height: 768 })
  await page.getByRole('button', { name: 'Close plan editor' }).click()
  await page.screenshot({ path: 'test-results/atlas-ipad-spaces.png', fullPage: true })
  expect(errors).toEqual([])
})
