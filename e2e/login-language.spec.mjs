import { expect, test } from '@playwright/test'
import { DEMO, signIn, signOut, startOwnCheckIn, startVisit, recordWithConsent, markCostly } from './helpers.mjs'

// Findings of the login and language review: sign-out with a recording, several tabs, the EN/DE switch keeping
// what was typed, role-specific sign-in, demo emails, German on every page, one way of counting.
test.use({ viewport: { width: 390, height: 844 } })

const switchTo = async (page, code) => {
  await page.locator('.lang-switch').getByRole('button', { name: code, exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('lang', code.toLowerCase())
}
async function newVisit(page, name = 'Weber') {
  await page.goto('/')
  await startVisit(page)
  await page.locator('#customer-new-form input[name=name]').fill(name)
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
}
/** Every key of the visit store, and the values asked for. */
const stored = (page, keys = []) => page.evaluate(keys => new Promise(resolve => {
  const open = indexedDB.open('reonic-site-visit', 1)
  open.onsuccess = () => {
    const store = open.result.transaction('visit').objectStore('visit')
    const all = store.getAllKeys()
    all.onsuccess = () => {
      const values = {}
      let left = keys.length
      if (!left) return resolve({ keys: all.result, values })
      for (const key of keys) { const read = store.get(key); read.onsuccess = () => { values[key] = read.result ?? null; if (!--left) resolve({ keys: all.result, values }) } }
    }
  }
}), keys)

test('sign-out during a recording saves the audio to that user and leaves nothing for the next one', async ({ page }) => {
  await page.route('**/api/bootstrap', async route => { const response = await route.fetch(); await route.fulfill({ response, json: { ...(await response.json()), transcription: null } }) })
  await newVisit(page)
  await page.getByRole('button', { name: /Let’s start/ }).click()
  await recordWithConsent(page)
  await expect(page.getByText('Copilot is listening')).toBeVisible()
  // The first checkpoint names its visit and owner.
  await expect.poll(async () => (await stored(page)).keys.filter(key => key.startsWith('draft:')).length, { timeout: 8000 }).toBe(1)
  const { values } = await stored(page, ['draft:active', 'active'])
  const visitId = values.active.id
  expect(values['draft:active']).toMatchObject({ visitId, ownerId: values.active.ownerId })
  expect(values.active.ownerId).toBeTruthy()
  await page.evaluate(() => { location.hash = 'home' })
  await signOut(page)
  // The draft is gone; the audio is in the consultant's own record, not transcribed.
  const after = await stored(page, ['record:' + visitId, 'active'])
  expect(after.keys.filter(key => key.startsWith('draft:'))).toEqual([])
  expect(after.values['record:' + visitId].state.recordings).toHaveLength(1)
  expect(after.values['record:' + visitId].state.recordings[0].audio.size ?? 1).toBeGreaterThan(0)
  expect(after.values.active.recordings).toEqual([])
  // The next user, after a reload too, sees no recording of the last one.
  await signIn(page, 'homeowner')
  await page.reload()
  await expect(page.locator('.account-button')).toBeVisible()
  expect((await stored(page, ['active'])).values.active.recordings || []).toEqual([])
  await expect(page.locator('.recording-card')).toHaveCount(0)
  // Signing the consultant in again: the recording is in their record.
  await signOut(page)
  await signIn(page, 'consultant')
  await page.goto('/#customers')
  await page.locator('table.records tbody tr', { hasText: 'Weber' }).first().click()
  await page.locator('.record-tabs a[href="#conversation"]').click()
  await expect(page.locator('.recording-card')).toHaveCount(1)
})

test('a draft of another visit or owner is never restored into the open visit', async ({ page }) => {
  await newVisit(page)
  await page.evaluate(() => new Promise(resolve => {
    const open = indexedDB.open('reonic-site-visit', 1)
    open.onsuccess = () => {
      const tx = open.result.transaction('visit', 'readwrite')
      tx.objectStore('visit').put({ id: 'foreign', name: 'Recovered visit recording', recovered: true, filename: 'x.webm', audio: new Blob(['x'], { type: 'audio/webm' }), status: 'pending', error: 'Recovered after recording was interrupted.', visitId: 'someone-elses-visit', ownerId: 'someone-else' }, 'draft:active')
      tx.oncomplete = resolve
    }
  }))
  await page.reload()
  await page.goto('/#conversation')
  await expect(page.locator('.recording-card')).toHaveCount(0)
})

test('signing out in one tab signs out the others; another sign-in is followed too', async ({ context }) => {
  const one = await context.newPage()
  await signIn(one, 'consultant')
  const two = await context.newPage()
  await two.goto('/#home')
  await expect(two.locator('.account-button')).toBeVisible()
  await signOut(two)
  await expect(one.locator('.account-button')).toHaveCount(0)
  await expect(one.getByText('Who are you?')).toBeVisible()
  await signIn(two, 'homeowner')
  await expect(one.locator('.account-button')).toBeVisible()
  await one.locator('.account-button').click()
  await expect(one.locator('.account-panel')).toContainText(DEMO.homeowner)
})

test('a tab whose session vanished does not show or save as the old user', async ({ page }) => {
  await newVisit(page, 'Stale')
  const before = (await stored(page, ['active'])).values.active
  expect(before.name).toBe('Stale')
  // As if another tab signed out (no storage event reaches this tab here): the next page change notices.
  await page.evaluate(() => localStorage.removeItem('session'))
  await page.evaluate(() => { location.hash = 'checklist' })
  await expect(page.locator('.account-button')).toHaveCount(0)
  await expect(page.getByText('Who are you?')).toBeVisible()
  expect((await stored(page, ['active'])).values.active.name).not.toBe('Stale')
})

test('EN/DE keeps what was typed in the sign-up form and the check-in answer; the open question is asked again', async ({ page }) => {
  await page.goto('/#signin/consultant/new')
  await page.locator('#auth-form input[name=name]').fill('Eva Weber')
  await page.locator('#auth-form input[name=email]').fill('eva@solar.test')
  await page.locator('#auth-form input[name=password]').fill('sonne-2026')
  await switchTo(page, 'DE')
  await expect(page.getByRole('heading', { name: 'Beraterkonto anlegen' })).toBeVisible()
  await expect(page.locator('#auth-form input[name=name]')).toHaveValue('Eva Weber')
  await expect(page.locator('#auth-form input[name=email]')).toHaveValue('eva@solar.test')
  await expect(page.locator('#auth-form input[name=password]')).toHaveValue('sonne-2026')
  await switchTo(page, 'EN')
  // The homeowner check-in: a typed, unsent answer stays; the question comes again in German.
  await page.goto('/')
  await startOwnCheckIn(page)
  await page.locator('#customer-new-form input[name=name]').fill('Huber')
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await page.getByRole('button', { name: /Let’s get started/ }).click()
  await expect(page.locator('#customer-form input')).toBeVisible()
  await expect(page.locator('.bubble.them')).toHaveCount(1)
  const english = await page.locator('.bubble.them').last().getAttribute('data-key')
  await page.locator('#customer-form input').fill('maybe next spring')
  await switchTo(page, 'DE')
  await expect(page.locator('#customer-form input')).toHaveValue('maybe next spring')
  await expect(page.locator('.bubble.them')).toHaveCount(2)
  await expect(page.locator('.bubble.them').last()).not.toHaveAttribute('data-key', english)
  await expect(page.locator('.customer')).toHaveAttribute('lang', 'de')
  // Answered questions are not asked again: once the reply is sent, a switch adds nothing.
  await page.locator('#customer-form button.primary').click()
  await page.waitForTimeout(400)
  const count = await page.locator('.bubble').count()
  await switchTo(page, 'EN')
  await page.waitForTimeout(300)
  expect(await page.locator('.bubble').count()).toBeLessThanOrEqual(count + 1)
})

test('each sign-in page signs in its own role only, in English and German', async ({ page }) => {
  await signIn(page, 'homeowner')
  await signOut(page)
  await page.goto('/#signin/consultant')
  await page.locator('#auth-form input[name=email]').fill(DEMO.homeowner)
  await page.locator('#auth-form input[name=password]').fill(DEMO.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.locator('.auth-error')).toHaveText('This is a homeowner account. Sign in on the homeowner page.')
  await expect(page.locator('.account-button')).toHaveCount(0)
  await switchTo(page, 'DE')
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click()
  await expect(page.locator('.auth-error')).toHaveText('Dies ist ein Eigentümerkonto. Bitte melden Sie sich auf der Seite für Eigentümer an.')
  await switchTo(page, 'EN')
  await page.goto('/#signin/homeowner')
  await page.locator('#auth-form input[name=email]').fill(DEMO.homeowner)
  await page.locator('#auth-form input[name=password]').fill(DEMO.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.locator('.account-button')).toBeVisible()
})

test('demo emails cannot be registered; sign-up checks the name first; PBKDF2 runs 600k rounds', async ({ page }) => {
  await page.goto('/#signin/consultant/new')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.locator('.auth-error')).toHaveText('Enter your name.')
  await page.locator('#auth-form input[name=name]').fill('Mallory')
  await page.locator('#auth-form input[name=email]').fill(DEMO.consultant)
  await page.locator('#auth-form input[name=password]').fill('my-own-password')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.locator('.auth-error')).toHaveText('This email belongs to a demo account. Use another email.')
  await page.getByRole('button', { name: 'Use demo account' }).click()
  await expect(page.locator('.account-button')).toBeVisible()
  const row = await page.evaluate(email => new Promise(resolve => {
    const open = indexedDB.open('reonic-auth', 1)
    open.onsuccess = () => { const read = open.result.transaction('accounts').objectStore('accounts').get(email); read.onsuccess = () => resolve(read.result) }
  }), DEMO.consultant)
  expect(row.iterations).toBe(600000)
  const session = await page.evaluate(() => JSON.parse(localStorage.getItem('session')))
  expect(session.expiresAt - Date.now()).toBeGreaterThan(29 * 24 * 3600 * 1000)
})

test('a page that waited for sign-in is forgotten once you go elsewhere', async ({ page }) => {
  await page.goto('/#customers')
  await expect(page.getByText('Please sign in to continue.')).toBeVisible()
  await page.goto('/#home')
  await page.goto('/#signin/consultant')
  await expect(page.getByText('Please sign in to continue.')).toHaveCount(0)
  await page.getByRole('button', { name: 'Use demo account' }).click()
  await expect(page).toHaveURL(/#home$/)
})

test('the evaluation page and the live copilot words are German in German', async ({ page }) => {
  await page.goto('/#evaluation')
  await switchTo(page, 'DE')
  await expect(page.getByRole('heading', { name: 'Auswertung' })).toBeVisible()
  await expect(page.locator('.metric').first()).toBeVisible()
  await expect(page.getByText('Kalibrierung der Sicherheit').first()).toBeVisible()
  const text = await page.locator('#main').innerText()
  expect(text).not.toMatch(/Predicted|Observed|Confidence calibration|missed field|field checks|answer and flag checks|Example simulated transcript|Scripted variants|Hand-written visits|Reonic transcript|Synthetic cases|Local rules only|These fixtures/)
})

test('tap targets: EN | DE at least 44 by 44; the signed-out sidebar card leads to sign-in', async ({ page }) => {
  await page.goto('/')
  for (const code of ['EN', 'DE']) {
    const box = await page.locator('.lang-switch').getByRole('button', { name: code, exact: true }).boundingBox()
    expect(box.width).toBeGreaterThanOrEqual(44)
    expect(box.height).toBeGreaterThanOrEqual(44)
  }
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(page.locator('.sidebar a.side-profile')).toHaveAttribute('href', '#signin/consultant')
  await page.locator('.sidebar a.side-profile').click()
  await expect(page.getByRole('heading', { name: 'Sign in as consultant' })).toBeVisible()
})

test('German at 390px: guide photos and the checklist filter fit the screen', async ({ page }) => {
  await newVisit(page)
  await switchTo(page, 'DE')
  for (const target of ['guide/2', 'checklist', 'guide/3', 'visit']) {
    await page.evaluate(hash => { location.hash = hash }, target)
    await page.waitForTimeout(200)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), target).toBe(true)
  }
  await page.evaluate(() => { location.hash = 'checklist' })
  const filter = await page.locator('.checklist-filter').boundingBox()
  expect(filter.x + filter.width).toBeLessThanOrEqual(390)
})

test('Review, Checklist and Overview count the same way and use the same words', async ({ page }) => {
  await newVisit(page)
  await page.evaluate(() => { location.hash = 'conversation' })
  await page.getByRole('button', { name: 'Edit as text' }).click()
  await page.getByRole('button', { name: 'Sample 1' }).click()
  await expect(page.locator('.transcript-lines li').first()).toBeVisible()
  await page.locator('.record-tabs a[href="#checklist"]').click()
  const filterCount = async name => Number(await page.locator('.checklist-filter button', { hasText: name }).locator('i').textContent())
  const checklist = { answered: await filterCount('Answered'), toCheck: await filterCount('To check'), open: await filterCount('Still open'), all: await filterCount('All') }
  expect(checklist.answered + checklist.toCheck + checklist.open).toBe(checklist.all)
  // The Talk step counts by the same rule, then its costly questions are marked so Review opens.
  await page.evaluate(() => { location.hash = 'guide/1' })
  await expect(page.locator('.guide-lead')).toHaveText(checklist.answered + ' of ' + checklist.all + ' fields answered, ' + checklist.open + ' still open, ' + checklist.toCheck + ' to check.')
  await markCostly(page)
  await page.evaluate(() => { location.hash = 'guide/3' })
  const stat = async label => Number(await page.locator('.guide-stat', { hasText: label }).locator('b').textContent())
  expect({ answered: await stat('answered'), toCheck: await stat('to check'), open: await stat('still open') }).toEqual({ answered: checklist.answered, toCheck: checklist.toCheck, open: checklist.open })
  await page.evaluate(() => { location.hash = 'visit' })
  const figure = label => page.locator('.figure', { hasText: label }).locator('b')
  await expect(figure('answered')).toContainText(String(checklist.answered))
  await expect(figure('answered')).toContainText('of ' + checklist.all)
  await expect(figure('to check')).toHaveText(String(checklist.toCheck))
  // "Still open" means unanswered fields everywhere; the list of follow-ups has its own name.
  await expect(page.locator('#priorities h2')).toHaveText('Follow-ups')
})
