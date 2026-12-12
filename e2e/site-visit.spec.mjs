import { test, expect } from '@playwright/test'
import { fakeRealtime } from './fake-realtime.mjs'

async function stubNetwork(page) {
  const calls = { session: 0, ended: [], blocked: [], turns: [] }
  // Anything that is not this local server is refused, so the test is truly offline.
  await page.route(url => !['127.0.0.1', 'localhost'].includes(url.hostname), route => {
    calls.blocked.push(route.request().url())
    return route.abort()
  })
  await page.route('**/api/bootstrap', async route => {
    const response = await route.fetch()
    const boot = await response.json()
    await route.fulfill({ response, json: {
      ...boot, connected: false, visionAvailable: false, transcription: null,
      realtime: { available: true, model: 'offline-fake', seconds: 180 },
    } })
  })
  await page.route('**/api/realtime/session', async route => {
    calls.session++
    const body = route.request().postDataJSON()
    expect(body.sdp).toMatch(/^v=0/)
    await route.fulfill({ json: { sdp: 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n', seconds: 180, id: '00000000-0000-4000-8000-000000000001' } })
  })
  await page.route('**/api/realtime/session/*/end', route => {
    calls.ended.push(new URL(route.request().url()).pathname)
    return route.fulfill({ json: { closed: true } })
  })
  await page.route('**/api/live-turn', route => {
    calls.turns.push(route.request().postDataJSON())
    return route.fulfill({ json: { ok: true } })
  })
  for (const path of ['**/api/transcribe**', '**/api/analyze-*', '**/api/model-evaluation']) {
    await page.route(path, route => route.fulfill({ status: 503, json: { error: 'Stubbed in the offline browser test.' } }))
  }
  return calls
}

// Without a saved visit, record pages lead Home; the sample demo is opened from Home like a person would.
async function openSampleDemo(page, options) {
  await page.goto('/', options)
  await page.getByRole('button', { name: 'See a demo' }).click()
  await page.getByRole('button', { name: 'Quick tour: every status and flag' }).click()
  await expect(page.locator('.demo-banner')).toBeVisible()
}

const panel = page => page.getByRole('region', { name: 'Live copilot' })
const status = page => panel(page).getByRole('status')
const sentTypes = page => page.evaluate(() => window.__realtime.sent.map(event => event.type))
const emit = (page, event) => page.evaluate(event => window.__realtime.emit(event), event)

async function finishSpeech(page) {
  await page.waitForFunction(() => window.__speech.current)
  return page.evaluate(() => {
    const asked = window.__speech.current.text
    window.__speech.finish()
    return asked
  })
}

test('human interruption stops copilot playback and preserves the human reply separately', async ({ page }) => {
  await page.addInitScript(fakeRealtime)
  const calls = await stubNetwork(page)
  await openSampleDemo(page)
  await page.getByRole('button', { name: 'Start recording' }).click()
  await page.getByRole('button', { name: 'Everyone agrees. Start recording' }).click()
  await panel(page).getByRole('button', { name: 'Turn on voice assistant' }).click()
  await page.getByRole('button', { name: 'Connect live voice' }).click()
  await page.waitForFunction(() => window.__realtime.channel?.readyState === 'open')
  await emit(page, { type: 'session.created', session: { id: 'test' } })
  await panel(page).getByRole('button', { name: 'Ask at next pause' }).click()
  await page.waitForFunction(() => window.__speech.current)
  const partial = await page.evaluate(() => {
    const utterance = window.__speech.current
    const index = utterance.text.indexOf('installation')
    utterance.onboundary({ charIndex: index })
    return utterance.text.slice(0, index).trimEnd()
  })
  await emit(page, { type: 'input_audio_buffer.speech_started', item_id: 'human' })
  expect(await page.evaluate(() => window.__speech.cancelled)).toBe(1)
  expect(await sentTypes(page)).not.toContain('response.create')
  await emit(page, { type: 'input_audio_buffer.speech_stopped', item_id: 'human' })
  await emit(page, { type: 'conversation.item.input_audio_transcription.completed', item_id: 'human', transcript: 'Please wait. We want installation in two to three months.' })
  await panel(page).getByRole('button', { name: 'Leave live session' }).click()
  await page.getByRole('button', { name: 'Stop recording' }).click()
  await expect(page.getByRole('button', { name: 'Start recording' })).toBeVisible()
  await expect.poll(() => calls.turns.some(turn => turn.text === partial && turn.status === 'interrupted')).toBe(true)
  await page.locator('.record-tabs a[href="#conversation"]').click()
  await expect(page.locator('.transcript-lines .copilot').filter({ hasText: partial })).toBeVisible()
  await expect(page.locator('.transcript-lines .other').filter({ hasText: 'Please wait. We want installation in two to three months.' })).toBeVisible()
  await page.locator('.record-tabs a[href="#handover"]').click()
  const promises = page.locator('.handover-card').filter({ has: page.getByRole('heading', { name: 'Consultant promises' }) })
  await expect(promises).toBeVisible()
  await expect(promises).not.toContainText(partial)
})

test('a queued question is dropped when the homeowner answers before playback', async ({ page }) => {
  await page.addInitScript(fakeRealtime)
  await stubNetwork(page)
  await openSampleDemo(page)
  await page.getByRole('button', { name: 'Start recording', exact: true }).click()
  await page.getByRole('button', { name: 'Everyone agrees. Start recording' }).click()
  await panel(page).getByRole('button', { name: 'Turn on voice assistant' }).click()
  await page.getByRole('button', { name: 'Connect live voice' }).click()
  await page.waitForFunction(() => window.__realtime.channel?.readyState === 'open')
  await emit(page, { type: 'session.created' })
  await emit(page, { type: 'input_audio_buffer.speech_started', item_id: 'early-answer' })
  await panel(page).getByRole('button', { name: 'Ask at next pause' }).click()
  await emit(page, { type: 'input_audio_buffer.speech_stopped', item_id: 'early-answer' })
  await emit(page, { type: 'conversation.item.input_audio_transcription.completed', item_id: 'early-answer', transcript: 'Installation should be in two to three months.' })
  await expect(status(page)).toHaveText('Listening for the next turn.')
  expect(await sentTypes(page)).not.toContain('response.create')
  expect(await page.evaluate(() => window.__speech.spoken)).toEqual([])
  await panel(page).getByRole('button', { name: 'Leave live session' }).click()
  await page.getByRole('button', { name: 'Stop recording', exact: true }).click()
})

test('the visit workspace keeps photo capture and excludes display capture', async ({ page, request }) => {
  await stubNetwork(page)
  await openSampleDemo(page, { waitUntil: 'domcontentloaded' })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByRole('button', { name: 'Take photo', exact: true })).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'Visual copilot' })).toHaveCount(0)
  expect((await request.get('/screen-share.mjs')).status()).toBe(404)
  expect((await request.post('/api/survey/ask-image', { data: {} })).status()).toBe(404)
})

test('site visit: start, ask, answer, cancel and hang up with live voice', async ({ page }) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(fakeRealtime)
  const calls = await stubNetwork(page)

  await openSampleDemo(page)
  await expect(page.locator('#main')).toHaveAttribute('aria-busy', 'false')

  // Start a visit: recording uses Chromium's fake microphone.
  await page.getByRole('button', { name: 'Start recording' }).click()
  await expect(page.locator('#dialog')).toBeVisible()
  await page.getByRole('button', { name: 'Everyone agrees. Start recording' }).click()
  await expect(page.getByRole('button', { name: 'Stop recording' })).toBeVisible()
  await expect(page.locator('#topbar [data-timer]')).toBeVisible()
  await expect(page.locator('#dialog')).toBeHidden()
  await expect(panel(page).getByRole('heading')).toHaveText('Live copilot')

  // Join the live copilot. The fake peer connects once the stubbed server answers.
  await panel(page).getByRole('button', { name: 'Turn on voice assistant' }).click()
  await page.getByRole('button', { name: 'Connect live voice' }).click()
  await expect(status(page)).toHaveText('Connecting to OpenAI…')
  await expect(page.locator('#topbar .live-indicator')).toHaveText('Connecting')
  await expect.poll(() => calls.session).toBe(1)
  await emit(page, { type: 'session.created', session: { id: 'sess_offline' } })
  await expect(status(page)).toHaveText('Listening for the next turn.')
  await expect(page.locator('#topbar .live-indicator')).toHaveText('Live')
  await expect(panel(page).getByRole('heading')).toHaveText('WebRTC live copilot')

  // The app asks the next open checklist question.
  const question = (await panel(page).locator('.live-question').textContent()).trim()
  expect(question.length).toBeGreaterThan(0)
  await panel(page).getByRole('button', { name: 'Ask at next pause' }).click()
  await expect(status(page)).toHaveText('Follow-up queued. Waiting for a pause.')
  await expect(panel(page).getByRole('button', { name: 'Cancel question' })).toBeVisible()
  await expect(status(page)).toHaveText('Copilot is asking a question…')
  expect(await finishSpeech(page)).toBe(question)
  expect(await sentTypes(page)).not.toContain('response.create')
  await expect(status(page)).toHaveText('Listening for the next turn.')
  await expect(panel(page).locator('.live-caption').filter({ hasText: 'Last asked' })).toContainText(question)
  await expect(panel(page).getByRole('button', { name: 'Repeat last question' })).toBeVisible()

  // Someone answers. Speech is detected, then transcribed.
  const answer = 'We would like the installation done in spring next year.'
  await emit(page, { type: 'input_audio_buffer.speech_started', item_id: 'item_answer' })
  await expect(status(page)).toHaveText('Listening to the conversation…')
  await emit(page, { type: 'input_audio_buffer.speech_stopped', item_id: 'item_answer' })
  await expect(status(page)).toHaveText('Checking what was said…')
  await emit(page, { type: 'conversation.item.input_audio_transcription.completed', item_id: 'item_answer', transcript: answer })
  await expect(status(page)).toHaveText('Listening for the next turn.')
  await expect(panel(page).locator('.live-caption').filter({ hasText: 'Last heard' })).toContainText(answer)

  // Ask again, then cancel while the copilot is speaking.
  await panel(page).getByRole('button', { name: 'Ask at next pause' }).click()
  await expect(status(page)).toHaveText('Copilot is asking a question…')
  await page.waitForFunction(() => window.__speech.spoken.length === 2)
  await panel(page).getByRole('button', { name: 'Cancel question' }).click()
  await expect(status(page)).toHaveText('Listening for the next turn.')
  await expect(panel(page).getByRole('button', { name: 'Cancel question' })).toHaveCount(0)
  await expect(panel(page).getByRole('button', { name: 'Ask at next pause' })).toBeVisible()
  expect(await page.evaluate(() => window.__speech.cancelled)).toBe(1)
  // The cancelled question never reached the transcript as asked.
  await expect(panel(page).locator('.live-caption').filter({ hasText: 'Last asked' })).toContainText(question)

  // Hang up the live session. The visit recording keeps going.
  await panel(page).getByRole('button', { name: 'Leave live session' }).click()
  await expect(panel(page).getByRole('heading')).toHaveText('Live copilot')
  await expect(panel(page).getByRole('button', { name: 'Turn on voice assistant' })).toBeVisible()
  await expect(page.locator('#topbar .live-indicator')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Stop recording' })).toBeVisible()
  await expect.poll(() => calls.ended).toEqual(['/api/realtime/session/00000000-0000-4000-8000-000000000001/end'])
  expect(await page.evaluate(() => window.__realtime.closed)).toBe(1)

  // End the visit. With transcription switched off the audio is kept for later.
  await page.getByRole('button', { name: 'Stop recording' }).click()
  await expect(page.getByRole('button', { name: 'Start recording' })).toBeVisible()
  await expect(page.locator('#topbar [data-timer]')).toHaveCount(0)
  await expect(page.getByText('We could not turn this recording into text yet. You can upload a transcript or try again.').first()).toBeVisible()
  await expect(page.getByText(/OpenAI key|Configure local/)).toHaveCount(0)

  // Only the stylesheet's web fonts try to leave the machine; the app falls back to system fonts.
  expect(calls.blocked.filter(url => !/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(url))).toEqual([])
  expect(errors).toEqual([])
})
