// Shared steps for the browser tests: sign in with a demo account, start a visit or a check-in.
// Not a spec file (playwright.config.mjs runs *.spec.mjs only).
import { expect } from '@playwright/test'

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
  await page.getByRole('button', { name: 'See a demo' }).click()
  await page.getByRole('button', { name: 'Homeowner self check-in' }).click()
}
