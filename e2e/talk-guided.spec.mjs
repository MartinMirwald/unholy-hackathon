import { expect, test } from '@playwright/test'
import { markCostly, recordWithConsent, startVisit } from './helpers.mjs'

// The guided Talk step in all three modes (Record now, Upload a recording, Upload a transcript), plus notes and the
// sample replay. No path skips it: Photos and Finish open once every costly (tier 1) question is answered or marked.
test.use({ viewport: { width: 390, height: 844 } })

async function talkStep(page, bootstrap = {}) {
  await page.route('**/api/bootstrap', async route => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...await response.json(), connected: false, transcription: null, ...bootstrap } })
  })
  await page.goto('/')
  await startVisit(page)
  await page.locator('#customer-new-form input[name=name]').fill('Weber')
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByRole('button', { name: /Let’s start/ }).click()
  await expect(page.getByRole('heading', { name: 'The conversation' })).toBeVisible()
}

const transcriptOne = async page => Buffer.from(JSON.stringify(await (await page.request.get('/api/transcript/1')).json()))
const row = (page, title) => page.locator('.talk-row', { hasText: title })

test('upload a transcript: what was missed by tier, follow-ups, the gate, and answers that update live', async ({ page }) => {
  await talkStep(page)
  await expect(page.getByText(/Skip for now/)).toHaveCount(0)
  await expect(page.locator('.talk-source-line')).toContainText('come from your checklist')
  await page.locator('#transcript-input').setInputFiles({ name: 'transcript-1.json', mimeType: 'application/json', buffer: await transcriptOne(page) })
  await expect(page.getByRole('heading', { name: 'What the conversation left open' })).toBeVisible()
  await expect(page.getByRole('heading', { name: /Costly if missed/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: /Suggested follow-ups from what was said/ })).toBeVisible()
  // The question source, the exact words, why it matters.
  const listed = row(page, 'Is the building listed')
  await expect(listed.locator('.talk-q')).toHaveText('“Is the building listed, or part of a protected ensemble?”')
  await expect(listed.locator('.talk-why')).toContainText('permit')
  await expect(row(page, 'Main fuse rating')).toContainText('Because you heard “And the main fuse box')
  // The gate: one sentence, one button, no way on to Photos.
  await expect(page.locator('.talk-gate')).toContainText('1 costly question is still open')
  await expect(page.getByRole('button', { name: 'Continue to photos' })).toHaveCount(0)
  await page.locator('.guide-dots button', { hasText: 'Photos' }).click()
  await expect(page).toHaveURL(/#guide\/1$/)
  await page.evaluate(() => { location.hash = 'guide/2' })
  await expect(page.getByRole('heading', { name: 'What the conversation left open' })).toBeVisible()
  // Show the first open one: its answer options open; one tap answers it and the gate opens.
  await page.getByRole('button', { name: 'Show the first open one' }).click()
  await listed.getByRole('button', { name: 'No', exact: true }).click()
  await expect(listed.locator('.talk-pill')).toHaveText('Answered')
  await expect(page.locator('.talk-gate.ok')).toBeVisible()
  // A follow-up: the customer will send it, and undo; then typed.
  const fuse = row(page, 'Main fuse rating')
  await fuse.getByRole('button', { name: 'Customer will send' }).click()
  await expect(fuse.locator('.talk-pill')).toHaveText('Customer will send')
  await fuse.getByRole('button', { name: 'Undo' }).click()
  await fuse.getByRole('button', { name: 'Ask now' }).click()
  await fuse.getByPlaceholder('Type the answer').fill('3 x 35 A on the label')
  await fuse.getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('.talk-row', { hasText: 'Main fuse rating' })).toHaveCount(0)
  await expect(page.locator('.talk-group.follow')).toContainText('already settled')
  // German, same screen.
  await page.locator('.lang-switch').getByRole('button', { name: 'DE', exact: true }).click()
  await expect(page.getByRole('heading', { name: /Vorgeschlagene Nachfragen/ })).toBeVisible()
  await expect(page.locator('.talk-gate.ok')).toContainText('Alle teuren Fragen sind geklärt')
  await page.locator('.lang-switch').getByRole('button', { name: 'EN', exact: true }).click()
  await page.getByRole('button', { name: 'Continue to photos' }).click()
  await expect(page.getByRole('heading', { name: 'The photos' })).toBeVisible()
  // Finish is gated the same way, with the costly photos.
  await page.getByRole('button', { name: /Continue to review/ }).click()
  await expect(page.getByRole('button', { name: 'Finish visit' })).toHaveCount(0)
  await expect(page.locator('.talk-gate')).toContainText('3 costly items are still open')
  const cabinet = page.locator('.talk-row', { hasText: 'Photos of the meter cabinet' })
  await expect(cabinet.getByRole('button', { name: 'Take photo' })).toBeVisible()
  await markCostly(page)
  await page.getByRole('button', { name: 'Finish visit' }).click()
  await expect(page.locator('.flash-line')).toHaveText('Visit finished and saved.')
})

test('record now: consent first, the live gap panel, private pause, and no dead end without transcription', async ({ page }) => {
  await talkStep(page)
  await page.getByRole('button', { name: /Record now/ }).click()
  await expect(page.getByRole('heading', { name: 'Before you record' })).toBeVisible()
  await expect(page.locator('.talk-facts')).toContainText('§ 201 StGB')
  await expect(page.locator('.talk-facts')).toContainText('deleted as soon as it is turned into text')
  await expect(page.locator('.talk-facts')).toContainText('Live listening and transcription are not set up here')
  await page.getByRole('button', { name: 'Agreed, start recording' }).click()
  await expect(page.locator('#toast')).toHaveText('Tick the box once everyone has agreed.')
  await page.getByLabel('Everyone present has agreed to the recording.').check()
  await page.getByRole('button', { name: 'Agreed, start recording' }).click()
  await expect(page.getByText('Copilot is listening')).toBeVisible()
  const gaps = page.locator('.talk-gaps li')
  await expect(gaps).toHaveCount(5)
  await expect(gaps.first().locator('.talk-tier')).toHaveText('1')
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  await expect(page.getByText('Paused. Nothing is recorded.')).toBeVisible()
  await page.getByRole('button', { name: 'Resume recording' }).click()
  await page.waitForTimeout(1200)
  await page.getByRole('button', { name: 'Stop recording' }).click()
  // Not transcribed: one plain line and every other way on, never "continue anyway".
  await expect(page.locator('.guide-note')).toHaveText('We could not turn this recording into text yet. You can upload a transcript or try again.')
  await expect(page.getByRole('button', { name: /Upload a transcript/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Replay sample visit' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Continue to photos/ })).toHaveCount(0)
  // Notes only: nothing is recorded, the questions guide the typing.
  await page.getByRole('button', { name: /Notes only, no audio/ }).click()
  await expect(page.locator('.talk-hints li')).toHaveCount(5)
  await page.getByLabel('Your notes').fill('Customer: We want solar and a heat pump.\nCustomer: The meter cabinet is old, from 1975.')
  await page.getByRole('button', { name: 'Use these notes' }).click()
  await expect(page.getByRole('heading', { name: 'What the conversation left open' })).toBeVisible()
  await expect(row(page, 'Old meter cabinet')).toBeVisible()
  await expect(row(page, 'Heat pump outdoor unit')).toBeVisible()
})

test('upload a recording: transcribed, analysed, and the audio is deleted as promised', async ({ page }) => {
  await page.route('**/api/transcribe**', route => route.fulfill({ json: { segments: [
    { timeSeconds: 2, speaker: 'Speaker 1', text: 'Is the house listed?' }, { timeSeconds: 4, speaker: 'Speaker 2', text: 'No, it is not listed.' },
    { timeSeconds: 8, speaker: 'Speaker 2', text: 'We want a heat pump. The meter cabinet is really old.' },
  ] } }))
  await talkStep(page, { transcription: 'openai' })
  await page.locator('#audio-input').setInputFiles({ name: 'visit.webm', mimeType: 'audio/webm', buffer: Buffer.from('fake audio for the test') })
  await expect(page.getByRole('heading', { name: 'What the conversation left open' })).toBeVisible()
  await expect(row(page, 'Heat pump outdoor unit')).toBeVisible()
  await expect(row(page, 'Is the building listed')).toHaveCount(1)
  await expect(row(page, 'Is the building listed').locator('.talk-pill')).toHaveText('Answered')
  await page.getByRole('link', { name: 'Back' }).click()
  await page.locator('.record-tabs a[href="#conversation"]').click()
  await expect(page.locator('.recording-card [role=status]')).toHaveText('Audio deleted after transcription, as agreed. The text is kept.')
  await expect(page.locator('.recording-card audio')).toHaveCount(0)
})

test('replay sample visit: the real conversation streams through the same pipeline, rows turn green, then what was missed', async ({ page }) => {
  await page.addInitScript(() => { window.REONIC_REPLAY_SPEED = 250 })
  await talkStep(page)
  await page.getByRole('button', { name: 'Replay sample visit' }).click()
  await expect(page.getByText('Replaying the sample visit (250x)')).toBeVisible()
  await expect(page.locator('.talk-gaps li')).toHaveCount(5)
  await expect(page.locator('.talk-gaps li.green').first()).toBeVisible({ timeout: 10_000 })
  await expect(page.locator('.talk-gaps li.green small').first()).toContainText('Heard:')
  await expect(page.getByRole('heading', { name: 'What the conversation left open' })).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.talk-gate')).toContainText('1 costly question is still open')
  await expect(row(page, 'Main fuse rating')).toBeVisible()
  await markCostly(page)
  await page.getByRole('button', { name: 'Continue to photos' }).click()
  await expect(page.getByRole('heading', { name: 'The photos' })).toBeVisible()
})

test('live voice lasts a whole visit by default', async ({ request }) => {
  expect((await (await request.get('/api/bootstrap')).json()).realtime.seconds).toBe(1800)
})

test('record now with the consent helper still records', async ({ page }) => {
  await talkStep(page)
  await recordWithConsent(page)
  await expect(page.locator('.talk-gaps')).toBeVisible()
  await page.getByRole('button', { name: 'Stop recording' }).click()
})
