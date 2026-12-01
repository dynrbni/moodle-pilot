import { _electron as electron, expect, test } from '@playwright/test'
import { startMoodleFixture } from '../fixtures/moodle'

test('opens the workspace with a functioning preload bridge', async ({}, testInfo) => {
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${testInfo.outputPath('profile')}`],
  })
  try {
    const page = await app.firstWindow()
    await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible()
    await expect(page.getByRole('status').filter({ hasText: /version/i })).toContainText(
      /v\d+\.\d+\.\d+/,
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

test('matches the window layout at both widths and uses native navigation and fullscreen', async ({}, testInfo) => {
  const fixture = await startMoodleFixture({ extraCourses: 4 })
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${testInfo.outputPath('profile')}`],
  })
  try {
    const page = await app.firstWindow()
    const window = await app.browserWindow(page)
    const toolbar = page.getByRole('banner', { name: 'Window controls' })
    await page.getByRole('link', { name: 'Connect Moodle' }).click()
    await page.getByRole('button', { name: 'Add Moodle account' }).click()
    await page.getByLabel('Moodle server URL').fill(fixture.url)
    await page.getByLabel('Username').fill('fixture-learner')
    await page.getByLabel('Password').fill('synthetic classroom pass')
    await page.getByLabel('Allow HTTP for local Moodle development').check()
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page.getByText('Moodle account connected.').last()).toBeVisible()
    await toolbar.getByRole('button', { name: 'Back', exact: true }).click()
    const overview = page.getByRole('heading', { name: 'Overview', exact: true })
    await expect(overview).toBeVisible()
    await toolbar.getByRole('button', { name: 'Forward', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Account', exact: true })).toBeVisible()
    await toolbar.getByRole('button', { name: 'Back', exact: true }).click()
    await expect(overview).toBeVisible()

    const courses = page.getByRole('region', { name: 'Courses', exact: true })
    const cards = courses.getByRole('listitem')
    const workspace = page.locator('.workspace')
    await window.evaluate((nativeWindow) => nativeWindow.setSize(1100, 760))
    await expect(cards).toHaveCount(3)
    await expect(toolbar).toHaveCSS('height', '52px')
    await page.screenshot({ path: testInfo.outputPath('window.png') })
    await window.evaluate((nativeWindow) => nativeWindow.setSize(1250, 800))
    await expect(cards).toHaveCount(4)

    await window.evaluate((nativeWindow) => nativeWindow.setFullScreen(true))
    await expect(workspace).toHaveAttribute('data-fullscreen', 'true')
    expect(await window.evaluate((nativeWindow) => nativeWindow.isFullScreen())).toBe(true)
    await expect(toolbar).toHaveCSS('height', '46px')
    await expect(toolbar.getByRole('button', { name: 'Forward' })).toBeVisible()
    await expect(toolbar.locator('.window-divider')).toBeVisible()
    await expect(toolbar.getByRole('button', { name: /fullscreen/i })).toHaveCount(0)
    await page.screenshot({ path: testInfo.outputPath('fullscreen.png') })
    await window.evaluate((nativeWindow) => nativeWindow.setFullScreen(false))
    await expect(workspace).toHaveAttribute('data-fullscreen', 'false')
    await courses.getByRole('link', { name: 'See all courses' }).click()
    await expect(page.locator('.course-grid').getByRole('listitem')).toHaveCount(5)
  } finally {
    await app.close()
    await fixture.close()
  }
})
