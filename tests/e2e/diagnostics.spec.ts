import { expect, test } from '@playwright/test'
import { launchWorkspace } from '../fixtures/platform'
import { startMoodleFixture } from '../fixtures/moodle'

test('shows per-service diagnostics and copies only sanitized results', async ({}, testInfo) => {
  const fixture = await startMoodleFixture({
    variant: true,
    denyCourses: true,
    calendarFallback: true,
  })
  const executablePath = process.env.MOODLEPILOT_E2E_EXECUTABLE
  const app = await launchWorkspace({
    executablePath,
    args: [...(executablePath ? [] : ['.']), `--user-data-dir=${testInfo.outputPath('profile')}`],
  })
  try {
    const page = await app.firstWindow()
    await page.getByRole('link', { name: 'Moodle Connections', exact: true }).click()
    await page.getByRole('button', { name: 'Add Moodle account' }).click()
    await page.getByLabel('Moodle server URL').fill(fixture.url)
    await page.getByLabel('Username').fill('fixture-learner')
    await page.getByLabel('Password').fill('synthetic classroom pass')
    await page.getByLabel('Allow HTTP for local Moodle development').check()
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await page.getByRole('link', { name: 'Test connection' }).click()
    await expect(page.getByRole('heading', { name: 'Moodle connection diagnostics' })).toBeVisible()
    await expect(page.getByText('Authentication and profile · Operational')).toBeVisible()
    await expect(page.getByText('Courses · Restricted')).toBeVisible()
    await expect(page.getByText('Assignments · Operational')).toBeVisible()
    await expect(page.getByText('Quizzes · Operational')).toBeVisible()
    await expect(page.getByText('Calendar · Operational')).toBeVisible()
    await expect(page.getByText('4.0.11 (2022041900)')).toBeVisible()

    await page.getByRole('button', { name: 'Test course retrieval' }).click()
    await expect(page.getByText('Courses · Restricted')).toBeVisible()
    await page.getByRole('button', { name: 'Run all diagnostics' }).click()
    await page.getByText('Required API capabilities').click()
    await expect(page.getByText('core_enrol_get_users_courses', { exact: true })).toBeVisible()
    const copy = page.getByRole('button', { name: 'Copy sanitized diagnostic report' })
    await copy.click()
    const content = page.locator('#workspace-content')
    const toaster = content.locator('[data-sonner-toaster]')
    const copied = toaster
      .locator('[data-sonner-toast]')
      .filter({ hasText: 'Sanitized report copied.' })
    await expect(copied).toBeVisible()
    const copiedAt = Date.now()
    await copy.click()
    await expect(copied).toHaveCount(1)
    await expect(toaster).toHaveAttribute('data-x-position', 'center')
    await expect(toaster).toHaveAttribute('data-y-position', 'top')
    await expect(copied).toHaveCSS('pointer-events', 'none')
    const placement = await toaster.evaluate((node) => {
      const panel = node.closest('main')!.getBoundingClientRect()
      const toast = node.getBoundingClientRect()
      return {
        top: toast.y - panel.y,
        center: toast.x + toast.width / 2 - panel.x - panel.width / 2,
      }
    })
    expect(placement.top).toBe(16)
    expect(placement.center).toBeCloseTo(0, 1)
    const report = await app.evaluate(({ clipboard }) => clipboard.readText())
    expect(report).toContain('Courses: restricted')
    expect(report).toContain('core_calendar_get_calendar_events')
    expect(report).not.toMatch(
      /fixture-learner|Fixture Learner|Fixture College|private error|private calendar|synthetic|Field notes|Recall quiz/i,
    )
    await page.getByRole('button', { name: 'Retry synchronization' }).click()
    await expect(page.getByText('Assignments · Operational')).toBeVisible()

    await page.getByRole('link', { name: 'Back to settings' }).click()
    await page.getByRole('button', { name: 'Save synchronization settings' }).click()
    const saved = toaster
      .locator('[data-sonner-toast]')
      .filter({ hasText: 'Synchronization preferences saved.' })
    await expect(saved).toBeVisible()
    await expect
      .poll(async () => {
        const [top, below] = await Promise.all([saved.boundingBox(), copied.boundingBox()])
        return top !== null && below !== null && top.y + top.height <= below.y
      })
      .toBe(true)
    await saved.getByRole('button', { name: 'Dismiss notification' }).click()
    await page.mouse.move(5, 100)
    await expect(saved).toHaveCount(0)
    await expect(copied).toHaveCount(0)
    expect(Date.now() - copiedAt).toBeGreaterThan(2600)
    await page.getByRole('link', { name: 'Moodle Connections', exact: true }).click()
    await page.getByRole('link', { name: 'Test connection', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Moodle connection diagnostics' })).toBeVisible()
  } finally {
    await app.close()
    await fixture.close()
  }
})
