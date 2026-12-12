// Shared steps for the browser tests: sign in with a demo account, start a visit or a check-in.
// Not a spec file (playwright.config.mjs runs *.spec.mjs only).
import { expect } from '@playwright/test'

/** The launch animation is off in every test (playwright.config.mjs storageState). For a context made by hand: */
export const noLaunch = page => page.addInitScript(() => { try { localStorage.setItem('reonic-launch', 'off') } catch {} })

/** The demo picker has no button; #demo opens it. */
export const openDemo = async page => { await page.locator('section.home').waitFor(); await page.evaluate(() => { location.hash = '#demo' }) }
export const DEMO = { consultant: 'demo@consultant.test', homeowner: 'demo@homeowner.test', password: 'reonic-demo' }

/** Signed in as this role? Reads the account button in the top bar. */
async function signedInAs(page, role) {
  if (!page.url().startsWith('http')) return false
  await expect(page.locator('#main')).toHaveAttribute('aria-busy', 'false')
  const account = page.locator('.account-button')
  if (!await account.count()) return false
  await account.click()
  const signedIn = await page.locator('.account-panel').textContent()
  await page.locator('#dialog [data-action="close"]').click()
  return signedIn.includes(DEMO[role]) || (role === 'consultant' ? /Consultant|Berater/ : /Homeowner|Eigentümer/).test(signedIn)
}

/** One tap on "Use demo account" for the role (the account is created on first use). Lands on Home. */
export async function signIn(page, role = 'consultant') {
  await page.goto('/#signin/' + role)
  await page.getByRole('button', { name: 'Use demo account' }).click()
  await expect(page.locator('.account-button')).toBeVisible()
}

export async function signOut(page) {
  await page.locator('.account-button').click()
  await page.locator('.account-panel + .dialog-actions [data-action="sign-out"]').click()
  await expect(page.locator('.account-button')).toHaveCount(0)
}

/** Consultant: Home, "Start a site visit", the start form open. Signs in with the demo account first if needed. */
export async function startVisit(page) {
  if (!await signedInAs(page, 'consultant')) await signIn(page, 'consultant')
  if (!page.url().endsWith('#home')) await page.goto('/#home')
  await page.getByRole('button', { name: /Start a site visit/ }).click()
}

/** Homeowner: their own check-in, with its start form open. */
export async function startOwnCheckIn(page) {
  if (!await signedInAs(page, 'homeowner')) await signIn(page, 'homeowner')
  if (!page.url().endsWith('#home')) await page.goto('/#home')
  await page.getByRole('button', { name: /Start your self check-in|Start a new check-in/ }).click()
}

/** Consultant: the homeowner check-in as a demo (from "See a demo"), so the record pages can be inspected after. */
export async function startDemoCheckIn(page) {
  if (!await signedInAs(page, 'consultant')) await signIn(page, 'consultant')
  if (!page.url().endsWith('#home')) await page.goto('/#home')
  await openDemo(page)
  await page.getByRole('button', { name: 'Homeowner self check-in' }).click()
}

/** Guided Talk step, the fast way: a one-line transcript, every costly question marked "Not applicable", on to Photos. */
export async function passTalk(page, text = 'Homeowner: We only want solar panels on the roof.') {
  await page.locator('#transcript-input').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from(text) })
  await expect(page.locator('.talk-gate')).toBeVisible()
  await markCostly(page)
  await page.getByRole('button', { name: /Continue to photos|Weiter zu den Fotos/ }).click()
  await expect(page).toHaveURL(/#guide\/2$/)
}

/** Marks every open costly question on the screen "Not applicable" (Talk, or the photo rows before Finish). */
export async function markCostly(page) {
  const open = page.locator('.talk-row.tier-1.open')
  while (await open.count()) await open.first().getByRole('button', { name: /Not applicable|Trifft nicht zu/ }).click()
}

/** Record now, through the consent card: everyone agreed, then start. */
export async function recordWithConsent(page) {
  await page.getByRole('button', { name: /Record now/ }).click()
  await page.getByLabel('Everyone present has agreed to the recording.').check()
  await page.getByRole('button', { name: 'Agreed, start recording' }).click()
}
