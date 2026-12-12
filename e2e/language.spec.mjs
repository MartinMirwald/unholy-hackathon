import { expect, test } from '@playwright/test'
import { signIn, signOut, startVisit } from './helpers.mjs'

// EN | DE on every screen: one language for the whole app, kept across reloads, without losing what is open.
test.use({ viewport: { width: 390, height: 844 } })

// English chrome that must not show once German is chosen. Data (names, quotes) is not chrome.
const ENGLISH = /\b(Sign in|Create account|Use demo account|Who are you|Customers|Checklist|Overview|Handover|Photos|Missing|Filled|To check|answered|Continue|Back|Home|Talk|Review|Language|No answer yet|Example checklist|Other checklist|fields|missing|Skip for now|The conversation|Record now|Upload|Start a site visit|Nothing|Your name|Address|Sign out|Self check-in|Site visit|In progress)\b/
const leaks = async page => {
  const text = await page.evaluate(() => ['#topbar', '#main', '.mobile-nav'].map(selector => document.querySelector(selector)?.innerText || '').join('\n'))
  return text.split('\n').filter(line => ENGLISH.test(line))
}
const switchTo = async (page, code) => {
  await page.locator('.lang-switch').getByRole('button', { name: code, exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('lang', code.toLowerCase())
}

test('the switch is on every screen and German leaves no English chrome', async ({ page }) => {
  // 1. Sign-in
  await page.goto('/#signin/consultant')
  await expect(page.locator('.lang-switch')).toBeVisible()
  await switchTo(page, 'DE')
  await expect(page.getByRole('heading', { name: 'Als Berater anmelden' })).toBeVisible()
  expect(await leaks(page)).toEqual([])
  // 2. Home, signed in
  await page.getByRole('button', { name: 'Demokonto verwenden' }).click()
  await expect(page.getByText('Hallo, Demo Consultant')).toBeVisible()
  await expect(page.getByRole('button', { name: /Vor-Ort-Termin starten/ })).toBeVisible()
  expect(await leaks(page)).toEqual([])
  // 3. Guided visit
  await page.getByRole('button', { name: /Vor-Ort-Termin starten/ }).click()
  await expect(page.getByRole('heading', { name: 'Neuer Vor-Ort-Termin' })).toBeVisible()
  await page.locator('#customer-new-form input[name=name]').fill('Weber')
  await page.getByRole('button', { name: 'Weiter', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Termin bei Weber' })).toBeVisible()
  await expect(page.locator('.lang-switch')).toBeVisible()
  await page.getByRole('button', { name: /Los geht’s/ }).click()
  await expect(page.getByRole('heading', { name: 'Das Gespräch' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Jetzt aufnehmen/ })).toBeVisible()
  expect(await leaks(page)).toEqual([])
  // 4. Record tabs: checklist with German field titles and options, filters and status words
  await page.goto('/#checklist')
  await expect(page.getByRole('navigation', { name: 'Kundenakte' }).getByRole('link')).toHaveText(['Übersicht', 'Gespräch', 'Checkliste', 'Fotos', 'Übergabe'])
  await expect(page.getByRole('heading', { name: 'Checkliste', exact: true })).toBeVisible()
  await expect(page.locator('.check-item summary b', { hasText: 'Gewünschte Anlagengröße in kWp' })).toBeVisible()
  await expect(page.locator('.check-item summary b', { hasText: 'Wie wird das Warmwasser bereitet?' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Fehlt/ })).toBeVisible()
  expect(await leaks(page)).toEqual([])
  // A correction offers German options and files the canonical English value.
  const water = page.locator('details.check-item', { hasText: 'Wie wird das Warmwasser bereitet?' }).first()
  await water.locator('summary').click()
  await water.getByRole('button', { name: 'Antwort ergänzen' }).click()
  await page.locator('#edit-form label', { hasText: 'Warmwasserspeicher' }).locator('input').check()
  await page.getByRole('button', { name: 'Korrektur speichern' }).click()
  await expect(water.locator('summary small')).toHaveText('Warmwasserspeicher')
  const saved = await page.evaluate(() => new Promise(resolve => {
    const open = indexedDB.open('reonic-site-visit', 1)
    open.onsuccess = () => { const read = open.result.transaction('visit').objectStore('visit').get('active'); read.onsuccess = () => resolve(read.result) }
  }))
  expect(Object.values(saved.edits)).toContainEqual(['Hot water storage tank'])
  expect(saved.language).toBe('de')
  // 5. Overview and customers
  await page.locator('.record-tabs a[href="#visit"]').click()
  await expect(page.locator('.figures')).toContainText('beantwortet')
  expect(await leaks(page)).toEqual([])
  await page.goto('/#customers')
  await expect(page.getByRole('heading', { name: 'Kunden' })).toBeVisible()
  await expect(page.locator('table.records')).toContainText('In Arbeit')
  expect(await leaks(page)).toEqual([])
  // The choice survives a reload; switching back to English changes everything back.
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Kunden' })).toBeVisible()
  await switchTo(page, 'EN')
  await expect(page.getByRole('heading', { name: 'Customers' })).toBeVisible()
})

test('switching mid-visit keeps the visit; the homeowner check-in follows the same switch', async ({ page }) => {
  await page.goto('/')
  await startVisit(page)
  await page.locator('#customer-new-form input[name=name]').fill('Weber')
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByRole('button', { name: /Let’s start/ }).click()
  await page.getByRole('button', { name: 'Skip for now' }).click()
  await expect(page).toHaveURL(/#guide\/2$/)
  await switchTo(page, 'DE')
  await expect(page).toHaveURL(/#guide\/2$/)
  await expect(page.getByRole('heading', { name: 'Termin bei Weber' })).toHaveCount(0)
  await expect(page.locator('.guide-dots [aria-current="step"]')).toContainText('Fotos')
  await switchTo(page, 'EN')
  await expect(page.locator('.guide-dots [aria-current="step"]')).toContainText('Photos')
  // The homeowner's check-in: the top switch and its own buttons are one state.
  await page.goto('/#home')
  await signOut(page)
  await signIn(page, 'homeowner')
  await page.getByRole('button', { name: /Start your self check-in/ }).click()
  await page.getByRole('button', { name: 'Start', exact: true }).click()
  await switchTo(page, 'DE')
  await expect(page.getByRole('heading', { name: 'So funktioniert es' })).toBeVisible()
  await expect(page.locator('.customer-lang').getByRole('button', { name: 'Deutsch' })).toHaveAttribute('aria-pressed', 'true')
  await page.locator('.customer-lang').getByRole('button', { name: 'English' }).click()
  await expect(page.locator('.lang-switch').getByRole('button', { name: 'EN', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('heading', { name: 'Here is how it works' })).toBeVisible()
})
