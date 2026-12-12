import { test, expect } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import AdmZip from 'adm-zip'
import { passTalk, signIn, signOut, startVisit, openDemo } from './helpers.mjs'

// What a first-time judge does, found missing in a hostile review on 12 December: the demo is a real button,
// one demo shows every status and both planner flags, the guided Review step shows those flags, the export
// counts like the screen, and a module that fails to load ends in a Reload button, not "Loading visit…".
const root = fileURLToPath(new URL('..', import.meta.url))
const images = new AdmZip(join(root, '2026_12_11_munich_csse_Hackathon', 'Hackathon Images (1).zip'))
const entries = images.getEntries().filter(entry => entry.entryName.startsWith('Hackathon Images/') && entry.name.endsWith('.jpeg'))
const folder = mkdtempSync(join(tmpdir(), 'reonic-judge-'))
const photoFile = index => { images.extractEntryTo(entries[index], folder, false, true); return join(folder, entries[index].name) }

test('Home has no demo button (the demo opens by #demo); the quick tour shows every status and both flags', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('button.home-demo')).toHaveCount(0)
  await expect(page.locator('.home-steps')).toHaveCount(0)
  await signIn(page)
  await expect(page.locator('button.home-demo')).toHaveCount(0)
  await signOut(page)
  await openDemo(page)
  await page.getByRole('button', { name: 'Quick tour: every status and flag' }).click()
  const followUps = page.locator('#priorities')
  await expect(followUps).toContainText('Possible asbestos roof')
  await expect(followUps).toContainText('€3,500 quoted')
  await expect(followUps).toContainText('Resolve conflicting evidence')
  await page.locator('.record-tabs a[href="#checklist"]').first().click()
  const filters = page.locator('.checklist-filter')
  for (const label of [/Conflicts\s*1/, /To check\s*\d+/, /Still open\s*\d+/, /Answered\s*\d+/]) await expect(filters).toContainText(label)
  // The correction dialog keeps the unit as written.
  await page.locator('.check-item', { hasText: 'Desired system size in kWp' }).first().locator('summary').click()
  await page.locator('.check-item', { hasText: 'Desired system size in kWp' }).first().getByRole('button', { name: /Correct answer|Add answer/ }).click()
  await expect(page.locator('#dialog')).toContainText('desired system size in kWp')
  await page.locator('#dialog [data-action="close"]').click()
  // The export counts like the screen and says why each open item is open.
  await page.locator('[data-action="export-json"]').click()
  const output = JSON.parse(await page.locator('#dialog pre').textContent())
  const toCheck = Number((await filters.locator('button', { hasText: 'To check' }).textContent()).match(/\d+/)[0])
  expect(output.summary.to_check).toBe(toCheck)
  for (const item of Object.values(output.items)) if (item.status !== 'filled') expect(item.note, item.title).toBeTruthy()
})

test('German: the quick tour conflict note and the photo readings are German', async ({ page }) => {
  await page.goto('/')
  await page.locator('.lang-switch').getByRole('button', { name: 'DE', exact: true }).click()
  await openDemo(page)
  await page.getByRole('button', { name: /Kurzer Rundgang/ }).click()
  await page.locator('.record-tabs a[href="#checklist"]').first().click()
  await expect(page.locator('.check-item[open] .note').first()).toContainText('Die Quellen widersprechen sich')
  await page.locator('.record-tabs a[href="#photos"]').first().click()
  await expect(page.locator('main')).toContainText('Heizung')
  await expect(page.locator('main')).not.toContainText('Heating system')
  await expect(page.locator('main')).not.toContainText('Meter cabinet')
})

test('guided Review lists the planner flags: asbestos roof and the old meter cabinet, in English and German', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true }))
  await page.route('**/api/bootstrap', async route => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...await response.json(), connected: false, visionAvailable: false, transcription: null } })
  })
  await startVisit(page)
  await page.getByLabel('Customer name').fill('Flags')
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByRole('button', { name: /Let’s start/ }).click()
  await passTalk(page)
  const chooser = page.waitForEvent('filechooser')
  await page.locator('.guide-gallery').click()
  await (await chooser).setFiles([photoFile(19), photoFile(25)])
  await expect(page.locator('.guide-photo').filter({ hasText: 'Meter cabinet' })).toContainText('Done')
  await page.getByRole('button', { name: 'Continue to review' }).click()
  const flags = page.locator('.guide-flags')
  await expect(flags.getByRole('heading', { name: 'Flags for the planner' })).toBeVisible()
  await expect(flags).toContainText('Possible asbestos roof: verify the material')
  await expect(flags).toContainText('Review meter cabinet replacement')
  await page.locator('.lang-switch').getByRole('button', { name: 'DE', exact: true }).click()
  await expect(flags.getByRole('heading', { name: 'Hinweise für die Planung' })).toBeVisible()
  await expect(flags).toContainText('Möglicher Asbest: Dachmaterial prüfen')
  await expect(flags).toContainText('Zählerschranktausch prüfen')
})

test('a module that cannot load ends in a visible error with a Reload button', async ({ page }) => {
  await page.route('**/talk.mjs', route => route.fulfill({ status: 404, body: 'Not found' }))
  await page.goto('/')
  await expect(page.locator('.load-failed')).toContainText('The app could not load')
  await expect(page.getByRole('button', { name: 'Reload' })).toBeVisible()
  await expect(page.locator('#main')).toHaveAttribute('aria-busy', 'false')
})
