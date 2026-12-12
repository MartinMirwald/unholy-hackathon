import { expect, test } from '@playwright/test'
import { startDemoCheckIn } from './helpers.mjs'

// The homeowner's self check-in: intro, strict answers, German, and the live voice call with OpenAI's side
// played by the test (fake-realtime.mjs). No key or network is used.
test.use({ viewport: { width: 390, height: 844 } })

// Run as the consultant's demo of the check-in (signed in with the demo account), so the checklist can be read after.
async function startCheckIn(page, name = 'Huber') {
  await page.goto('/')
  await startDemoCheckIn(page)
  await page.locator('#customer-new-form input[name=name]').fill(name)
  await page.getByRole('button', { name: 'Start', exact: true }).click()
}

test('the intro explains the steps first, then the chat runs strict and ends with a review', async ({ page }) => {
  await startCheckIn(page)
  await expect(page.getByRole('heading', { name: 'Here is how it works' })).toBeVisible()
  await expect(page.locator('.customer-howto li')).toHaveCount(3)
  await expect(page.locator('.customer-howto')).toContainText('Talk with the assistant')
  await expect(page.locator('.customer-howto')).toContainText('Share photos right here')
  await expect(page.getByText('Everything is saved as you go. You can pause any time.')).toBeVisible()
  // One language switch: the top bar's EN | DE (no second English/Deutsch pair on the intro).
  await expect(page.locator('.lang-switch').getByRole('button', { name: 'EN', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'English', exact: true })).toHaveCount(0)
  await expect(page.locator('.bubble')).toHaveCount(0)
  await page.getByRole('button', { name: /Let’s get started/ }).click()
  const last = page.locator('.bubble.them').last()
  await expect(last).toContainText('Hello Huber')
  await expect(page.locator('.customer-steps li.now')).toHaveText('Talk')
  // "okay" is not an answer: nothing is filed and the question comes again.
  await page.locator('#customer-form input').fill('okay')
  await page.locator('#customer-form button.primary').click()
  await expect(last).toContainText('I could not catch an answer, could you tell me again?')
  await expect(page.locator('.customer-count')).toContainText('0 of')
  // An interpreted number is read back before it is filed.
  await page.locator('#customer-form input').fill('about 8 kWp')
  await page.locator('#customer-form button.primary').click()
  await expect(last).toContainText('Just to check')
  await expect(page.locator('.customer-count')).toContainText('0 of')
  await page.getByRole('button', { name: 'Yes, that’s right' }).click()
  await expect(page.locator('.customer-count')).toContainText('1 of')
  await page.locator('#customer-form input').fill('what do you mean?')
  await page.locator('#customer-form button.primary').click()
  await expect(last).toContainText('The choices are')
  await page.getByRole('button', { name: 'I don’t know' }).click()
  await expect(last).toContainText('your consultant will check it on site')
  for (let step = 0; step < 30 && !(await page.getByRole('button', { name: /Send to my installer/ }).count()); step++) {
    if (await page.getByRole('button', { name: 'Skip' }).count()) {
      await expect(page.locator('.customer-steps li.now')).toHaveText('Photos')
      await page.getByRole('button', { name: 'Skip' }).click()
    } else if (await page.locator('.customer-chips button').count()) await page.locator('.customer-chips button').first().click()
    else { await page.locator('#customer-form input').fill('In the basement'); await page.locator('#customer-form button.primary').click() }
    await page.waitForTimeout(120)
  }
  await expect(page.locator('.customer-steps li.now')).toHaveText('Send')
  await page.locator('.customer-review summary').click()
  await expect(page.locator('.customer-review')).toContainText('7-10 kWp')
  await expect(page.locator('.customer-review')).toContainText('open, checked on site')
  await page.getByRole('button', { name: /Send to my installer/ }).click()
  await expect(page.locator('.customer-done')).toContainText('Sent')
  // What was sent stays readable, and nothing in it can be changed.
  await page.locator('.customer-sent-review summary', { hasText: 'View what you sent' }).click()
  await expect(page.locator('.customer-sent-review')).toContainText('7-10 kWp')
  await expect(page.locator('.customer-sent-review')).toContainText('open, checked on site')
  await expect(page.locator('.customer-sent-review').locator('input, button, select, textarea')).toHaveCount(0)
  await page.goto('/#checklist')
  const size = page.locator('.check-item', { hasText: 'Desired system size' }).first()
  await expect(size).toContainText('about 8 kWp')
})

test('German end to end: intro, questions, chips and strictness, and the language survives a pause', async ({ page }) => {
  await startCheckIn(page, 'Weber')
  await page.locator('.lang-switch').getByRole('button', { name: 'DE', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'So funktioniert es' })).toBeVisible()
  await expect(page.locator('.customer-howto')).toContainText('Fotos direkt hier teilen')
  await page.getByRole('button', { name: /Los geht’s/ }).click()
  const last = page.locator('.bubble.them').last()
  await expect(last).toContainText('Hallo Weber')
  await expect(last).toContainText('Wie groß soll die Solaranlage ungefähr werden?')
  await expect(page.getByRole('button', { name: 'Ich weiß es nicht' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'So viel wie möglich' })).toBeVisible()
  await page.locator('#customer-form input').fill('ja')
  await page.locator('#customer-form button.primary').click()
  await expect(last).toContainText('Das habe ich leider nicht verstanden. Können Sie es bitte noch einmal sagen?')
  await page.locator('#customer-form input').fill('Was heißt das?')
  await page.locator('#customer-form button.primary').click()
  await expect(last).toContainText('Kilowatt-Peak')
  await page.getByRole('button', { name: 'So viel wie möglich' }).click()
  await expect(page.locator('.customer-count')).toContainText('1 von')
  await expect(last).toContainText('Möchten Sie, dass die Anlage Ihren Strom automatisch steuert')
  await page.getByRole('button', { name: 'Pausieren und zurück' }).click()
  // The paused demo check-in continues from its record, still in German.
  await page.goto('/#visit')
  await page.getByRole('button', { name: 'Selbstauskunft fortsetzen' }).click()
  await expect(page.locator('.customer-count')).toContainText('1 von')
  await expect(page.getByRole('button', { name: 'Ja', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Ja', exact: true }).click()
  await expect(page.locator('.customer-count')).toContainText('2 von')
  await page.goto('/#checklist')
  // The app is in German now: the checklist shows the German title and option; the filed value stays the English option.
  await expect(page.locator('.check-item', { hasText: 'Gewünschte Anlagengröße' }).first()).toContainText('So viel wie möglich')
})

test('voice call: only answers the homeowner said are filed, the heard words are shown, and a dropped call reconnects', async ({ page }) => {
  const { fakeRealtime } = await import('./fake-realtime.mjs')
  await page.addInitScript(fakeRealtime)
  const offers = []
  await page.route('**/api/bootstrap', async route => { const response = await route.fetch(); await route.fulfill({ response, json: { ...(await response.json()), realtime: { available: true, model: 'offline-fake', seconds: 900 } } }) })
  await page.route('**/api/realtime/session', async route => { offers.push(route.request().postDataJSON()); await route.fulfill({ json: { sdp: 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n', seconds: 900, id: '00000000-0000-4000-8000-00000000000' + offers.length } }) })
  await page.route('**/api/realtime/session/*/end', route => route.fulfill({ json: { closed: true } }))
  const emit = event => page.evaluate(event => window.__realtime.emit(event), event)
  const outputs = async () => (await page.evaluate(() => window.__realtime.sent)).filter(event => event.type === 'conversation.item.create' && event.item.type === 'function_call_output').map(event => JSON.parse(event.item.output))
  // A transcript counts only after a speech start of the same turn (real server VAD sends both).
  const said = async text => { await emit({ type: 'input_audio_buffer.speech_started' }); await emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: text }) }
  let calls = 0
  const record = (item, values, quote, confidence = 'high') => emit({ type: 'response.function_call_arguments.done', name: 'record_answer', call_id: 'call_' + ++calls, arguments: JSON.stringify({ item_id: item.id, values, quote, confidence }) })
  await startCheckIn(page)
  await page.getByRole('button', { name: /Let’s get started/ }).click()
  await page.getByRole('button', { name: 'Talk instead' }).click()
  await expect.poll(() => offers.length).toBe(1)
  expect(offers[0].mode).toBe('customer')
  expect(offers[0].language).toBe('en')
  expect(offers[0].resumed).toBe(false)
  const size = offers[0].agenda.find(item => /Desired system size/.test(item.title)), smart = offers[0].agenda.find(item => /smart energy/.test(item.title))
  // Only ids (with titles for reading) go to the server; it builds the wording itself.
  expect(Object.keys(size)).toEqual(['id', 'title'])
  await emit({ type: 'session.created' })
  await expect(page.locator('.customer-live')).toContainText('On a call')

  // "Okay." is filed as nothing.
  await said('Okay.')
  await record(size, ['5-7 kWp'], 'okay')
  await expect.poll(async () => (await outputs()).length).toBe(1)
  expect((await outputs())[0]).toMatchObject({ ok: false, filed: false })
  expect((await outputs())[0].error).toMatch(/has not given this answer/)
  // Words the homeowner never said: the app waits for the transcript, then refuses and offers to skip after two tries.
  await record(size, ['7-10 kWp'], 'about eight kilowatt peak')
  await said('Hmm.')
  await expect.poll(async () => (await outputs()).length).toBe(2)
  expect((await outputs())[1].ok).toBe(false)
  expect((await outputs())[1].error).toMatch(/asked for this answer 2 times/)
  await expect(page.locator('.customer-count')).toContainText('0 of')

  // The live line shows what was heard while the homeowner speaks.
  await emit({ type: 'input_audio_buffer.speech_started' })
  await emit({ type: 'conversation.item.input_audio_transcription.delta', delta: 'About eig' })
  await expect(page.locator('.customer-heard')).toContainText('About eig')
  await expect(page.locator('.customer-heard')).toContainText('Not right? Just say it again.')
  await said('About eight, I think.')
  await expect(page.locator('.customer-heard')).toContainText('About eight, I think.')
  // Low confidence: read back first, filed only after the homeowner confirms.
  await record(size, ['7-10 kWp'], 'about eight', 'low')
  await expect.poll(async () => (await outputs()).length).toBe(3)
  expect((await outputs())[2].error).toMatch(/Read the answer back/)
  await expect(page.locator('.customer-count')).toContainText('0 of')
  await said('Yes.')
  await record(size, ['7-10 kWp'], 'yes')
  await expect.poll(async () => (await outputs()).length).toBe(4)
  expect((await outputs())[3]).toMatchObject({ ok: true, filed: { item_id: size.id, values: ['7-10 kWp'] } })
  await expect(page.locator('.customer-count')).toContainText('1 of')
  // That "Yes." already answered the read-back: it cannot answer the next question too.
  await record(smart, ['Yes'], 'yes')
  await said('No, thanks.')
  await expect.poll(async () => (await outputs()).length).toBe(5)
  expect((await outputs())[4].ok).toBe(false)
  await record(smart, ['No'], 'no thanks')
  await expect.poll(async () => (await outputs()).length).toBe(6)
  expect((await outputs())[5].ok).toBe(true)
  await expect(page.locator('.customer-count')).toContainText('2 of')

  // The connection drops: the answers stay, and one tap reconnects without starting over.
  await page.evaluate(() => window.__realtime.channel.close())
  await expect(page.locator('.customer-dropped')).toContainText('The call dropped. Your answers are saved.')
  await expect(page.locator('.customer-count')).toContainText('2 of')
  await page.locator('.customer-dropped').getByRole('button', { name: 'Reconnect' }).click()
  await expect.poll(() => offers.length).toBe(2)
  expect(offers[1].resumed).toBe(true)
  expect(offers[1].agenda.some(item => item.id === size.id || item.id === smart.id)).toBe(false)
  await emit({ type: 'session.created' })
  await expect(page.locator('.customer-live')).toContainText('On a call')
  await page.getByRole('button', { name: 'End call' }).click()
  await expect(page.locator('.customer-dropped')).toHaveCount(0)
  await page.goto('/#checklist')
  const row = page.locator('.check-item', { hasText: 'Desired system size' }).first()
  await expect(row).toContainText('7-10 kWp')
  await expect(row).toContainText('About eight, I think.')
})

test('a German call asks the model for German, with German wording next to the options it files', async ({ page }) => {
  const { fakeRealtime } = await import('./fake-realtime.mjs')
  await page.addInitScript(fakeRealtime)
  let offer
  await page.route('**/api/bootstrap', async route => { const response = await route.fetch(); await route.fulfill({ response, json: { ...(await response.json()), realtime: { available: true, model: 'offline-fake', seconds: 900 } } }) })
  await page.route('**/api/realtime/session', async route => { offer = route.request().postDataJSON(); await route.fulfill({ json: { sdp: 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n', seconds: 900, id: '00000000-0000-4000-8000-000000000009' } }) })
  await page.route('**/api/realtime/session/*/end', route => route.fulfill({ json: { closed: true } }))
  await startCheckIn(page, 'Weber')
  await page.locator('.lang-switch').getByRole('button', { name: 'DE', exact: true }).click()
  await page.getByRole('button', { name: /Los geht’s/ }).click()
  await page.getByRole('button', { name: 'Lieber sprechen' }).click()
  await expect.poll(() => offer?.language).toBe('de')
  const smart = offer.agenda.find(item => /smart energy/.test(item.title))
  expect(Object.keys(smart)).toEqual(['id', 'title'])
  await page.evaluate(() => window.__realtime.emit({ type: 'session.created' }))
  await expect(page.locator('.customer-live')).toContainText('Im Gespräch')
  await page.evaluate(() => { window.__realtime.emit({ type: 'input_audio_buffer.speech_started' }); window.__realtime.emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Ja, gerne.' }) })
  await page.evaluate(id => window.__realtime.emit({ type: 'response.function_call_arguments.done', name: 'record_answer', call_id: 'c1', arguments: JSON.stringify({ item_id: id, values: ['Ja'], quote: 'ja gerne', confidence: 'high' }) }), smart.id)
  await expect(page.locator('.customer-count')).toContainText('1 von')
  await expect(page.locator('.customer-heard')).toContainText('Ja, gerne.')
  await page.getByRole('button', { name: 'Auflegen' }).click()
  await page.goto('/#checklist')
  await expect(page.locator('.check-item', { hasText: 'intelligentes Energiemanagement' }).first()).toContainText('Ja, gerne.')
})

test('with a model connected, the homeowner\'s words still decide; a read-back is not carried into a call', async ({ page }) => {
  const { fakeRealtime } = await import('./fake-realtime.mjs')
  await page.addInitScript(fakeRealtime)
  // The stand-in model claims an answer for everything and words its own reply.
  let model = { intent: 'answer', values: ['As much as possible'], say: 'MODEL: noted, next question.' }
  await page.route('**/api/customer-turn', route => route.fulfill({ json: model }))
  await page.route('**/api/bootstrap', async route => { const response = await route.fetch(); await route.fulfill({ response, json: { ...(await response.json()), connected: true, realtime: { available: true, model: 'offline-fake', seconds: 900 } } }) })
  let offer
  await page.route('**/api/realtime/session', async route => { offer = route.request().postDataJSON(); await route.fulfill({ json: { sdp: 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n', seconds: 900, id: '00000000-0000-4000-8000-000000000011' } }) })
  await page.route('**/api/realtime/session/*/end', route => route.fulfill({ json: { closed: true } }))
  await startCheckIn(page)
  await page.getByRole('button', { name: /Let’s get started/ }).click()
  const last = page.locator('.bubble.them').last()
  const send = async text => { await page.locator('#customer-form input').fill(text); await page.locator('#customer-form button.primary').click() }
  await send('the weather is nice today')
  await expect(last).not.toContainText('MODEL')
  await expect(page.locator('.customer-count')).toContainText('0 of')
  model = { intent: 'unknown', values: [], say: 'MODEL: fine, skipping.' }
  await send('okay')
  await expect(last).toContainText('I could not catch an answer')
  await expect(page.locator('.customer-count')).toContainText('0 of')
  // An interpreted answer is read back in the app's own words, never the model's.
  model = { intent: 'confirm', values: ['7-10 kWp'], say: 'MODEL: I filed 7-10 kWp for you.' }
  await send('about 8 kWp')
  await expect(last).toContainText('Just to check: “7-10 kWp”. Is that right?')
  await expect(page.getByRole('button', { name: 'Yes, that’s right' })).toBeVisible()
  // Starting a call drops the pending read-back: a "yes" in the call does not file it.
  await page.getByRole('button', { name: 'Talk instead' }).click()
  await expect.poll(() => offer?.mode).toBe('customer')
  await page.evaluate(() => window.__realtime.emit({ type: 'session.created' }))
  const size = offer.agenda.find(item => /Desired system size/.test(item.title))
  await page.evaluate(() => { window.__realtime.emit({ type: 'input_audio_buffer.speech_started' }); window.__realtime.emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Yes.' }) })
  await page.evaluate(id => window.__realtime.emit({ type: 'response.function_call_arguments.done', name: 'record_answer', call_id: 'c1', arguments: JSON.stringify({ item_id: id, values: ['7-10 kWp'], quote: 'yes', confidence: 'high' }) }), size.id)
  // The same tool call delivered twice is answered once.
  await page.evaluate(id => window.__realtime.emit({ type: 'response.function_call_arguments.done', name: 'record_answer', call_id: 'c1', arguments: JSON.stringify({ item_id: id, values: ['7-10 kWp'], quote: 'yes', confidence: 'high' }) }), size.id)
  const outputs = await page.evaluate(() => window.__realtime.sent.filter(event => event.type === 'conversation.item.create' && event.item.type === 'function_call_output').map(event => JSON.parse(event.item.output)))
  expect(outputs).toHaveLength(1)
  expect(outputs[0].ok).toBe(false)
  await expect(page.locator('.customer-count')).toContainText('0 of')
  // Two answers for the same item waiting for words: the older one is closed quietly, so the assistant speaks once.
  const creates = () => page.evaluate(() => window.__realtime.sent.filter(event => event.type === 'response.create').length)
  const before = await creates()
  for (const id of ['c2', 'c3']) await page.evaluate(([callId, item]) => window.__realtime.emit({ type: 'response.function_call_arguments.done', name: 'record_answer', call_id: callId, arguments: JSON.stringify({ item_id: item, values: ['5-7 kWp'], quote: 'five to seven kWp', confidence: 'high' }) }), [id, size.id])
  await page.evaluate(() => { window.__realtime.emit({ type: 'input_audio_buffer.speech_started' }); window.__realtime.emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Five to seven kWp.' }) })
  const late = await page.evaluate(() => window.__realtime.sent.filter(event => event.type === 'conversation.item.create' && event.item.type === 'function_call_output').map(event => [event.item.call_id, JSON.parse(event.item.output)]))
  expect(late.map(([id]) => id)).toEqual(['c1', 'c2', 'c3'])
  expect(late[1][1].error).toMatch(/Replaced by a newer record_answer/)
  expect(late[2][1].ok).toBe(true)
  expect(await creates()).toBe(before + 1)
  await expect(page.locator('.customer-count')).toContainText('1 of')
})

// ---- Word by word: the assistant's bubble grows with its speech, one bubble per turn. ----
async function liveCall(page) {
  const { fakeRealtime } = await import('./fake-realtime.mjs')
  await page.addInitScript(fakeRealtime)
  await page.route('**/api/bootstrap', async route => { const response = await route.fetch(); await route.fulfill({ response, json: { ...(await response.json()), realtime: { available: true, model: 'offline-fake', seconds: 900 } } }) })
  await page.route('**/api/realtime/session', route => route.fulfill({ json: { sdp: 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n', seconds: 900, id: '00000000-0000-4000-8000-000000000021' } }))
  await page.route('**/api/realtime/session/*/end', route => route.fulfill({ json: { closed: true } }))
  await startCheckIn(page)
  await page.getByRole('button', { name: /Let’s get started/ }).click()
  await page.getByRole('button', { name: 'Talk instead' }).click()
  await expect.poll(() => page.evaluate(() => Boolean(window.__realtime.channel))).toBe(true)
  await page.evaluate(() => window.__realtime.emit({ type: 'session.created' }))
  await expect(page.locator('.customer-live')).toContainText('On a call')
  return event => page.evaluate(event => window.__realtime.emit(event), event)
}

test('live call: the answer bubble grows word by word at speech pace and ends as the final transcript, one bubble per turn', async ({ page }) => {
  const emit = await liveCall(page)
  const before = await page.locator('.bubble.them').count()
  const final = 'Lovely, thank you. Next, roughly how big should the solar system be, in kilowatt peak?'
  await emit({ type: 'response.created', response: { id: 'resp_1' } })
  // Thinking: three soft dots before the first word.
  const turn = page.locator('.bubble.them').nth(before)
  await expect(turn.locator('.customer-dots i')).toHaveCount(3)
  await emit({ type: 'output_audio_buffer.started', response_id: 'resp_1' })
  // The model streams the whole transcript well ahead of its audio, in small pieces.
  for (const delta of final.match(/.{1,7}/g)) await emit({ type: 'response.output_audio_transcript.delta', response_id: 'resp_1', delta })
  await expect(turn).toHaveClass(/speaking/)
  const seen = []
  for (let sample = 0; sample < 6; sample++) { seen.push(await turn.locator('p').innerText()); await page.waitForTimeout(450) }
  // It grows over time, every step is the start of the final sentence, and it does not run ahead of speech.
  for (const text of seen) expect(final.startsWith(text.trim())).toBe(true)
  const counts = seen.map(text => text.trim().split(/\s+/).filter(Boolean).length)
  for (let index = 1; index < counts.length; index++) expect(counts[index]).toBeGreaterThanOrEqual(counts[index - 1])
  expect(counts.at(-1)).toBeGreaterThan(counts[0])
  expect(counts.at(-1)).toBeLessThan(final.split(' ').length)
  // The aria-live region stays silent while it grows.
  await expect(page.locator('#customer-announce')).not.toContainText('Lovely')
  await emit({ type: 'response.output_audio_transcript.done', response_id: 'resp_1', transcript: final })
  await emit({ type: 'response.done', response: { id: 'resp_1', status: 'completed' } })
  // The audio has played out: the words catch up and the caret goes.
  await emit({ type: 'output_audio_buffer.stopped', response_id: 'resp_1' })
  await expect(turn.locator('p')).toHaveText(final)
  await expect(turn).not.toHaveClass(/speaking/)
  await expect(page.locator('.bubble.them')).toHaveCount(before + 1)
  await expect(page.locator('#customer-announce')).toHaveText(final)

  // A tool-only response leaves no bubble behind.
  await emit({ type: 'response.created', response: { id: 'resp_2' } })
  await emit({ type: 'response.done', response: { id: 'resp_2', status: 'completed' } })
  await expect(page.locator('.bubble.them')).toHaveCount(before + 1)

  // The homeowner talks over the next answer: the words heard so far stay, marked as interrupted, without "…".
  await emit({ type: 'response.created', response: { id: 'resp_3' } })
  await emit({ type: 'output_audio_buffer.started', response_id: 'resp_3' })
  const long = 'Great. And do you already know if you would like a battery storage system, so you can use your own power in the evening?'
  for (const delta of long.match(/.{1,9}/g)) await emit({ type: 'response.output_audio_transcript.delta', response_id: 'resp_3', delta })
  const cut = page.locator('.bubble.them').nth(before + 1)
  await expect.poll(async () => (await cut.locator('p').innerText()).split(/\s+/).length).toBeGreaterThan(2)
  await emit({ type: 'input_audio_buffer.speech_started' })
  await emit({ type: 'output_audio_buffer.cleared', response_id: 'resp_3' })
  await expect(cut).toHaveClass(/interrupted/)
  const kept = await cut.locator('p').innerText()
  expect(long.startsWith(kept)).toBe(true)
  expect(kept.length).toBeLessThan(long.length)
  expect(kept).not.toMatch(/…|\.\.\.$/)
  await expect(cut.locator('.bubble-note')).toHaveText('Interrupted')
  // The full transcript that arrives after the cut does not replace what was heard, and no second bubble appears.
  await emit({ type: 'response.output_audio_transcript.done', response_id: 'resp_3', transcript: long })
  await emit({ type: 'response.done', response: { id: 'resp_3', status: 'cancelled', status_details: { reason: 'turn_detected' } } })
  await page.waitForTimeout(300)
  await expect(cut.locator('p')).toHaveText(kept)
  await expect(page.locator('.bubble.them')).toHaveCount(before + 2)
  // The homeowner's words come after the cut answer, and the interruption filed nothing.
  await emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Sorry, one moment.' })
  await expect(page.locator('.bubble').last()).toHaveText('Sorry, one moment.')
  await expect(page.locator('.customer-count')).toContainText('0 of')

  // The homeowner's transcript often arrives after the answer to it has started: it still goes above that answer.
  await emit({ type: 'input_audio_buffer.speech_started' })
  await emit({ type: 'response.created', response: { id: 'resp_4' } })
  await emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Can I think about it?' })
  await expect(page.locator('.bubble').last()).toHaveClass(/speaking/)
  await expect(page.locator('.bubble').nth(-2)).toHaveText('Can I think about it?')
  // A response that is still speaking when the call ends is shown whole, without a caret.
  await emit({ type: 'response.output_audio_transcript.delta', response_id: 'resp_4', delta: 'No problem, take your time. ' })
  await emit({ type: 'response.output_audio_transcript.done', response_id: 'resp_4', transcript: 'No problem, take your time.' })
  await page.getByRole('button', { name: 'End call' }).click()
  await expect(page.locator('.bubble.them').nth(before + 2).locator('p')).toHaveText('No problem, take your time.')
  await expect(page.locator('.bubble.speaking')).toHaveCount(0)
  // After the call the open question is asked once more, so the chips below belong to the last bubble.
  await expect(page.locator('.bubble.them')).toHaveCount(before + 4)
})

test('typed mode: the reply types out word by word, and tapping a chip finishes it at once', async ({ page }) => {
  await startCheckIn(page)
  await page.getByRole('button', { name: /Let’s get started/ }).click()
  const last = page.locator('.bubble.them').last()
  await expect(last).toContainText('Hello Huber')
  await expect(last).not.toHaveClass(/speaking/)
  await page.locator('#customer-form input').fill('what do you mean?')
  await page.locator('#customer-form button.primary').click()
  const reply = page.locator('.bubble.them').last()
  // First the thinking dots, then a growing text, then the whole explanation.
  const first = await reply.locator('p').innerText()
  await expect(reply).toHaveClass(/speaking/)
  await expect(reply).toContainText('The choices are')
  await expect(reply).not.toHaveClass(/speaking/)
  expect(first.length).toBeLessThan((await reply.locator('p').innerText()).length)
  await expect(page.locator('#customer-announce')).toContainText('The choices are')
  // Tapping a chip while a reply is still typing shows that reply whole at once.
  await page.locator('#customer-form input').fill('okay')
  await page.locator('#customer-form button.primary').click()
  await page.getByRole('button', { name: 'I don’t know' }).click()
  const typed = page.locator('.bubble.them').nth(-2)
  await expect(typed).not.toHaveClass(/speaking/)
  await expect(typed).toContainText('could you tell me again?')
  await expect(page.locator('.customer-count')).toContainText('1 of')
})

test('typed mode with reduced motion shows each reply at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await startCheckIn(page)
  await page.getByRole('button', { name: /Let’s get started/ }).click()
  await page.locator('#customer-form input').fill('what do you mean?')
  await page.locator('#customer-form button.primary').click()
  const reply = page.locator('.bubble.them').last()
  expect(await reply.locator('p').innerText()).toContain('The choices are')
  // The render right after the reply does not swallow the announcement: the live region sits outside the page.
  await expect(page.locator('#customer-announce')).toContainText('The choices are')
  await expect(page.locator('#customer-announce')).toHaveCount(1)
  expect(await page.locator('#customer-announce').evaluate(node => node.parentElement === document.body)).toBe(true)
  // A fast tap right after: the next reply is announced too.
  await page.getByRole('button', { name: 'I don’t know' }).click()
  await expect(page.locator('#customer-announce')).toContainText('your consultant will check it on site')
})

// The browser's own voice (no live call): a stand-in speechSynthesis that the test drives by hand.
async function browserVoice(page) {
  await page.addInitScript(() => {
    window.__spoken = []
    class Utterance { constructor(text) { this.text = text } }
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: Utterance, configurable: true, writable: true })
    Object.defineProperty(window, 'speechSynthesis', { value: { speak: utterance => window.__spoken.push(utterance), cancel() {} }, configurable: true })
    // Nothing to listen with: the check-in then asks to type, which is fine here.
    delete window.SpeechRecognition; delete window.webkitSpeechRecognition
  })
  await startCheckIn(page)
  await page.getByRole('button', { name: /Let’s get started/ }).click()
  await page.getByRole('button', { name: 'Voice off' }).click()
  await page.locator('#customer-form input').fill('what do you mean?')
  await page.locator('#customer-form button.primary').click()
  const reply = page.locator('.bubble.them').last()
  await expect(reply).toHaveClass(/speaking/)
  const text = await page.evaluate(() => window.__spoken.at(-1).text)
  expect(text).toContain('The choices are')
  return { reply, text }
}

test('browser voice: when word boundaries stop without an end event, the bubble catches up on its own', async ({ page }) => {
  const { reply } = await browserVoice(page)
  // Two words are spoken, then the voice goes silent: no more boundaries, no 'end'.
  await page.evaluate(() => { const voice = window.__spoken.at(-1); voice.onboundary({ name: 'word', charIndex: 0 }); voice.onboundary({ name: 'word', charIndex: 3 }) })
  await page.waitForTimeout(600)
  await expect(reply).toHaveClass(/speaking/)
  expect((await reply.locator('.shown').innerText()).split(/\s+/).length).toBeLessThan(4)
  // The watchdog (about 1.5 s) lets the words catch up.
  await expect(reply).not.toHaveClass(/speaking/, { timeout: 4000 })
  await expect(reply.locator('p')).toContainText('The choices are')
})

test('browser voice: a speech error ends the bubble like the end of speech', async ({ page }) => {
  const { reply } = await browserVoice(page)
  await page.evaluate(() => { const voice = window.__spoken.at(-1); voice.onboundary({ name: 'word', charIndex: 0 }); voice.onerror({ type: 'error', error: 'synthesis-failed' }) })
  await expect(reply).not.toHaveClass(/speaking/, { timeout: 2000 })
  await expect(reply.locator('p')).toContainText('The choices are')
})

test('hanging up mid-sentence keeps only the words heard, asks the open question again, and EN | DE waits for the call to end', async ({ page }) => {
  const emit = await liveCall(page)
  // During the call the language cannot be switched: the call speaks one language.
  await expect(page.locator('[data-action="set-lang"]')).toHaveCount(2)
  for (const button of await page.locator('[data-action="set-lang"]').all()) await expect(button).toBeDisabled()
  const before = await page.locator('.bubble.them').count()
  const long = 'Great. And do you already know if you would like a battery storage system, so you can use your own power in the evening?'
  await emit({ type: 'response.created', response: { id: 'resp_h' } })
  await emit({ type: 'output_audio_buffer.started', response_id: 'resp_h' })
  for (const delta of long.match(/.{1,9}/g)) await emit({ type: 'response.output_audio_transcript.delta', response_id: 'resp_h', delta })
  await emit({ type: 'response.output_audio_transcript.done', response_id: 'resp_h', transcript: long })
  const cut = page.locator('.bubble.them').nth(before)
  await expect.poll(async () => (await cut.locator('p').innerText()).split(/\s+/).length).toBeGreaterThan(2)
  // The voice is still playing when the homeowner hangs up.
  await page.getByRole('button', { name: 'End call' }).click()
  await expect(cut).toHaveClass(/interrupted/)
  const kept = await cut.locator('p').innerText()
  expect(long.startsWith(kept)).toBe(true)
  expect(kept.length).toBeLessThan(long.length)
  await page.waitForTimeout(300)
  await expect(cut.locator('p')).toHaveText(kept)
  // The open question is asked once more, as the last bubble, so it matches the chips.
  const again = page.locator('.bubble.them').last()
  await expect(page.locator('.bubble.them')).toHaveCount(before + 2)
  await expect(again).not.toHaveClass(/speaking/)
  const hello = await page.locator('.bubble.them').first().locator('p').innerText()
  expect(hello.endsWith((await again.locator('p').innerText()).trim())).toBe(true)
  await expect(page.locator('.customer-chips')).toBeVisible()
  for (const button of await page.locator('[data-action="set-lang"]').all()) await expect(button).toBeEnabled()
  // The record keeps what was heard, not the full sentence.
  await page.goto('/#conversation')
  await expect(page.locator('main')).toContainText(kept)
  await expect(page.locator('main')).not.toContainText('use your own power in the evening')
})
