import { _electron as electron, expect, test } from '@playwright/test'

test('opens the workspace with a functioning preload bridge', async () => {
  const app = await electron.launch({ args: ['.'] })
  try {
    const page = await app.firstWindow()
    await expect(page.getByRole('heading', { name: 'MoodlePilot' })).toBeVisible()
    await expect(page.getByRole('status')).toHaveText(/Version \d+\.\d+\.\d+/)
    expect(await page.evaluate(() => typeof window.require)).toBe('undefined')
  } finally {
    await app.close()
  }
})
