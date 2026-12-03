import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { launchWorkspace, workspaceFixtureAccount } from '../fixtures/platform'
import type { ElectronApplication, Page } from '@playwright/test'
import { startMoodleFixture } from '../fixtures/moodle'

async function signIn(page: Page, name: string, password: string) {
  await page.getByLabel('Username').fill(name)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
}

test('connects, switches, verifies, reconnects and removes Moodle accounts', async ({}, testInfo) => {
  const fixture = await startMoodleFixture()
  const userData = testInfo.outputPath('profile')
  const args = ['.', `--user-data-dir=${userData}`]
  let app: ElectronApplication | undefined
  try {
    app = await launchWorkspace({ args })
    let page = await app.firstWindow()
    await page.getByRole('link', { name: 'Connect Moodle' }).click()
    await page.getByRole('button', { name: 'Add Moodle account' }).click()
    await page.getByLabel('Moodle server URL').fill(fixture.url)
    await page.getByLabel('Allow HTTP for local Moodle development').check()
    await signIn(page, 'fixture-learner', 'incorrect fixture password')
    await expect(
      page
        .locator('[data-sonner-toast][data-type="error"]')
        .filter({ hasText: 'Moodle rejected the sign-in' }),
    ).toBeVisible()
    await expect(page.getByLabel('Password')).toHaveValue('')
    await signIn(page, 'fixture-learner', 'synthetic classroom pass')
    await expect(page.getByRole('heading', { name: 'Fixture Learner' })).toBeVisible()
    const learner = page
      .getByRole('listitem')
      .filter({ has: page.getByRole('heading', { name: 'Fixture Learner' }) })
    await learner.getByText('API capabilities').click()
    await expect(learner.getByText('core_webservice_get_site_info', { exact: true })).toBeVisible()
    await learner.getByRole('button', { name: 'Test authentication' }).click()
    await expect(page.getByText('Moodle authentication verified.')).toBeVisible()

    const profile = await app.evaluate(({ app }) => app.getPath('userData'))
    expect(profile).toBe(userData)
    let stored = await readFile(
      join(profile, 'platform-accounts', workspaceFixtureAccount, 'moodle-accounts.json'),
      'utf8',
    )
    expect(stored).not.toContain('synthetic classroom pass')
    expect(stored).not.toContain('synthetic-moodle-value')
    expect(
      await page.evaluate(async () => JSON.stringify(await window.moodlePilot.getAccounts())),
    ).not.toContain('encryptedToken')

    await page.getByRole('button', { name: 'Add Moodle account' }).click()
    await page.getByLabel('Moodle server URL').fill(fixture.url)
    await page.getByLabel('Allow HTTP for local Moodle development').check()
    await signIn(page, 'fixture-partner', 'synthetic classroom pass')
    await expect(page.getByRole('heading', { name: 'Fixture Partner' })).toBeVisible()
    await page.getByRole('button', { name: 'Collapse sidebar' }).click()
    await expect(page.locator('.sidebar-slot')).toHaveCSS('width', '60px')
    await page.getByRole('button', { name: /Switch Moodle account/ }).click()
    const menu = page.getByRole('group', { name: 'Moodle accounts' })
    const learnerOption = menu.getByRole('button', { name: 'Fixture Learner Fixture College' })
    await expect(learnerOption.getByText('Fixture Learner')).toBeVisible()
    await expect(learnerOption.getByText('Fixture College')).toBeVisible()
    await expect(
      menu.getByRole('button', { name: 'Fixture Partner Fixture College' }),
    ).toHaveAttribute('aria-current', 'true')
    await learnerOption.click()
    await page.getByRole('link', { name: 'Overview' }).click()
    await expect(page.getByRole('heading', { name: 'Welcome, Fixture Learner' })).toBeVisible()
    await page.getByRole('button', { name: 'Expand sidebar' }).click()

    const encrypted = stored.includes('encryptedToken')
    await app.close()
    app = await launchWorkspace({ args })
    page = await app.firstWindow()
    await expect(page.getByRole('heading', { name: 'Welcome, Fixture Learner' })).toBeVisible()
    await page.getByRole('link', { name: 'Manage account' }).click()
    const restored = page
      .getByRole('listitem')
      .filter({ has: page.getByRole('heading', { name: 'Fixture Learner' }) })
    if (encrypted) {
      await expect(restored.getByText('Active · Signed in', { exact: true })).toBeVisible()
      fixture.expireTokens()
      await restored.getByRole('button', { name: 'Test authentication' }).click()
      await expect(
        page
          .locator('[data-sonner-toast][data-type="error"]')
          .filter({ hasText: 'expired or was revoked' }),
      ).toBeVisible()
    }
    await restored.getByRole('button', { name: 'Reconnect' }).click()
    await signIn(page, 'fixture-learner', 'synthetic classroom pass')
    await restored.getByRole('button', { name: 'Sign out' }).click()
    await expect(restored.getByText('Active · Signed out', { exact: true })).toBeVisible()
    await restored.getByRole('button', { name: 'Remove', exact: true }).click()
    await page.getByRole('button', { name: 'Remove account', exact: true }).click()
    await expect(restored).toHaveCount(0)
    stored = await readFile(
      join(profile, 'platform-accounts', workspaceFixtureAccount, 'moodle-accounts.json'),
      'utf8',
    )
    expect(stored).not.toContain('fixture-learner')
  } finally {
    await app?.close()
    await fixture.close()
  }
})
