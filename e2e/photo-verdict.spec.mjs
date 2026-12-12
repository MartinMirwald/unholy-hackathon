import { test, expect } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import AdmZip from 'adm-zip'
import { startVisit } from './helpers.mjs'

// The verdict on every photo in the guided visit, offline: our hand labels (matched by file name) say what
// a challenge photo shows, the browser's image measures add dark, blur and tilt. A person decides on every
// refused photo: take it again, use it anyway, move it, or delete it.

const root = fileURLToPath(new URL('..', import.meta.url))
const images = new AdmZip(join(root, '2026_12_11_munich_csse_Hackathon', 'Hackathon Images (1).zip'))
const entries = images.getEntries().filter(entry => entry.entryName.startsWith('Hackathon Images/') && entry.name.endsWith('.jpeg'))
const folder = mkdtempSync(join(tmpdir(), 'reonic-verdict-'))
const photoFile = index => {
  images.extractEntryTo(entries[index], folder, false, true)
  return join(folder, entries[index].name)
}

async function offline(page) {
  await page.route(url => !['127.0.0.1', 'localhost'].includes(url.hostname), route => route.abort())
  await page.route('**/api/bootstrap', async route => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...await response.json(), connected: false, visionAvailable: false, transcription: null } })
  })
}

// The guided Photos step of a fresh visit.
async function photoStep(page, name) {
  await offline(page)
  await page.goto('/#home')
  await startVisit(page)
  await page.getByLabel('Customer name').fill(name)
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByRole('button', { name: /Let’s start/ }).click()
  await page.getByRole('button', { name: 'Skip for now' }).click()
  await expect(page.getByRole('heading', { name: 'The photos' })).toBeVisible()
}

// Pick a file through the button the person taps, as on a phone.
async function take(page, button, files) {
  const chooser = page.waitForEvent('filechooser')
  await button.click()
  await (await chooser).setFiles(files)
}

// A challenge photo turned by 12 degrees, under its original file name: the label still says what it is.
async function tilted(page, index) {
  const data = await page.evaluate(async photo => {
    const image = new Image(); image.src = '/photo/' + photo; await image.decode()
    const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
    const context = canvas.getContext('2d')
    context.fillStyle = '#888'; context.fillRect(0, 0, canvas.width, canvas.height)
    context.translate(canvas.width / 2, canvas.height / 2); context.rotate(12 * Math.PI / 180); context.scale(1.3, 1.3)
    context.drawImage(image, -image.width / 2, -image.height / 2)
    return canvas.toDataURL('image/jpeg', .9)
  }, index)
  return { name: entries[index].name, mimeType: 'image/jpeg', buffer: Buffer.from(data.split(',')[1], 'base64') }
}

const card = page => page.locator('.guide-verdict .verdict')
const row = (page, title) => page.locator('.guide-photo').filter({ hasText: title })

test('guided step: a free photo is assigned to the slot it shows, and can be moved', async ({ page }) => {
  await photoStep(page, 'Free photo')
  // "Take photo" opens the camera and is tied to no slot.
  await expect(page.locator('#photo-input')).toHaveAttribute('capture', 'environment')
  await take(page, page.locator('.guide-free').getByRole('button', { name: 'Take photo' }), photoFile(19))
  await expect(card(page)).toContainText('Accepted')
  await expect(card(page)).toContainText('In: Meter cabinet')
  await expect(card(page).locator('.verdict-msg')).toHaveText('Meter cabinet, accepted. Read: Screw-in fuses, Wooden board, Ferraris (rotating disc).')
  await expect(row(page, 'Meter cabinet')).toHaveClass(/done/)
  await expect(page.locator('.guide-lead')).toContainText('1 of 6 needed photos done')
  // The gallery works the same way; a photo no needed slot matches waits for the person.
  await take(page, page.locator('.guide-free').getByRole('button', { name: 'Choose from gallery' }), photoFile(36))
  await expect(card(page)).toContainText('Please confirm')
  await expect(card(page).locator('.verdict-msg')).toContainText('no needed photo matches it')
  // The person moves it: "It is actually" the roof overview.
  await card(page).locator('select[name=slot]').selectOption({ label: 'Roof overview' })
  await card(page).getByRole('button', { name: 'Assign' }).click()
  await expect(card(page)).toContainText('Placed by you')
  await expect(row(page, 'Roof overview')).toHaveClass(/done/)
})

test('guided step: a roof photo for the meter slot is named and does not fill it', async ({ page }) => {
  await photoStep(page, 'Wrong subject')
  await take(page, page.getByRole('button', { name: 'Take photo: Electricity meter' }), photoFile(15))
  await expect(card(page)).toContainText('Wrong subject')
  await expect(card(page).locator('.verdict-msg')).toHaveText('This looks like a roof, not the electricity meter (confidence 90 %). It fits “Roof overview”.')
  await expect(row(page, 'Electricity meter')).toHaveClass(/warn/)
  await expect(row(page, 'Electricity meter')).toContainText('Needs a new photo')
  await expect(page.locator('.guide-lead')).toContainText('0 of 6 needed photos done')
  // It can go where it belongs.
  await card(page).getByRole('button', { name: 'Move to Roof overview' }).click()
  await expect(row(page, 'Roof overview')).toHaveClass(/done/)
  await expect(row(page, 'Electricity meter')).not.toHaveClass(/done/)
})

test('a tilted meter photo asks for a retake; "Use anyway" fills the slot with the marker; rejected photos stay visible', async ({ page }) => {
  await photoStep(page, 'Tilted meter')
  await take(page, page.getByRole('button', { name: 'Take photo: Electricity meter' }), await tilted(page, 11))
  await expect(card(page)).toContainText('Needs a new photo')
  await expect(card(page).locator('.verdict-msg')).toHaveText('This is the electricity meter, good, but it is tilted. Please take it again.')
  await expect(card(page).getByRole('button', { name: 'Take again' })).toHaveClass(/primary/)
  await expect(card(page).getByRole('button', { name: 'Use anyway' })).toBeVisible()
  await expect(row(page, 'Electricity meter')).toContainText('Needs a new photo')

  // A roof photo for the cabinet stays rejected, for the record.
  await take(page, page.getByRole('button', { name: 'Take photo: Meter cabinet' }), photoFile(15))
  await expect(card(page)).toContainText('Wrong subject')

  // Human override on the meter photo.
  await page.goto('/#photos')
  const rejected = page.getByRole('region', { name: 'Rejected photos' })
  await expect(rejected.locator('h2')).toHaveText('Rejected (2)')
  await expect(rejected).toContainText('it is tilted')
  await expect(rejected).toContainText('This looks like a roof, not the meter cabinet')
  await expect(page.locator('.slot').filter({ hasText: 'Photo of meter 1.8.0' })).toContainText('Needs a new photo')
  await rejected.locator('.verdict').filter({ hasText: 'tilted' }).getByRole('button', { name: 'Use anyway' }).click()
  await expect(rejected.locator('h2')).toHaveText('Rejected (1)')
  const used = page.locator('.photo-grid .verdict').filter({ hasText: 'Used anyway' })
  await expect(used.locator('.verdict-msg')).toHaveText('Confirmed by you despite: it is tilted.')
  await expect(page.locator('.slot').filter({ hasText: 'Photo of meter 1.8.0' })).toHaveClass(/filled/)

  // The checklist shows the marker as manual evidence; the handover lists the rejected photo with its reason.
  await page.goto('/#checklist')
  const meter = page.locator('details.check-item').filter({ has: page.locator('summary b', { hasText: /^Photo of meter 1\.8\.0/ }) }).first()
  await meter.locator('summary').click()
  await expect(meter.locator('.evidence b').first()).toContainText('confirmed by you despite: it is tilted')
  await expect(page.locator('details.check-item').filter({ has: page.locator('summary b', { hasText: /^Photos of the meter cabinet$/ }) }).locator('summary small')).toHaveText('No answer yet')
  await page.goto('/#handover')
  const handover = page.locator('.rejected-photos')
  await expect(handover).toContainText('wrong subject')
  await expect(handover).toContainText('This looks like a roof, not the meter cabinet')
  await expect(handover).toContainText('used anyway')
})

test('"Take again" replaces the refused photo', async ({ page }) => {
  await photoStep(page, 'Retake')
  await take(page, page.getByRole('button', { name: 'Take photo: Electricity meter' }), await tilted(page, 11))
  await expect(card(page)).toContainText('Needs a new photo')
  await take(page, card(page).getByRole('button', { name: 'Take again' }), photoFile(11))
  await expect(card(page)).toContainText('Accepted')
  await expect(row(page, 'Electricity meter')).toHaveClass(/done/)
  await page.goto('/#photos')
  await expect(page.getByRole('region', { name: 'Rejected photos' })).toHaveCount(0)
  await expect(page.locator('.photo-grid .verdict')).toHaveCount(1)
})
