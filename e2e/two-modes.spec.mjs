import { expect, test } from '@playwright/test'
import { signIn, signOut, startDemoCheckIn, startOwnCheckIn, startVisit, passTalk, markCostly } from './helpers.mjs'

test.use({ viewport: { width: 390, height: 844 } })

test('home asks who you are; the consultant is guided through talk, photos and review, and the visit becomes a record', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /fills in its own checklist/ })).toBeVisible()
  // Home holds the two roles and nothing else: the customer list lives in the navigation only.
  await expect(page.locator('#main button, #main a')).toHaveCount(4)
  await expect(page.locator('#topbar').getByRole('button', { name: 'New visit' })).toHaveCount(0)
  // Who are you leads to the sign-in for that role; the demo account gets a judge in with one tap.
  await page.getByRole('button', { name: /I’m the consultant/ }).click()
  await expect(page.getByRole('heading', { name: 'Sign in as consultant' })).toBeVisible()
  await page.getByRole('button', { name: 'Use demo account' }).click()
  await page.getByRole('button', { name: /Start a site visit/ }).click()
  await page.locator('#customer-new-form input[name=name]').fill('Weber guided visit')
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Visit with Weber guided visit' })).toBeVisible()
  await expect(page.getByText('3 short steps. Everything is saved as you go.')).toBeVisible()
  await page.getByRole('button', { name: /Let’s start/ }).click()
  await expect(page.getByRole('button', { name: /Record now/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Upload a recording/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Upload a transcript/ })).toBeVisible()
  // One language switch on the screen: the top bar's EN | DE sets the app and the conversation together.
  await expect(page.getByRole('button', { name: 'Deutsch', exact: true })).toHaveCount(0)
  await page.locator('.lang-switch').getByRole('button', { name: 'DE', exact: true }).click()
  await expect(page.getByRole('button', { name: /Jetzt aufnehmen/ })).toBeVisible()
  await page.locator('.lang-switch').getByRole('button', { name: 'EN', exact: true }).click()
  await expect(page.getByRole('button', { name: /Record now/ })).toBeVisible()
  // The experimental voice panel and its wording are not part of the guided visit.
  await expect(page.getByText(/next pause|WebRTC/)).toHaveCount(0)
  await passTalk(page)
  await expect(page.getByRole('heading', { name: 'The photos' })).toBeVisible()
  await expect(page.locator('.guide-photo')).toHaveCount(6)
  await page.getByRole('button', { name: /Continue to review/ }).click()
  await expect(page.getByRole('heading', { name: 'Review' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Worth asking before you leave' })).toBeVisible()
  await expect(page.locator('.guide-ask li').first()).toContainText(/Ask|Confirm|disagree/)
  // Finish waits for the costly photos: one sentence, and each photo can be marked here.
  await expect(page.getByRole('button', { name: 'Finish visit' })).toHaveCount(0)
  await expect(page.locator('.talk-gate')).toContainText('costly items are still open')
  await markCostly(page)
  await page.getByRole('button', { name: 'Finish visit' }).click()
  // The record: whose it is, one calm line, a summary, and one tab bar as the only way around.
  await expect(page.locator('.record-who')).toContainText('Weber guided visit')
  await expect(page.locator('.flash-line')).toHaveText('Visit finished and saved.')
  const tabs = page.getByRole('navigation', { name: 'Record' })
  await expect(tabs.getByRole('link')).toHaveText(['Overview', 'Talk', 'Checklist', 'Photos', 'Handover'])
  await expect(page.locator('.figures .figure')).toHaveCount(3)
  // Each section is reached once, from the tab bar.
  await expect(page.locator('#main a[href="#checklist"], #main a[href="#photos"], #main a[href="#handover"], #main [data-action="transcript"]')).toHaveCount(3)
  await expect(page.locator('.continue-card')).toHaveCount(0)
  await tabs.getByRole('link', { name: 'Checklist' }).click()
  await expect(page.getByRole('heading', { name: 'Checklist' })).toBeVisible()
  await expect(page.locator('.flash-line')).toHaveCount(0)
  await page.locator('.record-bar .back').click()
  await expect(page.locator('table.records')).toContainText('Weber guided visit')
  await expect(page.locator('table.records')).toContainText('Done')
  // A customer in the list always opens the record, never the guided flow.
  await page.locator('table.records tr', { hasText: 'Weber guided visit' }).click()
  await expect(page.locator('.record-who')).toContainText('Weber guided visit')
  await expect(page.locator('.guide')).toHaveCount(0)
})

test('an unfinished visit opens as a record with one way to continue', async ({ page }) => {
  await page.goto('/')
  await startVisit(page)
  await page.locator('#customer-new-form input[name=name]').fill('Bauer')
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByRole('button', { name: /Let’s start/ }).click()
  // A German conversation makes a German record: its tabs follow.
  await page.locator('.lang-switch').getByRole('button', { name: 'DE', exact: true }).click()
  await page.goto('/#customers')
  await expect(page.getByRole('button', { name: /New site visit/ })).toHaveCount(0)
  await page.locator('table.records tr', { hasText: 'Bauer' }).click()
  await expect(page.locator('.record-who')).toContainText('Bauer')
  await expect(page.locator('.continue-card')).toContainText('Schritt 1 von 3')
  await expect(page.getByRole('navigation', { name: 'Kundenakte' }).getByRole('link')).toHaveText(['Übersicht', 'Gespräch', 'Checkliste', 'Fotos', 'Übergabe'])
  await page.getByRole('button', { name: 'Termin fortsetzen' }).click()
  await expect(page.getByRole('heading', { name: 'Das Gespräch' })).toBeVisible()
})

test('the demo is labelled as a demo and can be left', async ({ page }) => {
  await page.goto('/')
  const before = await (await page.request.get('/api/survey/customers')).json()
  await page.getByRole('button', { name: 'See a demo' }).click()
  await page.getByRole('button', { name: 'Quick tour: every status and flag' }).click()
  await expect(page.locator('.demo-banner')).toContainText('Demo')
  await page.getByRole('button', { name: 'Exit demo' }).click()
  await expect(page.getByRole('heading', { name: /fills in its own checklist/ })).toBeVisible()
  // The demo saved nothing: a consultant who signs in now has no customers.
  await signIn(page)
  await page.goto('/#customers')
  const after = await (await page.request.get('/api/survey/customers')).json()
  expect(after.records.map(record => record.id)).toEqual(before.records.map(record => record.id))
})

test('a customer answers alone: explanation on request, "I don\'t know" stays open, the checklist shows their words', async ({ page }) => {
  // Run as the consultant's demo of the check-in, so the checklist can be read afterwards.
  await page.goto('/')
  await startDemoCheckIn(page)
  await page.locator('#customer-new-form input[name=name]').fill('Huber')
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await page.getByRole('button', { name: /Let’s get started/ }).click()
  const last = page.locator('.bubble.them').last()
  await expect(last).toContainText('Hello Huber')
  await page.locator('#customer-form input').fill('what do you mean?')
  await page.locator('#customer-form button.primary').click()
  await expect(last).toContainText('The choices are')
  await page.getByRole('button', { name: 'I don’t know' }).click()
  await expect(last).toContainText('your consultant will check it on site')
  await page.getByRole('button', { name: 'Yes', exact: true }).click()
  await expect(page.locator('.customer-count')).toContainText('2 of')
  for (let step = 0; step < 30 && !(await page.getByRole('button', { name: /Send to my installer/ }).count()); step++) {
    if (await page.getByRole('button', { name: 'Skip' }).count()) await page.getByRole('button', { name: 'Skip' }).click()
    else if (await page.locator('.customer-chips button').count()) await page.locator('.customer-chips button').first().click()
    else { await page.locator('#customer-form input').fill('In the basement'); await page.locator('#customer-form button.primary').click() }
    await page.waitForTimeout(120)
  }
  await page.getByRole('button', { name: /Send to my installer/ }).click()
  await expect(page.locator('.customer-done')).toContainText('Sent')
  await expect(page.getByRole('button', { name: /Installer view/ })).toHaveCount(0)
  await page.goto('/#checklist')
  await expect(page.locator('.check-item', { hasText: 'smart energy management' }).first()).toContainText('Customer said')
  await expect(page.locator('.check-item', { hasText: 'Desired system size' }).first()).toContainText('missing')
  // A demo is never saved as a customer.
  await page.goto('/#customers')
  await expect(page.getByText('No customers yet')).toBeVisible()
})

test('a self check-in can be paused and continues where it stopped', async ({ page }) => {
  await page.goto('/')
  await startOwnCheckIn(page)
  await page.locator('#customer-new-form input[name=name]').fill('Huber paused check-in')
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await page.getByRole('button', { name: /Let’s get started/ }).click()
  await page.locator('.customer-chips button').first().click()
  await expect(page.locator('.customer-count')).toContainText('1 of')
  await page.getByRole('button', { name: 'Pause and go back' }).click()
  // Records never show on Home: the homeowner gets one way back into their own check-in.
  await expect(page.getByText(/Continue with Huber paused check-in/)).toHaveCount(0)
  await page.getByRole('button', { name: /Continue your self check-in/ }).click()
  await expect(page.locator('.customer-count')).toContainText('1 of')
  await expect(page.locator('.bubble.you')).toHaveCount(1)
  // A homeowner never sees the consultant's pages: they lead back to the check-in.
  await page.goto('/#customers')
  await expect(page.locator('.customer-count')).toContainText('1 of')
  await page.goto('/#checklist')
  await expect(page.locator('.record-tabs')).toHaveCount(0)
  // Another user on the same device sees nothing of it; signed in again, it continues.
  await page.goto('/#home')
  await signOut(page)
  await signIn(page, 'consultant')
  await page.goto('/#customers')
  await expect(page.getByText('No customers yet')).toBeVisible()
  await signOut(page)
  await signIn(page, 'homeowner')
  await page.getByRole('button', { name: /Continue your self check-in/ }).click()
  await expect(page.locator('.customer-count')).toContainText('1 of')
})

// The live voice call of customer mode, with OpenAI's side played by the test.
test('customer call: the voice model leads, answers are checked against the options and filed with the customer\'s words', async ({ page }) => {
  const { fakeRealtime } = await import('./fake-realtime.mjs')
  await page.addInitScript(fakeRealtime)
  let offer
  await page.route('**/api/bootstrap', async route => { const response = await route.fetch(); await route.fulfill({ response, json: { ...(await response.json()), realtime: { available: true, model: 'offline-fake', seconds: 900 } } }) })
  await page.route('**/api/realtime/session', async route => { offer = route.request().postDataJSON(); await route.fulfill({ json: { sdp: 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n', seconds: 900, id: '00000000-0000-4000-8000-000000000002' } }) })
  await page.route('**/api/realtime/session/*/end', route => route.fulfill({ json: { closed: true } }))
  const emit = event => page.evaluate(event => window.__realtime.emit(event), event)
  const sent = () => page.evaluate(() => window.__realtime.sent)
  await page.goto('/')
  await startDemoCheckIn(page)
  await page.locator('#customer-new-form input[name=name]').fill('Huber')
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await page.getByRole('button', { name: /Let’s get started/ }).click()
  await page.getByRole('button', { name: 'Talk instead' }).click()
  await expect.poll(() => offer?.mode).toBe('customer')
  expect(offer.agenda.length).toBeGreaterThan(10)
  await emit({ type: 'session.created' })
  await expect(page.locator('.customer-live')).toContainText('On a call')
  expect((await sent()).some(event => event.type === 'response.create')).toBe(true)
  const smart = offer.agenda.find(item => /smart energy/.test(item.title)), size = offer.agenda.find(item => /Desired system size/.test(item.title))
  await emit({ type: 'response.output_audio_transcript.done', transcript: 'Hi! Would you like the system to manage your energy automatically?' })
  // The model files an answer before the transcript of the sentence arrives.
  await emit({ type: 'response.function_call_arguments.done', name: 'record_answer', call_id: 'call_1', arguments: JSON.stringify({ item_id: smart.id, values: ['Yes'], quote: 'yes that sounds good', confidence: 'high' }) })
  await emit({ type: 'input_audio_buffer.speech_started' })
  await emit({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Yes, that sounds good.' })
  // An option that does not exist is refused, so the model has to ask again.
  await emit({ type: 'response.function_call_arguments.done', name: 'record_answer', call_id: 'call_2', arguments: JSON.stringify({ item_id: size.id, values: ['Huge'], quote: 'huge', confidence: 'high' }) })
  await emit({ type: 'response.function_call_arguments.done', name: 'skip_item', call_id: 'call_3', arguments: JSON.stringify({ item_id: size.id }) })
  const outputs = (await sent()).filter(event => event.type === 'conversation.item.create' && event.item.type === 'function_call_output').map(event => JSON.parse(event.item.output))
  expect(outputs[0].ok).toBe(true)
  expect(outputs[1].ok).toBe(false)
  expect(outputs[2].ok).toBe(true)
  await expect(page.locator('.bubble.you').last()).toContainText('Yes, that sounds good.')
  await expect(page.locator('.customer-count')).toContainText('2 of')
  await page.getByRole('button', { name: 'End call' }).click()
  await expect(page.getByRole('button', { name: 'Talk instead' })).toBeVisible()
  await page.goto('/#checklist')
  const row = page.locator('.check-item', { hasText: 'smart energy management' }).first()
  await expect(row).toContainText('Customer said')
  await expect(row).toContainText('Yes, that sounds good.')
  await expect(page.locator('.check-item', { hasText: 'Desired system size' }).first()).toContainText('missing')
})

test('a record keeps the conversation next to the checklist, photos and handover', async ({ page }) => {
  await page.goto('/#home')
  await page.getByRole('button', { name: 'See a demo' }).click()
  await page.getByRole('button', { name: /^Visit 1/ }).click()
  await page.goto('/#visit')
  const tabs = page.getByRole('navigation', { name: 'Record' })
  await expect(tabs).toContainText('Overview')
  await tabs.getByRole('link', { name: 'Talk' }).click()
  await expect(page).toHaveURL(/#conversation$/)
  await expect(page.locator('#dialog')).not.toBeVisible()
  await expect(page.locator('.transcript-lines li').first()).toContainText(/Speaker|Consultant|Homeowner/)
  await expect(page.locator('.transcript-lines')).toContainText('Consultant')
  await expect(page.getByRole('button', { name: 'Add recording' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Upload transcript' })).toBeVisible()
})

test('on a small phone the open record tab stays in view and nothing overflows', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto('/')
  await startVisit(page)
  await page.locator('#customer-new-form input[name=name]').fill('Klein')
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByRole('link', { name: 'Back' }).click()
  for (const tab of ['Overview', 'Talk', 'Checklist', 'Photos', 'Handover']) {
    await page.getByRole('navigation', { name: 'Record' }).getByRole('link', { name: tab }).click()
    const fits = await page.evaluate(() => {
      const bar = document.querySelector('.record-tabs').getBoundingClientRect()
      const active = document.querySelector('.record-tabs .active').getBoundingClientRect()
      const tabs = document.querySelector('.record-tabs')
      return active.left >= bar.left - 1 && active.right <= bar.right + 1 && document.documentElement.scrollWidth <= innerWidth && tabs.scrollWidth <= tabs.clientWidth
    })
    expect(fits, tab).toBe(true)
  }
})

// Martin's online saving, with sign-in: records are kept per user, so "another device" is this user's browser with
// its local record store gone (the account stays). The record comes back from the server and opens.
test('online customer records open in a fresh browser without a local data store', async ({ page, context }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /I’m the consultant/ }).waitFor()
  await context.setOffline(true)
  await expect(page.getByRole('dialog', { name: 'Connection required' })).toBeVisible()
  await context.setOffline(false)
  await expect(page.getByRole('dialog', { name: 'Connection required' })).toBeHidden()

  const name = 'Fictional customer from another device ' + Date.now()
  await startVisit(page)
  await page.locator('#customer-new-form input[name=name]').fill(name)
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(page).toHaveURL(/#guide/)
  const online = async () => (await (await page.request.get('/api/survey/customers')).json()).records.find(record => record.name === name)
  await expect.poll(online).toBeTruthy()
  const { id, ownerId } = await online()
  expect(ownerId).toBeTruthy()

  // The browser's copy of the records is gone (the sign-in stays): nothing of this customer is on the device.
  await page.goto('/load-guard.js')
  await page.evaluate(() => new Promise((resolve, reject) => {
    const remove = indexedDB.deleteDatabase('reonic-site-visit')
    remove.onsuccess = resolve
    remove.onerror = () => reject(remove.error)
    remove.onblocked = () => reject(new Error('blocked'))
  }))
  expect(await page.evaluate(async () => (await indexedDB.databases()).map(row => row.name))).not.toContain('reonic-site-visit')
  await page.goto('/#customers')
  await page.getByText(name, { exact: true }).click()
  await expect(page.locator('.record-who')).toContainText(name)
  // Opened from the server, then kept on this device again under the same owner.
  const local = await page.evaluate(key => new Promise(resolve => {
    const open = indexedDB.open('reonic-site-visit', 1)
    open.onsuccess = () => { const read = open.result.transaction('visit').objectStore('visit').get(key); read.onsuccess = () => resolve(read.result) }
  }), 'record:' + id)
  expect(local.ownerId).toBe(ownerId)
})
