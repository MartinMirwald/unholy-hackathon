import { expect, test } from '@playwright/test'

// The main app has one EN | DE switch (i18n.mjs, the .lang-switch in the top bar). The DOM translation layer
// (ui-language.mjs, its DE/EN button) is used only by the Field Atlas page (survey.html), tested below.
test('photo controls, retake guidance and capture examples follow the saved language on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/')
  await page.getByRole('button', { name: 'See a demo' }).click()
  await page.getByRole('button', { name: 'Quick tour: every status and flag' }).click()
  await page.getByRole('navigation', { name: 'Record' }).getByRole('link', { name: 'Photos' }).click()
  await expect(page.getByRole('button', { name: 'Take photo', exact: true })).toBeVisible()
  const languageSwitch = page.locator('.lang-switch')
  await expect(languageSwitch).toBeInViewport()
  await languageSwitch.getByRole('button', { name: 'DE', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'de')
  await expect(page.getByRole('heading', { name: 'Fotofelder' })).toBeVisible()
  await expect(page.getByText('Foto eines Dachziegels', { exact: true })).toBeVisible()
  await expect(page.getByText(/Die Anzeige blendet/)).toBeVisible()
  await page.locator('.slot-example[data-role="cabinet"]').click()
  await expect(page.getByRole('dialog').getByText(/Fotografieren Sie den ganzen Schrank/)).toBeVisible()
  // The open demo is kept in this browser (records are saved locally first), so a reload comes back to it, in German.
  // (On origin/main the reload started a new demo: there nothing was kept in the browser.)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Aus der Galerie wählen' })).toBeVisible()
  await languageSwitch.getByRole('button', { name: 'EN', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Choose from gallery' })).toBeVisible()
  await expect(page.getByText(/Glare hides the display/)).toBeVisible()
})

test('Field Atlas changes its own and the embedded Photos interface together', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/survey')
  await page.getByRole('button', { name: 'Conversation', exact: true }).click()
  const embedded = page.frameLocator('#conversation-host iframe')
  await embedded.getByRole('link', { name: 'Photos', exact: true }).click()
  await expect(embedded.getByRole('button', { name: 'Choose from gallery' })).toBeVisible()
  await page.getByRole('button', { name: 'Switch language to German' }).click()
  await expect(page.getByRole('button', { name: 'Abschlussprüfung', exact: true })).toBeVisible()
  await expect(embedded.getByRole('button', { name: 'Aus der Galerie wählen' })).toBeVisible()
  await page.getByRole('button', { name: 'Sprache auf Englisch umstellen' }).click()
  await expect(embedded.getByRole('button', { name: 'Choose from gallery' })).toBeVisible()
})
