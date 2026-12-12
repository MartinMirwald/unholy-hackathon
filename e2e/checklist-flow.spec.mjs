import { test, expect } from '@playwright/test'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import AdmZip from 'adm-zip'
import { recordWithConsent, startVisit } from './helpers.mjs'
import { finishPhotoReview, photoReadings, planPhotoReview } from '../public/photo-review.mjs'

// The demo story from the challenge brief, end to end in a browser, offline:
// 1. a visit happens, 2. the checklist fills itself, 3. gaps and conflicts are flagged, fixed, and the
// checklist updates. No API key is used: photos are read by our labels, or by a stubbed photo step.

const root = fileURLToPath(new URL('..', import.meta.url))
const images = new AdmZip(join(root, '2026_12_11_munich_csse_Hackathon', 'Hackathon Images (1).zip'))
const entries = images.getEntries().filter(entry => entry.entryName.startsWith('Hackathon Images/') && entry.name.endsWith('.jpeg'))
const photoFile = index => ({ name: entries[index].name, mimeType: 'image/jpeg', buffer: entries[index].getData() })

async function offline(page, overrides = {}) {
  await page.route(url => !['127.0.0.1', 'localhost'].includes(url.hostname), route => route.abort())
  await page.route('**/api/bootstrap', async route => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...await response.json(), connected: false, visionAvailable: false, transcription: null, ...overrides } })
  })
}
const field = (page, title) => page.locator('details.check-item').filter({ has: page.locator('summary b', { hasText: new RegExp('^' + title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$') }) }).first()

test('a heating overview is kept before analysis, and stays available in planner handover after a retake', async ({ page }) => {
  await offline(page, { visionAvailable: true })
  await page.goto('/#home')
  await startVisit(page)
  // Unique: records are also saved online, on a server shared by every test run.
  const customerName = 'Basement context ' + Date.now()
  await page.getByLabel('Customer name').fill(customerName)
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.waitForURL('**/#guide/0')
  await page.goto('/#photos')

  let release
  const waiting = new Promise(resolve => { release = resolve })
  await page.route('**/api/analyze-photo', async route => {
    await waiting
    await route.fulfill({ json: { status: 'retake', role: 'heating', slots: [], quality: [{ en: 'Take a separate close-up of the nameplate.' }],
      findings: { caption: 'Basement heating overview', confidence: .8, facts: {}, suggested: [], visibleText: ['Existing heating system'] } } })
  })
  await page.route('**/api/investigate-photo', route => route.fulfill({ json: {
    observations: ['A heating appliance and flue are visible.'], concerns: [], research: [], searchStatus: 'not-needed',
  } }))
  await page.locator('#photos-input').setInputFiles(photoFile(39))
  await expect(page.locator('.photo-card').getByText('Checking photo…')).toBeVisible()
  await expect(page.locator('.photo-card').getByText('Saved as visit context')).toBeVisible()
  const checked = page.waitForResponse('**/api/analyze-photo')
  release()
  await checked
  // The verdict decides (a new photo is needed); the check's own reason says what to take next. It fills no slot.
  const card = page.locator('.verdict').filter({ has: page.getByRole('button', { name: 'Open photo: Basement heating overview' }) })
  await expect(card).toContainText('Take a separate close-up of the nameplate.')
  await expect(page.locator('.slot.filled')).toHaveCount(0)
  await card.getByRole('button', { name: 'Open photo: Basement heating overview' }).click()
  await expect(page.getByRole('dialog').getByText('A heating appliance and flue are visible.')).toBeVisible()
  await page.getByLabel('Context note').fill('Heating room layout for the planner.')
  await page.getByRole('button', { name: 'Save note' }).click()
  await expect(page.locator('#toast')).toContainText('Context note saved.')
  await page.reload()
  await page.goto('/#customers')
  await page.locator('[data-action="open-record"]').filter({ hasText: customerName }).click()
  await page.locator('.record-tabs a[href="#handover"]').click()
  const context = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Visit photo context' }) })
  await expect(context.getByText('Heating room layout for the planner.')).toBeVisible()
  await expect(context.getByText('A heating appliance and flue are visible.')).toBeVisible()
  await expect(context.getByRole('img', { name: 'Basement heating overview' })).toBeVisible()
})

test('a readable display can be confirmed directly from its incomplete meter checklist row', async ({ page }) => {
  const title = 'Photo of meter 1.8.0 (readable meter number and reading)'
  await offline(page, { visionAvailable: true })
  await page.goto('/#checklist')
  const boot = await (await page.request.get('/api/bootstrap')).json()
  const slot = boot.fields.find(item => item.title === title).id
  const observation = {
    role: 'meter', clarity: 'clear', issues: [], markers: ['electricity_meter', 'consumption_180_and_value'],
    readings: { meterReading: { value: '48312.7', confidence: .95 } },
  }
  await page.route('**/api/analyze-photo', route => route.fulfill({ json: {
    ...planPhotoReview(observation, 'meter'), readings: photoReadings(observation),
    meterText: { meterReading: { value: '48312.7', status: 'review', alternative: '48312.1' } },
    findings: { caption: 'Meter display close-up', confidence: .95, facts: { meterReading: '48312.7' }, suggested: [slot] },
  } }))
  await page.goto('/#home')
  await startVisit(page)
  await page.getByLabel('Customer name').fill('Meter evidence')
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.waitForURL('**/#guide/0')
  await page.goto('/#visit')
  await page.locator('#photos-input').setInputFiles(photoFile(11))
  await page.locator('.record-tabs a[href="#checklist"]').first().click()

  const row = field(page, title)
  // The display alone is not enough for this slot: the verdict asks for a new photo, so the slot stays open.
  await expect(row.locator('summary')).toContainText('missing')
  await row.locator('summary').click()
  await expect(row.getByText(/Keep this close-up/)).toBeVisible()
  await row.getByRole('button', { name: 'Review photo' }).click()
  await page.getByLabel('Link as context for').selectOption(slot)
  await page.getByRole('button', { name: 'Save context link' }).click()
  await expect(page.locator('#toast')).toContainText('Context link saved.')
  const readings = page.getByRole('dialog').locator('.summary-row').filter({ hasText: 'Meter reading 1.8.0' })
  await expect(readings).toContainText('48312.7')
  await readings.getByRole('button', { name: 'Yes', exact: true }).click()
  await expect(readings.getByRole('button', { name: 'Yes', exact: true })).toHaveAttribute('aria-pressed', 'true')
  // The confirmed reading is the consultant's decision; the photo slot still needs the serial number photo.
  await expect(row.locator('summary')).toContainText('missing')
  // Linked as context to this field (Deyan): the row lists it under the related context photos.
  await page.getByRole('button', { name: 'Close dialog' }).click()
  if (!await row.evaluate(node => node.open)) await row.locator('summary').click()
  await expect(row.getByText('Related context photos')).toBeVisible()
})

// Deyan's retake test on our verdict flow: the retake replaces the refused photo, is linked to it, targets its field,
// and is checked in the background while the recording keeps running. Our app opens the phone's own camera outside
// the guided visit (the guided camera belongs to the Photos step), so the retake comes through the file chooser.
test('a meter retake stays with its checklist field while recording and photo analysis overlap', async ({ page }) => {
  const title = 'Photo of meter 1.8.0 (readable meter number and reading)'
  await offline(page, { visionAvailable: true })
  const boot = await (await page.request.get('/api/bootstrap')).json()
  const slot = boot.fields.find(item => item.title === title).id
  const clear = { role: 'meter', clarity: 'clear', issues: [],
    markers: ['electricity_meter', 'separately_readable_meter_serial', 'consumption_180_and_value'] }
  let release
  const retakeWaiting = new Promise(resolve => { release = resolve })
  let checks = 0
  await page.route('**/api/analyze-photo', async route => {
    expect(route.request().postDataJSON().expected).toBe('meter')
    if (++checks === 1) {
      const first = planPhotoReview({ ...clear, issues: ['glare'] }, 'meter')
      return route.fulfill({ json: { ...first, findings: { caption: 'Meter with glare' } } })
    }
    await retakeWaiting
    const result = finishPhotoReview(planPhotoReview(clear, 'meter'), clear, [slot])
    return route.fulfill({ json: { ...result, findings: { caption: 'Verified meter retake' },
      meterText: { meterReading: { value: '48312.7', status: 'verified' } } } })
  })

  await page.goto('/#home')
  await startVisit(page)
  await page.getByLabel('Customer name').fill('Meter retake ' + Date.now())
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.waitForURL('**/#guide/0')
  await page.getByRole('button', { name: /Let’s start/ }).click()
  await recordWithConsent(page)
  await expect(page.getByRole('button', { name: /Stop recording/ }).first()).toBeEnabled()

  await page.goto('/#checklist')
  const row = field(page, title)
  await row.locator('summary').click()
  const importPhoto = page.waitForEvent('filechooser')
  await row.getByRole('button', { name: 'Import from library' }).click()
  await (await importPhoto).setFiles(photoFile(11))
  await expect(row.getByText(/glare/i).first()).toBeVisible()
  await expect(row.locator('summary')).not.toContainText('filled')
  await row.getByRole('button', { name: 'Review photo' }).click()
  const importRetake = page.waitForEvent('filechooser')
  await page.getByRole('dialog').getByRole('button', { name: 'Take again' }).first().click()
  await (await importRetake).setFiles({ ...photoFile(11), name: 'meter-retake.jpg' })
  await expect(row.getByText('Checking photo…', { exact: true })).toBeVisible()

  await page.goto('/#guide/1')
  await page.getByRole('button', { name: /Stop recording/ }).first().click()
  await page.goto('/#conversation')
  await expect(page.getByLabel('Download Visit recording 1')).toBeVisible()
  release()
  await page.goto('/#checklist')
  await expect(row.locator('summary')).toContainText('filled')
  await page.goto('/#photos')
  // Retakes replace: the refused photo is gone, the retake carries its link and the verified reading.
  await expect(page.getByRole('button', { name: 'Open photo: Meter with glare' })).toHaveCount(0)
  const retake = page.locator('.verdict').filter({ has: page.getByRole('button', { name: 'Open photo: Verified meter retake' }) })
  await expect(retake).toContainText('48312.7')
  await retake.getByRole('button', { name: 'Open photo: Verified meter retake' }).click()
  await expect(page.getByRole('dialog')).toContainText('Retake for: ' + title)
})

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
  await page.waitForURL('**/#guide/0')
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
    { status: 'accepted', role: 'cabinet', slots: null, quality: [], findings: { caption: 'Old meter cabinet', confidence: .8, facts: { fuseType: 'Screw-in fuses', board: 'Wooden board', meterType: 'Ferraris (rotating disc)' }, suggested: [], visibleText: [] } },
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
  await page.route('**/api/investigate-photo', route => route.fulfill({ json: {
    observations: ['A wooden meter board is visible.'], searchStatus: 'sourced', language: 'en',
    concerns: [{ possibility: 'Review adaptation options', visibleBasis: 'The meter is mounted on a wooden board.', recommendation: 'check_first',
      nextStep: 'Take a straight-on photo of the cabinet and visible label.', whenToEscalate: 'Request a cabinet assessment before adding new equipment.' }],
    research: [
      { text: 'The site needs a professional check.', kind: 'guidance', sources: [{ title: 'VDE guidance', url: 'https://www.vde.com/example' }] },
      { text: 'A published inspection example is €120.', sources: [{ title: 'Inspection price list', url: 'https://example.com/price' }] },
    ],
  } }))
  await page.goto('/#home')
  await startVisit(page)
  await page.getByLabel('Customer name').fill('Photo step')
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.waitForURL('**/#guide/0')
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
  await page.locator('.record-tabs a[href="#photos"]').first().click()
  await page.setViewportSize({ width: 375, height: 812 })
  await page.getByRole('button', { name: 'Open photo: Old meter cabinet' }).click()
  await expect(page.getByText('A wooden meter board is visible.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Visible in the photo' })).toBeVisible()
  await expect(page.getByText('Check first', { exact: true })).toBeVisible()
  await expect(page.getByText('What to do first', { exact: true })).toBeVisible()
  await expect(page.getByText('When to do more', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'View references' }).click()
  await expect(page.getByRole('heading', { name: 'References', exact: true })).toBeFocused()
  await expect(page.getByRole('heading', { name: 'Planning guidance' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Published price examples' })).toBeVisible()
  const source = page.getByRole('link', { name: /VDE guidance/ })
  await expect(source).toHaveAttribute('href', 'https://www.vde.com/example')
  expect(await page.getByRole('dialog').evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth)).toBe(true)
  await page.context().route('https://www.vde.com/example', route => route.fulfill({ body: 'Source opened' }))
  const sourceTab = page.waitForEvent('popup')
  await source.click()
  const popup = await sourceTab
  await expect(popup.locator('body')).toContainText('Source opened')
  await popup.close()
  await page.getByRole('dialog').getByRole('button', { name: 'Yes', exact: true }).click()
  await page.getByRole('button', { name: 'Close dialog' }).click()
  await page.locator('.record-tabs a[href="#handover"]').first().click()
  await expect(page.getByRole('heading', { name: 'Photo follow-ups for planning' })).toBeVisible()
  await expect(page.locator('#main').getByText('Review adaptation options', { exact: true })).toBeVisible()
  await expect(page.locator('#main').getByText('Take a straight-on photo of the cabinet and visible label.', { exact: true })).toBeVisible()
  await page.locator('.record-tabs a[href="#photos"]').first().click()
  await page.locator('.lang-switch').getByRole('button', { name: 'DE', exact: true }).click()
  // The research was written in English: the German dialog offers it again in German (Deyan).
  await page.getByRole('button', { name: 'Foto öffnen: Old meter cabinet' }).click()
  await expect(page.getByRole('heading', { name: 'Quellen', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Auf Deutsch aktualisieren' })).toBeVisible()
  await page.getByRole('button', { name: 'Dialog schließen' }).click()
  const slot = page.locator('.slot').filter({ hasText: 'Aufstellort der Wärmepumpe im Außenbereich' })
  await expect(slot).toHaveClass(/suggested/)
  await expect(page.locator('.verdict').filter({ has: page.getByRole('button', { name: 'Foto öffnen: Lawn beside the house' }) })).toContainText('Bitte bestätigen')
  await page.getByRole('button', { name: 'Foto öffnen: Lawn beside the house' }).click()
  await expect(page.locator('#photo-form select')).toHaveValue(slotId('Heat pump location outdoors'))
  await page.locator('#photo-form input[name=confirmed]').check()
  await page.getByRole('button', { name: 'Bestätigen und zuordnen' }).click()
  await expect(slot).toHaveClass(/filled/)
  await page.locator('.lang-switch').getByRole('button', { name: 'EN', exact: true }).click()
  await expect(page.locator('.slot').filter({ hasText: 'Heat pump location outdoors' })).toHaveClass(/filled/)
})
