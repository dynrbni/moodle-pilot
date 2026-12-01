import { _electron as electron, expect, test } from '@playwright/test'
import { startMoodleFixture } from '../fixtures/moodle'

test('shows per-service diagnostics and copies only sanitized results', async ({}, testInfo) => {
  const fixture = await startMoodleFixture({
    variant: true,
    denyCourses: true,
    calendarFallback: true,
  })
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${testInfo.outputPath('profile')}`],
  })
  try {
    const page = await app.firstWindow()
    await page.getByRole('link', { name: 'Connections', exact: true }).click()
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
    await page.getByRole('button', { name: 'Copy sanitized diagnostic report' }).click()
    const report = await app.evaluate(({ clipboard }) => clipboard.readText())
    expect(report).toContain('Courses: restricted')
    expect(report).toContain('core_calendar_get_calendar_events')
    expect(report).not.toMatch(
      /fixture-learner|Fixture Learner|Fixture College|private error|private calendar|synthetic|Field notes|Recall quiz/i,
    )
    await page.getByRole('button', { name: 'Retry synchronization' }).click()
    await expect(page.getByText('Assignments · Operational')).toBeVisible()

    await page.getByRole('link', { name: 'Back to settings' }).click()
    await page.getByRole('link', { name: 'Diagnostics', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Moodle connection diagnostics' })).toBeVisible()
  } finally {
    await app.close()
    await fixture.close()
  }
})
