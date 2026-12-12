import { test, expect } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import AdmZip from 'adm-zip'
import { startVisit } from './helpers.mjs'
import { guide } from '../public/visit.mjs'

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
  // These tests pick named files (the hand labels match by file name), so the browser has no live camera here:
  // the one capture button falls back to the file input with capture="environment" (camera.spec.mjs covers the camera).
  await page.addInitScript(() => Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true }))
  await page.route(url => !['127.0.0.1', 'localhost'].includes(url.hostname), route => route.abort())
  await page.route('**/api/bootstrap', async route => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...await response.json(), connected: false, visionAvailable: false, transcription: null } })
  })
}

// The guided Photos step of a fresh visit.
// The Talk step's gate (talk.mjs) has its own tests; these tests start at the Photos step of an empty visit.
async function openTalkGate(page) {
  await page.route('**/talk.mjs', async route => {
    const response = await route.fetch()
    const body = (await response.text()).replace(/export const talkReady = [^\n]*/, 'export const talkReady = () => ({ ok: true, transcript: true, open: [] })')
    await route.fulfill({ response, body })
  })
}

async function photoStep(page, name) {
  await openTalkGate(page)
  await offline(page)
  await page.goto('/#home')
  await startVisit(page)
  await page.getByLabel('Customer name').fill(name)
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByRole('button', { name: /Let’s start/ }).click()
  await page.goto('/#guide/2')
  await expect(page.getByRole('heading', { name: 'The photos' })).toBeVisible()
}

// Pick a file through the button the person taps, as on a phone.
async function take(page, button, files) {
  const chooser = page.waitForEvent('filechooser')
  await button.click()
  await (await chooser).setFiles(files)
}
// A photo for one subject: tap its row (status only) to see the example, then the example's capture button.
async function takeFor(page, title, files) {
  await row(page, title).getByRole('button').click()
  await take(page, page.locator('#dialog').getByRole('button', { name: 'Capture photo' }), files)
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
  // One capture button; without a live camera it opens the phone camera (file input) and is tied to no slot.
  await expect(page.locator('.guide-photo [data-action="photo"]')).toHaveCount(0)
  await expect(page.locator('#photo-input')).toHaveAttribute('capture', 'environment')
  await take(page, page.locator('.guide-capture').getByRole('button', { name: 'Take photo' }), photoFile(19))
  await expect(card(page)).toContainText('Accepted')
  await expect(card(page)).toContainText('In: Meter cabinet')
  await expect(card(page).locator('.verdict-msg')).toHaveText('Meter cabinet, accepted. Read: Screw-in fuses, Wooden board, Ferraris (rotating disc).')
  await expect(row(page, 'Meter cabinet')).toHaveClass(/done/)
  await expect(page.locator('.guide-lead')).toContainText('1 of 6 needed photos done')
  // The gallery works the same way; a photo no needed slot matches waits for the person.
  await take(page, page.locator('.guide-capture').getByRole('button', { name: 'Choose from gallery' }), photoFile(36))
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
  await takeFor(page, 'Electricity meter', photoFile(15))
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
  await takeFor(page, 'Electricity meter', await tilted(page, 11))
  await expect(card(page)).toContainText('Needs a new photo')
  await expect(card(page).locator('.verdict-msg')).toHaveText('This is the electricity meter, good, but it is tilted. Please take it again.')
  await expect(card(page).getByRole('button', { name: 'Take again' })).toHaveClass(/primary/)
  await expect(card(page).getByRole('button', { name: 'Use anyway' })).toBeVisible()
  await expect(row(page, 'Electricity meter')).toContainText('Needs a new photo')

  // A roof photo for the cabinet stays rejected, for the record.
  await takeFor(page, 'Meter cabinet', photoFile(15))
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
  await takeFor(page, 'Electricity meter', await tilted(page, 11))
  await expect(card(page)).toContainText('Needs a new photo')
  await take(page, card(page).getByRole('button', { name: 'Take again' }), photoFile(11))
  await expect(card(page)).toContainText('Accepted')
  await expect(row(page, 'Electricity meter')).toHaveClass(/done/)
  await page.goto('/#photos')
  await expect(page.getByRole('region', { name: 'Rejected photos' })).toHaveCount(0)
  await expect(page.locator('.photo-grid .verdict')).toHaveCount(1)
})

// A challenge photo under another file name: offline, nothing can check what it shows.
const renamed = (index, name) => ({ name, mimeType: 'image/jpeg', buffer: images.readFile(entries[index]) })
// A plain grey photo: no detail at all, so the image measures call it blurred. No label, no slot.
async function blank(page) {
  const data = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 400, height: 300 })
    const context = canvas.getContext('2d'); context.fillStyle = '#888'; context.fillRect(0, 0, 400, 300)
    return canvas.toDataURL('image/jpeg', .9)
  })
  return { name: 'blank.jpeg', mimeType: 'image/jpeg', buffer: Buffer.from(data.split(',')[1], 'base64') }
}

test('"Take again" on a wrong-subject photo keeps it, so it can still be moved where it belongs', async ({ page }) => {
  await photoStep(page, 'Wrong then right')
  await takeFor(page, 'Electricity meter', photoFile(15))
  await expect(card(page)).toContainText('Wrong subject')
  await take(page, card(page).getByRole('button', { name: 'Take again' }), photoFile(11))
  await expect(card(page)).toContainText('Accepted')
  await expect(row(page, 'Electricity meter')).toHaveClass(/done/)
  await page.goto('/#photos')
  const rejected = page.getByRole('region', { name: 'Rejected photos' })
  await expect(rejected.locator('h2')).toHaveText('Rejected (1)')
  await expect(rejected).toContainText('This looks like a roof')
  await expect(rejected.getByRole('button', { name: 'Move to Roof overview' })).toBeVisible()
})

test('"Use anyway" needs a slot: a refused photo with none offers the slot choice instead', async ({ page }) => {
  await photoStep(page, 'No slot')
  await take(page, page.locator('.guide-capture').getByRole('button', { name: 'Take photo' }), await blank(page))
  await expect(card(page)).toContainText('Needs a new photo')
  await expect(card(page)).toContainText('No slot yet')
  await expect(card(page).getByRole('button', { name: 'Use anyway' })).toHaveCount(0)
  await card(page).getByLabel('Use it for').selectOption({ label: 'Roof overview' })
  await card(page).getByRole('button', { name: 'Use', exact: true }).click()
  await expect(card(page)).toContainText('Used anyway')
  await expect(card(page)).toContainText('In: Roof overview')
  await expect(row(page, 'Roof overview')).toHaveClass(/done/)
})

test('reassigning an accepted photo in the photo dialog moves it everywhere: card, guide row and slot board', async ({ page }) => {
  await photoStep(page, 'Reassign')
  await take(page, page.locator('.guide-capture').getByRole('button', { name: 'Take photo' }), photoFile(19))
  await expect(card(page)).toContainText('In: Meter cabinet')
  await card(page).locator('.verdict-thumb').click()
  const form = page.locator('#photo-form')
  const roof = await form.locator('select[name=slot] option', { hasText: guide.roof.field }).first().getAttribute('value')
  await form.locator('select[name=slot]').selectOption(roof)
  await form.locator('input[name=confirmed]').check()
  await form.getByRole('button', { name: 'Confirm and assign' }).click()
  await expect(card(page)).toContainText('Placed by you')
  await expect(card(page)).toContainText('In: Roof overview')
  await expect(row(page, 'Roof overview')).toHaveClass(/done/)
  await expect(row(page, 'Meter cabinet')).not.toHaveClass(/done/)
  await page.goto('/#photos')
  await expect(page.locator('.slot').filter({ hasText: guide.roof.field })).toHaveClass(/filled/)
  await expect(page.locator('.slot').filter({ hasText: guide.cabinet.field })).not.toHaveClass(/filled/)
})

test('offline, a renamed photo is not checked: it waits for a person in the guide, the review and the handover', async ({ page }) => {
  await photoStep(page, 'Unchecked')
  await takeFor(page, 'Roof tile', renamed(0, 'IMG_1234.jpeg'))
  await expect(card(page)).toContainText('Added, not checked')
  await expect(row(page, 'Roof tile')).toHaveClass(/warn/)
  await expect(row(page, 'Roof tile')).toContainText('Added, not checked')
  await expect(page.locator('.guide-lead')).toContainText('0 of 6 needed photos done')
  // The latest photo's card survives a reload.
  await page.reload()
  await expect(card(page)).toContainText('Added, not checked')
  // Review: one line, to the Photos page.
  await page.getByRole('button', { name: 'Continue to review' }).click()
  await expect(page.locator('.guide-photo-line a')).toHaveText('1 photo is not checked')
  await expect(page.locator('.guide-photo-line a')).toHaveAttribute('href', '#photos')
  await page.goto('/#handover')
  await expect(page.locator('.unchecked-photos')).toContainText('IMG_1234.jpeg')
  await expect(page.locator('.unchecked-photos')).toContainText('not checked')
  // One tap confirms it.
  await page.goto('/#guide/2')
  await card(page).getByRole('button', { name: 'Yes, it shows this' }).click()
  await expect(card(page)).toContainText('Accepted')
  await expect(row(page, 'Roof tile')).toHaveClass(/done/)
  await page.goto('/#handover')
  await expect(page.locator('.unchecked-photos')).toHaveCount(0)
})

test('Review: photos that still need a decision get one line to the Photos page', async ({ page }) => {
  await photoStep(page, 'Decide')
  await takeFor(page, 'Electricity meter', photoFile(15))
  await take(page, page.locator('.guide-capture').getByRole('button', { name: 'Choose from gallery' }), photoFile(36))
  await expect(card(page)).toContainText('Please confirm')
  await expect(card(page).locator('.verdict-msg')).not.toContainText('Which photo is it?')
  await page.getByRole('button', { name: 'Continue to review' }).click()
  await expect(page.locator('.guide-photo-line a')).toHaveText('2 photos need your decision')
  await page.locator('.guide-photo-line a').click()
  await expect(page.getByRole('region', { name: 'Rejected photos' })).toBeVisible()
})

test('German: the override reason, the slot names and the move list are German', async ({ page }) => {
  await photoStep(page, 'Deutsch')
  await page.locator('.lang-switch').getByRole('button', { name: 'DE', exact: true }).click()
  await page.locator('.guide-photo [data-role="meter"]').click()
  await take(page, page.locator('#dialog [data-action="photo"][data-role="meter"]'), await tilted(page, 11))
  await expect(card(page).locator('.verdict-msg')).toHaveText('Das ist der Stromzähler, gut, aber es ist schief aufgenommen. Bitte noch einmal fotografieren.')
  await card(page).locator('[data-action="photo-use-anyway"]').click()
  await expect(card(page).locator('.verdict-msg')).toHaveText('Von Ihnen bestätigt trotz: es ist schief aufgenommen.')
  await page.locator('.guide-photo [data-role="cabinet"]').click()
  await take(page, page.locator('#dialog [data-action="photo"][data-role="cabinet"]'), photoFile(15))
  await expect(card(page).locator('.verdict-msg')).toHaveText('Das ist vermutlich ein Dach, nicht der Zählerschrank (Sicherheit 90 %). Es passt zu „Dachübersicht“.')
  // The move list: guide subjects by their short name, other slots by their German checklist title.
  const options = await card(page).locator('select[name=slot] option').allTextContents()
  expect(options).toContain('Dachübersicht')
  expect(options).toContain('Stellfläche für das Gerüst')
  expect(options.filter(text => /[A-Z][a-z]+ [a-z]+ /.test(text) && /\b(the|of|and)\b/.test(text))).toEqual([])
  // The handover in German: the slot is named in German, the override reason too.
  await page.goto('/#handover')
  await page.locator('.segmented').getByRole('button', { name: 'Deutsch' }).click()
  await expect(page.locator('.rejected-photos')).toContainText('Für: Zählerschrank. Das ist vermutlich ein Dach')
  await expect(page.locator('.rejected-photos')).toContainText('Von Ihnen bestätigt trotz: es ist schief aufgenommen.')
})

test('tilt: every straight-on challenge photo reads upright, and turned by 8, 12 or 20 degrees reads tilted', async ({ page }) => {
  await offline(page)
  await page.goto('/')
  // Cabinets, connection boxes and meters with a hand label (the dark connection box, 45, reads as dark first).
  const straight = [2, 5, 11, 16, 18, 19, 20, 22, 29, 30, 34, 35, 42, 44]
  const found = await page.evaluate(async list => {
    const { imageMeasures, measuredIssues, measureSide } = await import('/photo-review.mjs')
    const out = {}
    for (const index of list) {
      const image = new Image(); image.src = '/photo/' + index; await image.decode()
      out[index] = {}
      for (const degrees of [0, 8, -8, 12, -12, 20, -20]) {
        // The photo turned, zoomed so no blank corner shows, as a phone held at an angle would take it.
        const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height })
        const context = canvas.getContext('2d')
        const r = degrees * Math.PI / 180, zoom = Math.abs(Math.cos(r)) + Math.max(image.width / image.height, image.height / image.width) * Math.abs(Math.sin(r))
        context.translate(image.width / 2, image.height / 2); context.rotate(r); context.scale(zoom, zoom); context.drawImage(image, -image.width / 2, -image.height / 2)
        // The same small grey copy as the app reads (app.mjs photoData).
        const shrink = Math.min(1, measureSide / Math.max(image.width, image.height))
        const width = Math.round(image.width * shrink), height = Math.round(image.height * shrink)
        const small = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d', { willReadFrequently: true })
        small.drawImage(canvas, 0, 0, width, height)
        const pixels = small.getImageData(0, 0, width, height).data
        const measures = imageMeasures(Array.from({ length: width * height }, (_, i) => .2126 * pixels[i * 4] + .7152 * pixels[i * 4 + 1] + .0722 * pixels[i * 4 + 2]), width, height)
        out[index][degrees] = measuredIssues(measures).join()
      }
    }
    return out
  }, straight)
  for (const index of straight) {
    expect(found[index][0], 'photo ' + index + ' as taken').toBe('')
    for (const degrees of [8, -8, 12, -12, 20, -20]) expect(found[index][degrees], 'photo ' + index + ' turned ' + degrees).toBe('tilted')
  }
})
