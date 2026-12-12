import { test, expect } from '@playwright/test'

// The frozen design mock's motion (home.mjs showLaunch, motion.mjs, style.css "Frozen design mock").
// The launch is off in every other test; ?launch=first and ?launch=1 force it here.

test('first launch: one centred mark, a centred wave, "by Reonic"; letting go of the wave shows the name, then the app', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?launch=first#home')
  const launch = page.locator('.launch')
  await expect(launch.locator('.launch-mark')).toBeVisible()
  await expect(launch.locator('.launch-by')).toHaveText('by Reonic')
  await expect(launch.locator('.launch-wave b')).toHaveCount(26)
  // Mark, wave and hint share one centre line.
  const centre = async selector => { const box = await launch.locator(selector).boundingBox(); return box.x + box.width / 2 }
  for (const selector of ['.launch-mark', '.launch-wave', '.launch-hint', '.launch-by']) expect(Math.abs(await centre(selector) - 195), selector).toBeLessThan(1.5)
  await launch.locator('.launch-wave').click()
  await expect(launch.locator('.launch-name')).toHaveText('Site Visit Copilot')
  expect(Math.abs(await centre('.launch-name') - 195)).toBeLessThan(1.5)
  await expect(launch).toHaveCount(0, { timeout: 5000 })
  await expect(page.locator('#main h1')).toBeVisible()
})

test('later launch: the mark and the name, then the app by itself; the German name fits a 360 px phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await page.addInitScript(() => localStorage.setItem('lang', 'de'))
  await page.goto('/?launch=1#home')
  await expect(page.locator('.launch .launch-name')).toHaveText('Copilot für den Vor-Ort-Termin')
  const name = await page.locator('.launch .launch-name').boundingBox()
  expect(name.x).toBeGreaterThanOrEqual(0)
  expect(name.x + name.width).toBeLessThanOrEqual(360)
  await expect(page.locator('.launch')).toHaveCount(0, { timeout: 5000 })
})

test('a confirmation opens as a black capsule at the top centre', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#home')
  await page.evaluate(() => { const toast = document.querySelector('#toast'); toast.textContent = 'Message copied.'; toast.classList.add('shown') })
  const toast = page.locator('#toast')
  await expect(toast).toHaveCSS('opacity', '1')
  const box = await toast.boundingBox()
  expect(box.y).toBeLessThan(40)
  expect(Math.abs(box.x + box.width / 2 - 195)).toBeLessThan(1.5)
  await expect(toast).toHaveCSS('background-color', 'rgb(0, 0, 0)')
})

test('a new screen reveals its title once; a redraw of the same screen does not replay it', async ({ page }) => {
  await page.goto('/#evaluation')
  await expect(page.locator('#main h1')).toHaveClass(/mask-in/)
  await page.locator('.lang-switch').getByRole('button', { name: 'DE', exact: true }).click()
  await expect(page.locator('#main h1')).not.toHaveClass(/mask-in/)
})
