import { test, expect } from '@playwright/test'
import { fakeRealtime } from './fake-realtime.mjs'

async function stubNetwork(page) {
  const calls = { session: 0, ended: [], blocked: [] }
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
  for (const path of ['**/api/transcribe**', '**/api/analyze-*', '**/api/model-evaluation']) {
    await page.route(path, route => route.fulfill({ status: 503, json: { error: 'Stubbed in the offline browser test.' } }))
  }
  return calls
}

const panel = page => page.getByRole('region', { name: 'Live copilot' })
const status = page => panel(page).getByRole('status')
const sentTypes = page => page.evaluate(() => window.__realtime.sent.map(event => event.type))
const emit = (page, event) => page.evaluate(event => window.__realtime.emit(event), event)

// Plays the events OpenAI sends when the copilot speaks the question it was asked to.
async function speak(page, transcript) {
  const request = await page.waitForFunction(() => window.__realtime.sent.findLast(event => event.type === 'response.create'))
  const { response } = await request.jsonValue()
  const id = 'resp_' + response.metadata.visit_question
  await emit(page, { type: 'response.created', response: { id, metadata: response.metadata } })
  await emit(page, { type: 'response.output_audio_transcript.done', response_id: id, transcript })
  await emit(page, { type: 'response.done', response: { id, status: 'completed', output: [] } })
  await emit(page, { type: 'output_audio_buffer.stopped', response_id: id })
  return { id, instructions: response.instructions }
}

test('human interruption stops copilot playback and preserves the human reply separately', async ({ page }) => {
  await page.addInitScript(fakeRealtime)
  await stubNetwork(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Start recording' }).click()
  await page.getByRole('button', { name: 'Everyone agrees. Start recording' }).click()
  await panel(page).getByRole('button', { name: 'Join with WebRTC' }).click()
  await page.getByRole('button', { name: 'Connect live voice' }).click()
  await page.waitForFunction(() => window.__realtime.channel?.readyState === 'open')
  await emit(page, { type: 'session.created', session: { id: 'test' } })
  await panel(page).getByRole('button', { name: 'Ask at next pause' }).click()
  await page.waitForFunction(() => window.__realtime.sent.some(event => event.type === 'response.create'))
  const metadata = await page.evaluate(() => window.__realtime.sent.find(event => event.type === 'response.create').response.metadata)
  await emit(page, { type: 'response.created', response: { id: 'interrupted', metadata } })
  await emit(page, { type: 'response.output_audio_transcript.delta', response_id: 'interrupted', delta: 'We include the cabinet for 2000 euros.' })
  const before = (await sentTypes(page)).length
  await emit(page, { type: 'input_audio_buffer.speech_started', item_id: 'human' })
  expect((await sentTypes(page)).slice(before)).toEqual(['response.cancel', 'output_audio_buffer.clear'])
  await emit(page, { type: 'input_audio_buffer.speech_stopped', item_id: 'human' })
  await emit(page, { type: 'conversation.item.input_audio_transcription.completed', item_id: 'human', transcript: 'Please wait. We want installation in two to three months.' })
  // A late completion from the interrupted response must not replace the person's answer.
  await emit(page, { type: 'response.done', response: { id: 'interrupted', status: 'cancelled' } })
  await panel(page).getByRole('button', { name: 'Leave live session' }).click()
  await page.getByRole('button', { name: 'Stop recording' }).click()
  await expect(page.getByRole('button', { name: 'Start recording' })).toBeVisible()
  const saved = await page.evaluate(() => new Promise(resolve => {
    const open = indexedDB.open('reonic-site-visit', 1)
    open.onsuccess = () => { const r = open.result.transaction('visit').objectStore('visit').get('active'); r.onsuccess = () => resolve(r.result) }
  }))
  expect(saved.segments.some(s => s.speaker === 'Unidentified speaker' && s.text.startsWith('Please wait.'))).toBe(true)
  expect(saved.segments.find(s => s.text.includes('2000 euros'))).toMatchObject({ speaker: 'Copilot', interrupted: true })
  const promises = await page.evaluate(async state => {
    const { review } = await import('/visit.mjs')
    const boot = await (await fetch('/api/bootstrap')).json()
    return review(boot.fields, state).promises
  }, saved)
  expect(promises.some(p => p.quote.includes('2000 euros'))).toBe(false)
})

test('a queued question is dropped when the homeowner answers before playback', async ({ page }) => {
  await page.addInitScript(fakeRealtime)
  await stubNetwork(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Start recording', exact: true }).click()
  await page.getByRole('button', { name: 'Everyone agrees. Start recording' }).click()
  await panel(page).getByRole('button', { name: 'Join with WebRTC' }).click()
  await page.getByRole('button', { name: 'Connect live voice' }).click()
  await page.waitForFunction(() => window.__realtime.channel?.readyState === 'open')
  await emit(page, { type: 'session.created' })
  await emit(page, { type: 'input_audio_buffer.speech_started', item_id: 'early-answer' })
  await panel(page).getByRole('button', { name: 'Ask at next pause' }).click()
  await emit(page, { type: 'input_audio_buffer.speech_stopped', item_id: 'early-answer' })
  await emit(page, { type: 'conversation.item.input_audio_transcription.completed', item_id: 'early-answer', transcript: 'Installation should be in two to three months.' })
  await expect(status(page)).toHaveText('Listening for the next turn.')
  expect(await sentTypes(page)).not.toContain('response.create')
  await panel(page).getByRole('button', { name: 'Leave live session' }).click()
  await page.getByRole('button', { name: 'Stop recording', exact: true }).click()
})

test('screen preview sends one frame only on request; leaving releases capture; screenshot works', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getDisplayMedia = async () => {
      const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 360
      const c = canvas.getContext('2d'); c.fillStyle = '#2864f5'; c.fillRect(0,0,640,360)
      window.__display = canvas.captureStream(5)
      return window.__display
    }
  })
  const images = []
  await page.route('**/api/survey/ask-image', route => {
    images.push(route.request().postDataJSON())
    return route.fulfill({ json: { answer: 'Glare hides the meter reading. Move slightly left and retake.' } })
  })
  await page.goto('/')
  const visual = page.getByRole('complementary', { name: 'Visual copilot' })
  await visual.locator('summary').click()
  await visual.getByRole('button', { name: 'Select window', exact: true }).click()
  await expect(visual.locator('video')).toBeVisible()
  expect(images).toHaveLength(0)
  await visual.getByRole('button', { name: 'Send frame and ask', exact: true }).click()
  await expect(visual.getByRole('status')).toContainText('Move slightly left')
  expect(images).toHaveLength(1)
  expect(images[0].image).toMatch(/^data:image\/jpeg;base64,/)
  await visual.getByRole('button', { name: 'Leave screen share' }).click()
  expect(await page.evaluate(() => window.__display.getTracks().every(track => track.readyState === 'ended'))).toBe(true)
  await page.setViewportSize({ width: 390, height: 844 })
  await visual.getByLabel('Send screenshot').setInputFiles(new URL('../public/survey-icon-192.png', import.meta.url).pathname)
  await expect.poll(() => images.length).toBe(2)
  await expect(visual.getByRole('status')).toContainText('Move slightly left')
})

test('site visit: start, ask, answer, cancel and hang up with live voice', async ({ page }) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(fakeRealtime)
  const calls = await stubNetwork(page)

  await page.goto('/')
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
  await panel(page).getByRole('button', { name: 'Join with WebRTC' }).click()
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
  const asked = await speak(page, question)
  expect(asked.instructions).toContain(question)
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
  await page.waitForFunction(() => window.__realtime.sent.filter(event => event.type === 'response.create').length === 2)
  const before = (await sentTypes(page)).length
  await panel(page).getByRole('button', { name: 'Cancel question' }).click()
  await expect(status(page)).toHaveText('Listening for the next turn.')
  await expect(panel(page).getByRole('button', { name: 'Cancel question' })).toHaveCount(0)
  await expect(panel(page).getByRole('button', { name: 'Ask at next pause' })).toBeVisible()
  expect((await sentTypes(page)).slice(before)).toEqual(['response.cancel', 'output_audio_buffer.clear'])
  // The cancelled question never reached the transcript as asked.
  await expect(panel(page).locator('.live-caption').filter({ hasText: 'Last asked' })).toContainText(question)

  // Hang up the live session. The visit recording keeps going.
  await panel(page).getByRole('button', { name: 'Leave live session' }).click()
  await expect(panel(page).getByRole('heading')).toHaveText('Live copilot')
  await expect(panel(page).getByRole('button', { name: 'Join with WebRTC' })).toBeVisible()
  await expect(page.locator('#topbar .live-indicator')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Stop recording' })).toBeVisible()
  await expect.poll(() => calls.ended).toEqual(['/api/realtime/session/00000000-0000-4000-8000-000000000001/end'])
  expect(await page.evaluate(() => window.__realtime.closed)).toBe(1)

  // End the visit. With transcription switched off the audio is kept for later.
  await page.getByRole('button', { name: 'Stop recording' }).click()
  await expect(page.getByRole('button', { name: 'Start recording' })).toBeVisible()
  await expect(page.locator('#topbar [data-timer]')).toHaveCount(0)
  await expect(page.getByText('Audio saved. Configure local transcription', { exact: false }).first()).toBeVisible()

  // Only the stylesheet's web fonts try to leave the machine; the app falls back to system fonts.
  expect(calls.blocked.filter(url => !/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(url))).toEqual([])
  expect(errors).toEqual([])
})
