import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 } })

test('the app opens on the customer list; a consultant visit becomes a record', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Customers' })).toBeVisible()
  await expect(page.getByText('No customers yet')).toBeVisible()
  await page.getByRole('button', { name: /New customer visit/ }).click()
  await page.locator('#customer-new-form input[name=name]').fill('Weber')
  await page.getByRole('button', { name: 'Start visit' }).click()
  await expect(page.getByRole('heading', { name: 'Weber' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Visit steps' })).toContainText('Conversation')
  await expect(page.locator('.demo-banner')).toHaveCount(0)
  await page.getByRole('button', { name: 'Finish and save' }).click()
  await expect(page.locator('.record')).toContainText('Weber')
  await expect(page.locator('.record')).toContainText('0 of')
})

test('the demo is labelled as a demo and can be left', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /See a demo/ }).click()
  await page.getByRole('button', { name: 'Short sample visit' }).click()
  await expect(page.locator('.demo-banner')).toContainText('Demo visit')
  await page.getByRole('button', { name: 'Exit demo' }).click()
  await expect(page.getByRole('heading', { name: 'Customers' })).toBeVisible()
  await expect(page.locator('.record')).toHaveCount(0)
})

test('a customer answers alone: explanation on request, "I don\'t know" stays open, the checklist shows their words', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /Customer does it themselves/ }).click()
  await page.locator('#customer-new-form input[name=name]').fill('Huber')
  await page.getByRole('button', { name: 'Start', exact: true }).click()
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
  await page.getByRole('button', { name: /Installer view/ }).click()
  await expect(page.locator('.check-item', { hasText: 'smart energy management' }).first()).toContainText('Customer said')
  await expect(page.locator('.check-item', { hasText: 'Desired system size' }).first()).toContainText('missing')
  await page.goto('/#home')
  await expect(page.locator('.record')).toContainText('Customer self-check')
})
