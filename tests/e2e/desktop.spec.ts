import { _electron as electron, expect, test } from '@playwright/test'

test('opens the workspace with a functioning preload bridge', async ({}, testInfo) => {
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${testInfo.outputPath('profile')}`],
  })
  try {
    const page = await app.firstWindow()
    await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible()
    await expect(page.getByRole('status').filter({ hasText: /version/i })).toHaveText(
      /Version \d+\.\d+\.\d+/,
    )
    expect(await page.evaluate(() => typeof window.require)).toBe('undefined')

    await page.getByRole('link', { name: 'Settings' }).click()
    await page.getByRole('radio', { name: 'dark' }).check()
    await page.getByRole('checkbox', { name: 'Reduce motion' }).check()
    await page.getByRole('button', { name: 'Collapse sidebar' }).click()
    await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible()
    await expect(page.locator('.workspace')).toHaveCSS('color-scheme', 'dark')
    await page.reload()
    await expect(page.getByRole('radio', { name: 'dark' })).toBeChecked()
    await expect(page.getByRole('checkbox', { name: 'Reduce motion' })).toBeChecked()
    await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible()
    await page.getByRole('button', { name: 'Expand sidebar' }).click()
    await page.getByRole('checkbox', { name: 'Collapse sidebar' }).check()
    await page.getByRole('checkbox', { name: 'Collapse sidebar' }).uncheck()
    await page.getByRole('radio', { name: 'light' }).check()
    await expect(page.locator('.workspace')).toHaveCSS('color-scheme', 'light')
    await page.getByRole('radio', { name: 'system' }).check()
    await page.getByRole('link', { name: 'Overview' }).focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible()
    await page.setViewportSize({ width: 375, height: 600 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  } finally {
    await app.close()
  }
})
