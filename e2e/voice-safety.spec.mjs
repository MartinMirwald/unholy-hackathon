import { expect, test } from '@playwright/test'
import { DEMO, signIn, startDemoCheckIn } from './helpers.mjs'

// The homeowner's voice call must never file what was not said: phantom transcripts and noise are ignored, anything
// interpreted is read back with Yes / No buttons, tap to talk is the fallback for a noisy room. After sending, the
// consultant gets a ready "check on site" message and an in-app notice. OpenAI's side is played by fake-realtime.mjs.
test.use({ viewport: { width: 390, height: 844 } })
const SHOTS = process.env.SHOTS_DIR || ''
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: SHOTS + '/' + name + '.png' }) }

async function startCheckIn(page, name = 'Huber', lang = 'en') {
  await page.goto('/')
  await startDemoCheckIn(page)
  await page.locator('#customer-new-form input[name=name]').fill(name)
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  if (lang === 'de') await page.locator('.lang-switch').getByRole('button', { name: 'DE', exact: true }).click()
  await page.getByRole('button', { name: lang === 'de' ? /Los geht’s/ : /Let’s get started/ }).click()
}

async function liveCall(page, lang = 'en') {
  const { fakeRealtime } = await import('./fake-realtime.mjs')
  await page.addInitScript(fakeRealtime)
  const offers = []
  await page.route('**/api/bootstrap', async route => { const response = await route.fetch(); await route.fulfill({ response, json: { ...(await response.json()), realtime: { available: true, model: 'offline-fake', seconds: 900 } } }) })
  await page.route('**/api/realtime/session', async route => { offers.push(route.request().postDataJSON()); await route.fulfill({ json: { sdp: 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n', seconds: 900, id: '00000000-0000-4000-8000-00000000007' + offers.length } }) })
  await page.route('**/api/realtime/session/*/end', route => route.fulfill({ json: { closed: true } }))
  await startCheckIn(page, lang === 'de' ? 'Weber' : 'Huber', lang)
  await page.getByRole('button', { name: lang === 'de' ? 'Lieber sprechen' : 'Talk instead' }).click()
  await expect.poll(() => offers.length).toBe(1)
  const emit = event => page.evaluate(event => window.__realtime.emit(event), event)
  await emit({ type: 'session.created' })
  await expect(page.locator('.customer-live')).toBeVisible()
  const sent = () => page.evaluate(() => window.__realtime.sent)
  const creates = async () => (await sent()).filter(event => event.type === 'response.create').length
  const outputs = async () => (await sent()).filter(event => event.type === 'conversation.item.create' && event.item.type === 'function_call_output').map(event => JSON.parse(event.item.output))
  const notes = async () => (await sent()).filter(event => event.type === 'conversation.item.create' && event.item.type === 'message').map(event => event.item.content[0].text)
  let calls = 0
  const record = (item, values, quote, confidence = 'high') => emit({ type: 'response.function_call_arguments.done', name: 'record_answer', call_id: 'v' + ++calls, arguments: JSON.stringify({ item_id: item.id, values, quote, confidence }) })
  const agenda = offers[0].agenda
  return { emit, sent, creates, outputs, notes, record, agenda, offers }
}

test('noise and phantom transcripts are ignored silently; two unclear turns offer tap to talk or tapping', async ({ page }) => {
  const { emit, sent, creates } = await liveCall(page)
  const bubbles = page.locator('.bubble.you')
  const before = await creates()
  // A transcript without any speech start, then a known silence phrase: nothing shown, nothing answered, removed from the model.
  await emit({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'n1', transcript: 'Yes, as much as possible.' })
  await emit({ type: 'input_audio_buffer.speech_started', item_id: 'n2' })
  await emit({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'n2', transcript: 'Untertitel der Amara.org-Community' })
  await emit({ type: 'input_audio_buffer.speech_started', item_id: 'n3' })
  await emit({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'n3', transcript: 'Thank you for watching!' })
  await expect(bubbles).toHaveCount(0)
  expect(await creates()).toBe(before)
  expect((await sent()).filter(event => event.type === 'conversation.item.delete').map(event => event.item_id)).toEqual(['n1', 'n2', 'n3'])
  await expect(page.locator('.customer-offer')).toHaveCount(0)
  // A click shorter than the minimum speech: ignored, and the homeowner sees that it was not clear.
  await emit({ type: 'input_audio_buffer.speech_started', item_id: 'n4', audio_start_ms: 1000 })
  await emit({ type: 'input_audio_buffer.speech_stopped', item_id: 'n4', audio_end_ms: 1120 })
  await emit({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'n4', transcript: 'Yes.' })
  await expect(page.locator('.customer-unclear')).toHaveText('Not clear. Please say it again.')
  // Speech that starts right after the assistant's voice stopped is its own echo: ignored too. Two unclear in a row: the offer.
  await emit({ type: 'response.created', response: { id: 'r1' } })
  await emit({ type: 'output_audio_buffer.started', response_id: 'r1' })
  await emit({ type: 'response.output_audio_transcript.done', response_id: 'r1', transcript: 'How big should the solar system be?' })
  await emit({ type: 'response.done', response: { id: 'r1', status: 'completed' } })
  await emit({ type: 'output_audio_buffer.stopped', response_id: 'r1' })
  await emit({ type: 'input_audio_buffer.speech_started', item_id: 'n5' })
  await emit({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'n5', transcript: 'should the solar' })
  await expect(bubbles).toHaveCount(0)
  await expect(page.locator('.customer-offer')).toContainText('It is hard to hear you right now')
  await expect(page.locator('.customer-offer').getByRole('button', { name: 'Tap to talk' })).toBeVisible()
  await expect(page.locator('.customer-offer').getByRole('button', { name: 'Answer by tapping' })).toBeVisible()
  await shot(page, 'voice-offer-en')
  // Real words after a pause: shown, and only now does the assistant answer.
  await page.waitForTimeout(700)
  const ready = await creates()
  await emit({ type: 'input_audio_buffer.speech_started', item_id: 'n6' })
  await emit({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'n6', transcript: 'Seven to ten kWp, I think.' })
  await expect(bubbles).toHaveCount(1)
  await expect(page.locator('.customer-heard')).toContainText('Seven to ten kWp, I think.')
  expect(await creates()).toBe(ready + 1)
  // The way out of a noisy room: the call ends and the question comes back with its answer buttons.
  await page.locator('.customer-offer').getByRole('button', { name: 'Answer by tapping' }).click()
  await expect(page.locator('.customer-live')).toHaveCount(0)
  await expect(page.locator('.customer-chips')).toBeVisible()
  await expect(page.locator('.customer-dropped')).toHaveCount(0)
})

test('real words cut the assistant off; a cough while it speaks does not', async ({ page }) => {
  const { emit, sent } = await liveCall(page)
  await emit({ type: 'response.created', response: { id: 'r1' } })
  await emit({ type: 'output_audio_buffer.started', response_id: 'r1' })
  await emit({ type: 'response.output_audio_transcript.delta', response_id: 'r1', delta: 'Do you already have solar panels, including a small balcony kit? ' })
  const turn = page.locator('.bubble.them').last()
  await expect.poll(async () => (await turn.locator('p').innerText()).split(/\s+/).length).toBeGreaterThan(2)
  // A speech start alone (a cough, a door) changes nothing.
  await emit({ type: 'input_audio_buffer.speech_started', item_id: 'c1' })
  await page.waitForTimeout(200)
  await expect(turn).not.toHaveClass(/interrupted/)
  await emit({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'c1', transcript: '' })
  await expect(turn).not.toHaveClass(/interrupted/)
  expect((await sent()).some(event => event.type === 'response.cancel')).toBe(false)
  // Real words while it still speaks: its voice is stopped and the words are answered.
  await emit({ type: 'input_audio_buffer.speech_started', item_id: 'c2' })
  await emit({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'c2', transcript: 'Sorry, could you repeat that?' })
  await expect(turn).toHaveClass(/interrupted/)
  const types = (await sent()).map(event => event.type)
  expect(types).toContain('response.cancel')
  expect(types).toContain('output_audio_buffer.clear')
  // Its answer is asked for once the cut response has ended.
  const creates = types.filter(type => type === 'response.create').length
  await emit({ type: 'response.done', response: { id: 'r1', status: 'cancelled' } })
  await expect.poll(async () => (await sent()).filter(event => event.type === 'response.create').length).toBe(creates + 1)
})

test('read-back: an interpreted voice answer is filed only after Yes, by voice or by tapping; No files nothing', async ({ page }) => {
  const { emit, record, outputs, notes, agenda } = await liveCall(page)
  const size = agenda.find(item => /Desired system size/.test(item.title)), smart = agenda.find(item => /smart energy/.test(item.title))
  const say = async (id, text) => { await emit({ type: 'input_audio_buffer.speech_started', item_id: id }); await emit({ type: 'conversation.item.input_audio_transcription.completed', item_id: id, transcript: text }) }
  // Even an option named in full is read back when they hedge, whatever confidence the model claims.
  await say('a1', 'Seven to ten kWp, I think.')
  await record(size, ['7-10 kWp'], 'seven to ten kWp', 'high')
  await expect.poll(async () => (await outputs()).length).toBe(1)
  expect((await outputs())[0]).toMatchObject({ ok: false, filed: false })
  expect((await outputs())[0].error).toMatch(/You said 7-10 kWp, is that right\?/)
  await expect(page.locator('.customer-count')).toContainText('0 of')
  const card = page.locator('.customer-readback')
  await expect(card).toContainText('You said “7-10 kWp”. Is that right?')
  await expect(page.locator('.customer-heard')).toContainText('Seven to ten kWp, I think.')
  await shot(page, 'voice-readback-en')
  // A tap on Yes confirms it: filed, and the assistant is told to move on without filing again.
  await card.getByRole('button', { name: 'Yes, that’s right' }).click()
  await expect(page.locator('.customer-count')).toContainText('1 of')
  await expect(card).toHaveCount(0)
  expect((await notes()).at(-1)).toMatch(/tapped Yes on the screen: \["7-10 kWp"\].*confirmed and filed/)
  // A hedged yes to a yes/no question: read back, then a tap on No files nothing.
  await say('a2', 'I think so, yes.')
  await record(smart, ['Yes'], 'I think so yes', 'high')
  await expect(page.locator('.customer-readback')).toContainText('You said “Yes”. Is that right?')
  await page.locator('.customer-readback').getByRole('button', { name: 'No', exact: true }).click()
  await expect(page.locator('.customer-readback')).toHaveCount(0)
  await expect(page.locator('.customer-count')).toContainText('1 of')
  expect((await notes()).at(-1)).toMatch(/tapped No on the screen.*Nothing was filed/)
  // Asked again, a clear yes by voice is an exact answer and is filed at once.
  await say('a3', 'Yes, please.')
  await record(smart, ['Yes'], 'yes please', 'high')
  await expect(page.locator('.customer-count')).toContainText('2 of')
  await page.getByRole('button', { name: 'End call' }).click()
  await page.goto('/#checklist')
  await expect(page.locator('.check-item', { hasText: 'Desired system size' }).first()).toContainText('7-10 kWp')
})

test('mute and tap to talk: the microphone level shows, a tap opens and closes the turn, turn detection follows', async ({ page }) => {
  const { emit, sent } = await liveCall(page)
  await expect(page.locator('.customer-level i')).toHaveCount(5)
  await page.getByRole('button', { name: 'Mute', exact: true }).click()
  await expect(page.locator('.customer-live')).toContainText('Muted. The assistant cannot hear you.')
  await expect(page.getByRole('button', { name: 'Unmute' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Unmute' }).click()
  await page.locator('.customer-callbar').getByRole('button', { name: 'Tap to talk' }).click()
  const updates = async () => (await sent()).filter(event => event.type === 'session.update').map(event => event.session.audio.input.turn_detection)
  await expect.poll(async () => (await updates()).at(-1)).toBeNull()
  await expect(page.locator('.customer-live')).toContainText('Tap “Speak”, say your answer, then tap “Done”.')
  await shot(page, 'voice-ptt-en')
  await page.getByRole('button', { name: 'Speak', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Done', exact: true })).toBeVisible()
  expect((await sent()).map(event => event.type)).toContain('input_audio_buffer.clear')
  await page.waitForTimeout(450)
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await expect.poll(async () => (await sent()).map(event => event.type)).toContain('input_audio_buffer.commit')
  // Without server turn detection there is no speech start: the tap is the turn, so its transcript counts.
  await emit({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'ptt1', transcript: 'As much as possible.' })
  await expect(page.locator('.bubble.you')).toHaveText('As much as possible.')
  // Back to normal: server turn detection with the strict settings.
  await page.locator('.customer-callbar').getByRole('button', { name: 'Tap to talk' }).click()
  await expect.poll(async () => (await updates()).at(-1)).toMatchObject({ type: 'server_vad', threshold: .6, create_response: false, interrupt_response: false })
})

// Answers every question with "I don't know" and skips every photo, then sends.
async function sendWithOpenPoints(page, lang = 'en') {
  const dontKnow = lang === 'de' ? 'Ich weiß es nicht' : 'I don’t know', skip = lang === 'de' ? 'Überspringen' : 'Skip', send = lang === 'de' ? /An meinen Installateur senden/ : /Send to my installer/
  for (let step = 0; step < 40 && !(await page.getByRole('button', { name: send }).count()); step++) {
    if (await page.getByRole('button', { name: skip, exact: true }).count()) await page.getByRole('button', { name: skip, exact: true }).click()
    else await page.getByRole('button', { name: dontKnow }).click()
    await page.waitForTimeout(60)
  }
  await page.getByRole('button', { name: send }).click()
}

test('many "I don\'t know": the sent screen concludes it and prepares the message to the consultant, who sees it in the app', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await startCheckIn(page)
  await sendWithOpenPoints(page)
  await expect(page.locator('.customer-done')).toContainText('Sent')
  const conclusion = page.locator('.customer-conclusion')
  await expect(conclusion).toContainText(/Your consultant will check \d+ things on site/)
  const count = Number((await conclusion.innerText()).match(/check (\d+) things/)[1])
  expect(count).toBeGreaterThanOrEqual(4)
  const card = page.locator('.customer-notify')
  await expect(card.getByRole('heading', { name: 'Notify your consultant' })).toBeVisible()
  await expect(card.locator('.customer-tiers > li > b').first()).toHaveText('Costly if missed')
  await expect(card).toContainText('Meter cabinet')
  await expect(card).toContainText('photo missing')
  await expect(card).toContainText('homeowner did not know')
  await shot(page, 'sent-notify-en')
  // The email link carries the whole message; nothing is sent by the app itself.
  const link = card.getByRole('link', { name: 'Send by email' })
  const href = async () => decodeURIComponent(await link.getAttribute('href'))
  expect(await href()).toMatch(/^mailto:\?subject=Check-in Huber: \d+ points to check on site&body=Hello,/)
  expect(await href()).toContain('Costly if missed:')
  await card.getByLabel('Your consultant’s email (optional)').fill('anna@installer.de')
  expect(await link.getAttribute('href')).toMatch(/^mailto:anna@installer\.de\?subject=/)
  // Copy: the same message on the clipboard.
  await card.getByRole('button', { name: 'Copy message' }).click()
  await expect(page.locator('#toast')).toHaveText('Message copied.')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^Hello,\n\nthe online check-in for Huber is done\./)
  // The address is remembered on this device.
  await page.reload()
  await expect(page.locator('#customer-consultant-email')).toHaveValue('anna@installer.de')
  // The consultant's record overview lists the same points.
  await page.goto('/#visit')
  await expect(page.locator('.onsite-card')).toContainText('Needs on-site check: ' + count + ' items')
  await expect(page.locator('.onsite-card')).toContainText('Costly if missed')
  await expect(page.locator('.onsite-card')).toContainText('Check space and condition')
  await shot(page, 'overview-onsite-en')
  // The consultant's Customers list: the check-in as it reaches the consultant (this prototype keeps records per
  // signed-in user and browser, so the hand-over is played by storing the sent check-in under the consultant).
  await page.evaluate(() => new Promise(resolve => {
    const session = JSON.parse(localStorage.getItem('session'))
    const open = indexedDB.open('reonic-site-visit', 1)
    open.onsuccess = () => {
      const store = open.result.transaction('visit', 'readwrite').objectStore('visit')
      const read = store.get('active')
      read.onsuccess = () => {
        const state = { ...read.result, demoCheckIn: undefined, ownerId: session.id, id: 'handover-1' }
        store.put({ id: state.id, ownerId: session.id, name: state.name, place: '', mode: 'customer', done: true, created: Date.now(), updated: Date.now(), total: 40, filled: 2, photos: 0, review: 0, state }, 'record:' + state.id)
        store.transaction.oncomplete = resolve
      }
    }
  }))
  await page.locator('[data-action="exit-demo"]').click()
  await page.goto('/#customers')
  const row = page.locator('table.records tbody tr', { hasText: 'Huber' }).first()
  await expect(row.locator('.onsite-flag')).toContainText('Needs on-site check: ' + count + ' items')
  await expect(row.locator('.onsite-flag')).toContainText('Listed building')
  await shot(page, 'customers-onsite-en')
  await row.click()
  await expect(page.locator('.onsite-card')).toContainText('Needs on-site check')
})

test('German: the sent screen, the message and the consultant notice are in German', async ({ page }) => {
  await startCheckIn(page, 'Weber', 'de')
  await sendWithOpenPoints(page, 'de')
  await expect(page.locator('.customer-conclusion')).toContainText(/Ihr Berater prüft \d+ Dinge vor Ort/)
  const card = page.locator('.customer-notify')
  await expect(card.getByRole('heading', { name: 'Ihren Berater informieren' })).toBeVisible()
  await expect(card).toContainText('Teuer, wenn es fehlt')
  await expect(card).toContainText('Zählerschrank')
  const href = decodeURIComponent(await card.getByRole('link', { name: 'Per E-Mail senden' }).getAttribute('href'))
  expect(href).toMatch(/subject=Selbstauskunft Weber: \d+ Punkte vor Ort prüfen&body=Hallo,/)
  await shot(page, 'sent-notify-de')
  await page.goto('/#visit')
  await expect(page.locator('.onsite-card')).toContainText(/Vor Ort prüfen: \d+ Punkte/)
  await shot(page, 'overview-onsite-de')
})

test('German call: read-back and call controls in German', async ({ page }) => {
  const { emit, record, agenda } = await liveCall(page, 'de')
  const size = agenda.find(item => /Desired system size/.test(item.title))
  await emit({ type: 'input_audio_buffer.speech_started', item_id: 'd1' })
  await emit({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'd1', transcript: 'So ungefähr acht, glaube ich.' })
  await record(size, ['7-10 kWp'], 'ungefähr acht', 'medium')
  await expect(page.locator('.customer-readback')).toContainText('Sie haben „7-10 kWp“ gesagt. Stimmt das?')
  await expect(page.locator('.customer-callbar')).toContainText('Stumm')
  await expect(page.locator('.customer-callbar')).toContainText('Tippen zum Sprechen')
  await shot(page, 'voice-readback-de')
  await page.locator('.customer-readback').getByRole('button', { name: 'Ja, stimmt' }).click()
  await expect(page.locator('.customer-count')).toContainText('1 von')
})
