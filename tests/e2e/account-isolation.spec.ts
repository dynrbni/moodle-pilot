import { _electron as electron, expect, test } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import { startMoodleFixture } from '../fixtures/moodle'

async function connect(page: Page, server: string) {
  await page.getByRole('link', { name: 'Connections', exact: true }).click()
  await page.getByRole('button', { name: 'Add Moodle account' }).click()
  await page.getByLabel('Moodle server URL').fill(server)
  await page.getByLabel('Username').fill('fixture-learner')
  await page.getByLabel('Password').fill('synthetic classroom pass')
  await page.getByLabel('Allow HTTP for local Moodle development').check()
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByText('Moodle account connected.', { exact: true }).last()).toBeVisible()
}

async function useAccount(page: Page, server: string) {
  await page.getByRole('link', { name: 'Connections', exact: true }).click()
  await page
    .getByRole('listitem')
    .filter({ hasText: server })
    .getByRole('button', { name: 'Use account' })
    .click()
  await expect(page.getByText('Active · Signed in', { exact: false }).last()).toBeVisible()
}

test('isolates matching Moodle resource IDs across hosts, switches during a request, and restores the matching cache', async ({}, testInfo) => {
  const local = await startMoodleFixture({ courseName: 'Fixture Local Biology' })
  const remote = await startMoodleFixture({
    courseName: 'Fixture Remote Biology',
    variant: true,
    detailFailure: true,
  })
  const args = ['.', `--user-data-dir=${testInfo.outputPath('profile')}`]
  let app: ElectronApplication | undefined
  let gate: ReturnType<typeof local.pause> | undefined
  try {
    app = await electron.launch({ args })
    let page = await app.firstWindow()
    await connect(page, local.url)
    await page.getByRole('link', { name: 'Courses', exact: true }).click()
    await expect(page.getByRole('link', { name: 'Fixture Local Biology' })).toBeVisible()
    await expect(page.getByText('Moodle synchronized')).toBeVisible()

    await connect(page, remote.url)
    await page.getByRole('link', { name: 'Courses', exact: true }).click()
    await expect(page.getByRole('link', { name: 'Fixture Remote Biology' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Fixture Local Biology' })).toHaveCount(0)
    await expect(page.getByText('Some Moodle data could not update')).toBeVisible()
    await page.getByRole('link', { name: 'Assignments', exact: true }).click()
    await expect(page.getByText('Field notes', { exact: true })).toBeVisible()

    await useAccount(page, local.url)
    await page.getByRole('link', { name: 'Courses', exact: true }).click()
    await expect(page.getByRole('link', { name: 'Fixture Local Biology' })).toBeVisible()
    await expect(page.getByText('Moodle synchronized')).toBeVisible()
    gate = local.pause('core_enrol_get_users_courses')
    await page.getByRole('button', { name: 'Sync now' }).click()
    await gate.observed
    await useAccount(page, remote.url)
    gate.release()
    gate = undefined
    await page.getByRole('link', { name: 'Courses', exact: true }).click()
    await expect(page.getByRole('link', { name: 'Fixture Remote Biology' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Fixture Local Biology' })).toHaveCount(0)

    await app.close()
    app = await electron.launch({ args })
    page = await app.firstWindow()
    await page.getByRole('link', { name: 'Courses', exact: true }).click()
    await expect(page.getByRole('link', { name: 'Fixture Remote Biology' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Fixture Local Biology' })).toHaveCount(0)
    const stored = await page.evaluate(async () => {
      const result = await window.moodlePilot.getAccounts()
      return result.ok ? result.data.entries.filter(({ session }) => session === 'saved').length : 0
    })
    expect([0, 2]).toContain(stored)
  } finally {
    gate?.release()
    await app?.close()
    await Promise.all([local.close(), remote.close()])
  }
})
