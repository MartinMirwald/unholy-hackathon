import { test, expect } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import AdmZip from 'adm-zip'
import { startVisit } from './helpers.mjs'

// The demo story from the challenge brief, end to end in a browser, offline:
// 1. a visit happens, 2. the checklist fills itself, 3. gaps and conflicts are flagged, fixed, and the
// checklist updates. No API key is used: photos are read by our labels, or by a stubbed photo step.

const root = fileURLToPath(new URL('..', import.meta.url))
const images = new AdmZip(join(root, '2026_12_11_munich_csse_Hackathon', 'Hackathon Images (1).zip'))
const entries = images.getEntries().filter(entry => entry.entryName.startsWith('Hackathon Images/') && entry.name.endsWith('.jpeg'))
const folder = mkdtempSync(join(tmpdir(), 'reonic-photos-'))
const photoFile = index => {
  images.extractEntryTo(entries[index], folder, false, true)
  return join(folder, entries[index].name)
}

async function offline(page, overrides = {}) {
  await page.route(url => !['127.0.0.1', 'localhost'].includes(url.hostname), route => route.abort())
  await page.route('**/api/bootstrap', async route => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...await response.json(), connected: false, visionAvailable: false, transcription: null, ...overrides } })
  })
}
const field = (page, title) => page.locator('details.check-item').filter({ has: page.locator('summary b', { hasText: new RegExp('^' + title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$') }) }).first()

test('a visit happens, the checklist fills itself, a conflict is flagged and fixed, the result is exported', async ({ page }) => {
  await offline(page)
  await page.goto('/#visit')
  await expect(page.locator('#main')).toHaveAttribute('aria-busy', 'false')

  // 1. A visit happens: photos and a transcript go in.
  await page.goto('/#home')
  await page.getByRole('button', { name: 'See a demo' }).click()
  await page.getByRole('button', { name: /^Visit 1/ }).click()
  const pipeline = page.getByRole('region', { name: 'Pipeline progress' })
  await expect(pipeline.getByRole('heading')).toHaveText('Checklist filled from this visit')
  await expect(pipeline.locator('li.done')).toHaveCount(4)
  await expect(pipeline).toContainText('9 of 9 photos')

  // 2. The checklist fills itself, with evidence. A flag names what is easy to overlook.
  await expect(page.locator('#priorities')).toContainText('Review meter cabinet replacement')
  await expect(page.locator('#priorities')).toContainText('photos taken on site but not uploaded')
  await page.locator('.record-tabs a[href=\"#checklist\"]').first().click()
  const tile = field(page, 'Tile type')
  await expect(tile.locator('summary small')).toHaveText('Frankfurt pan tile')
  await tile.locator('summary').click()
  await expect(tile.locator('.evidence.superseded')).toContainText('beaver tails')
  await expect(tile.locator('.evidence img')).toBeVisible()
  await expect(field(page, 'Meter number').locator('summary small')).toHaveText('1ESY1161204937')
  await expect(field(page, "Consultant's signature").locator('summary small')).toHaveText('Left empty: a person signs')

  // 3. A second source disagrees: an email gives another timeline. Flagged, fixed by the user, the checklist updates.
  const timeline = field(page, 'When should the project be carried out?')
  await expect(timeline.locator('summary .pill').last()).toHaveText('filled')
  await page.locator('.record-tabs a[href=\"#conversation\"]').first().click()
  await page.getByRole('button', { name: 'Add an email' }).click()
  await page.getByLabel('Message').fill('In 2-3 months would suit us after all.')
  await page.getByRole('button', { name: 'Add and analyze' }).click()
  // A new source that contradicts an answer takes the consultant straight to the conflict.
  await expect(page.locator('.change-banner')).toContainText('1 checklist field updated')
  await expect(page.getByRole('button', { name: /Conflicts/ })).toBeVisible()
  await expect(timeline.locator('summary .pill').last()).toHaveText('conflict')
  await expect(timeline.locator('summary .pill.blue')).toHaveText('updated')
  await expect(timeline.locator('.note')).toContainText('Sources disagree')
  await timeline.getByRole('button', { name: /In 2-3 months/ }).click()
  await expect(timeline.locator('summary .pill').last()).toHaveText('filled')
  await expect(timeline.locator('summary small')).toHaveText('In 2-3 months')

  // Add a photo to an empty slot from the checklist: the slot fills.
  const scaffolding = field(page, 'Scaffolding area')
  await expect(scaffolding.locator('summary small')).toHaveText('Photo mentioned, not uploaded')
  await scaffolding.locator('summary').click()
  await scaffolding.getByRole('button', { name: 'Import from library' }).click()
  await page.locator('#photos-input').setInputFiles(photoFile(33))
  await expect(scaffolding.locator('summary .pill').last()).toHaveText('filled')

  // Export in the format from the challenge brief.
  await page.getByRole('button', { name: 'Export JSON' }).click()
  const output = JSON.parse(await page.locator('#export-json').textContent())
  const answers = Object.values(output.items)
  expect(answers.find(entry => entry.title === 'Meter cabinet replacement')).toMatchObject({ value: 'Yes', status: 'filled' })
  expect(answers.find(entry => entry.title === 'When should the project be carried out?').evidence[0]).toEqual({ type: 'correction', by: 'consultant' })
  expect(answers.filter(entry => entry.type === 'Signature').every(entry => entry.value === null)).toBe(true)
  expect(output.flags.some(flag => flag.level === 'high')).toBe(true)
})

test('unsorted photos go in together; the asbestos roof and the half-timbered house are flagged', async ({ page }) => {
  await offline(page)
  await page.goto('/#visit')
  await page.goto('/#home')
  await startVisit(page)
  await page.getByLabel('Customer name').fill('Batch import')
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  // A new visit opens the guided flow; these tests work on the record pages.
  await page.goto('/#visit')
  await page.locator('#photos-input').setInputFiles([25, 27, 19, 35, 20].map(photoFile))
  const pipeline = page.getByRole('region', { name: 'Pipeline progress' })
  await expect(pipeline).toContainText('5 of 5 photos')
  await expect(pipeline.getByRole('heading')).toHaveText('Checklist filled from this visit')
  const flags = page.locator('#priorities')
  await expect(flags).toContainText('Possible asbestos roof')
  await expect(flags).toContainText('Check heritage protection')
  await expect(flags).toContainText('Review meter cabinet replacement')
  await expect(flags).toContainText('Retake the meter photo')
  await page.locator('.record-tabs a[href=\"#photos\"]').first().click()
  await expect(page.locator('.slot.filled')).toHaveCount(3)
  // The glare on the meter photo: refused with the reason, kept under "Rejected" for the consultant to decide.
  await expect(page.getByRole('region', { name: 'Rejected photos' }).locator('.verdict').filter({ hasText: 'Needs a new photo' })).toHaveCount(1)
})

test('another checklist built from the same blocks is filled by the same pipeline', async ({ page }) => {
  await offline(page)
  await page.goto('/#visit')
  await page.goto('/#home')
  await page.getByRole('button', { name: 'See a demo' }).click()
  await page.getByRole('button', { name: /^Visit 1/ }).click()
  await expect(page.getByRole('region', { name: 'Pipeline progress' }).getByRole('heading')).toHaveText('Checklist filled from this visit')
  await page.locator('.record-tabs a[href=\"#checklist\"]').first().click()
  await page.getByRole('button', { name: 'Other checklist' }).click()
  await page.getByRole('button', { name: 'Try: electrical pre-check' }).click()
  await expect(page.locator('.page-head p')).toContainText('Electrical pre-check')
  await expect(field(page, 'Meters need merging?').locator('summary small')).toHaveText('Yes')
  // Shown only because the meters are merged.
  await expect(field(page, 'If meters are merged: both meter numbers').locator('summary small')).toContainText('1ESY1161204937 + 1EMH0015882306')
  // Correct the answer to No: the conditional item disappears.
  await field(page, 'Meters need merging?').locator('summary').click()
  await field(page, 'Meters need merging?').getByRole('button', { name: 'Correct answer' }).click()
  await page.locator('#edit-form select').selectOption('No')
  await page.getByRole('button', { name: 'Save correction' }).click()
  await expect(field(page, 'If meters are merged: both meter numbers')).toHaveCount(0)
})

test('with the photo step switched on: the reading fills answers, an unclear photo waits for one confirmation', async ({ page }) => {
  await offline(page, { visionAvailable: true })
  const bodies = []
  const replies = [
    { status: 'accepted', role: 'cabinet', slots: null, quality: [], findings: { caption: 'Old meter cabinet', confidence: .8, facts: { fuseType: 'Screw-in fuses', board: 'Wooden board', meterType: 'Ferraris (rotating disc)' }, suggested: [] } },
    { status: 'confirm', role: '', slots: [], quality: [{ en: 'This looks like “Heat pump location outdoors”. Confirm the slot to attach it.', de: '' }], findings: { caption: 'Lawn beside the house', confidence: .6, facts: {}, suggested: null } },
  ]
  await page.goto('/#visit')
  await expect(page.locator('#main')).toHaveAttribute('aria-busy', 'false')
  const boot = await (await page.request.get('/api/bootstrap')).json()
  const slotId = title => boot.fields.find(item => item.title === title).id
  replies[0].slots = [slotId('Photos of the meter cabinet')]
  replies[1].findings.suggested = [slotId('Heat pump location outdoors')]
  await page.route('**/api/analyze-photo', async route => {
    bodies.push(route.request().postDataJSON())
    await route.fulfill({ json: replies[bodies.length - 1] })
  })
  await page.goto('/#home')
  await startVisit(page)
  await page.getByLabel('Customer name').fill('Photo step')
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  // A new visit opens the guided flow; these tests work on the record pages.
  await page.goto('/#visit')

  await page.locator('#photos-input').setInputFiles(photoFile(19))
  await expect(page.locator('#priorities')).toContainText('Review meter cabinet replacement')
  expect(bodies[0].image).toMatch(/^data:image\/jpeg;base64,/)
  expect(bodies[0].visit).toBeTruthy()
  await page.locator('.record-tabs a[href=\"#checklist\"]').first().click()
  const cabinet = field(page, 'Meter cabinet replacement')
  await expect(cabinet.locator('summary small')).toHaveText('Yes')
  await cabinet.locator('summary').click()
  await expect(cabinet.locator('.evidence b').first()).toContainText('Old meter cabinet · AI photo reading · rule: screw-in fuses, meters on a wooden board')

  await page.locator('#photos-input').setInputFiles(photoFile(13))
  await page.locator('.record-tabs a[href=\"#photos\"]').first().click()
  const slot = page.locator('.slot').filter({ hasText: 'Heat pump location outdoors' })
  await expect(slot).toHaveClass(/suggested/)
  await expect(page.locator('.verdict').filter({ has: page.getByRole('button', { name: 'Open photo: Lawn beside the house' }) })).toContainText('Please confirm')
  await page.getByRole('button', { name: 'Open photo: Lawn beside the house' }).click()
  await expect(page.locator('#photo-form select')).toHaveValue(slotId('Heat pump location outdoors'))
  await page.locator('#photo-form input[name=confirmed]').check()
  await page.getByRole('button', { name: 'Confirm and assign' }).click()
  await expect(slot).toHaveClass(/filled/)
})
