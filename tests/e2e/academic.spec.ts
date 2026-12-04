import { expect, test } from '@playwright/test'
import { launchWorkspace } from '../fixtures/platform'
import { startMoodleFixture } from '../fixtures/moodle'

test('synchronizes Moodle data, browses each academic page, and preserves the offline cache', async ({}, testInfo) => {
  const fixture = await startMoodleFixture({ variant: true, scopedAssignments: true })
  const executablePath = process.env.MOODLEPILOT_E2E_EXECUTABLE
  const app = await launchWorkspace({
    executablePath,
    args: [...(executablePath ? [] : ['.']), `--user-data-dir=${testInfo.outputPath('profile')}`],
  })
  try {
    const page = await app.firstWindow()
    await page.getByRole('link', { name: 'Connect Moodle', exact: true }).click()
    await page.getByRole('button', { name: 'Add Moodle account' }).click()
    await page.getByLabel('Moodle server URL').fill(fixture.url)
    await page.getByLabel('Username').fill('fixture-learner')
    await page.getByLabel('Password').fill('synthetic classroom pass')
    await page.getByLabel('Allow HTTP for local Moodle development').check()
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Fixture Learner' })).toBeVisible()

    await page.getByRole('link', { name: 'Courses', exact: true }).click()
    await expect(page.getByRole('link', { name: 'Fixture Biology' })).toBeVisible()
    await page.getByLabel('Search courses').fill('Biology')
    const heading = page.locator('#workspace-content .page-heading')
    await page.getByRole('link', { name: 'Fixture Biology' }).click()
    await expect(heading).toHaveCount(1)
    await expect(heading).toContainText('Course details')
    await page.getByRole('link', { name: 'Back to courses' }).click()
    await expect(heading).toHaveCount(1)
    await expect(heading).toContainText('Courses')
    await page.getByRole('link', { name: 'Fixture Biology' }).click()
    await expect(page.getByText('Opens next week')).toBeVisible()
    await expect(heading).toHaveCount(1)

    await page.getByRole('link', { name: 'Assignments', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Assignments', exact: true })).toBeVisible()
    await expect(page.getByText('Moodle synchronized')).toBeVisible()
    await expect(page.getByText(/Partial results/)).toHaveCount(0)
    await page.getByRole('link', { name: 'Overview' }).click()
    const pending = page.getByRole('link', { name: 'Pending assignments', exact: false })
    await expect(pending.locator('strong')).toHaveText('1')
    await page.getByRole('link', { name: /Recall quiz closes/ }).click()
    await expect(page).toHaveURL(/activity\/29\?resume=1$/)
    await page.getByRole('link', { name: 'Assignments', exact: true }).click()
    const assignmentSearch = page.getByRole('searchbox', { name: 'Search assignments' })
    await expect(assignmentSearch).toBeVisible()
    await page.getByRole('link', { name: 'Assignments', exact: true }).press('/')
    await expect(assignmentSearch).toBeFocused()
    await assignmentSearch.fill('no matching assignment')
    await expect(page.getByText('No assignments match the selected filters.')).toBeVisible()
    await assignmentSearch.press('Escape')
    await expect(assignmentSearch).toHaveValue('')
    await page.getByText('Field notes', { exact: true }).click()
    await expect(page.getByText(/Write about field observations/)).toBeVisible()
    await expect(page.getByText('throw 42')).toHaveCount(0)
    await page.getByText('Filters', { exact: true }).click()
    await page.getByLabel('Status', { exact: true }).selectOption('In progress')

    await page.getByRole('link', { name: 'Quizzes', exact: true }).click()
    await page.getByText('Recall quiz', { exact: true }).click()
    await expect(page.getByText('Attempt 1 · finished', { exact: false })).toBeVisible()

    await page.getByRole('link', { name: 'Calendar', exact: true }).click()
    await expect(page.getByText('Field notes due')).toBeVisible()
    await page.getByLabel('View', { exact: true }).selectOption('week')
    await expect(page.getByRole('region', { name: 'Calendar grid' })).toBeVisible()
    await page.getByLabel('View', { exact: true }).selectOption('month')
    await page.getByRole('button', { name: 'Next month' }).click()
    await page.getByRole('button', { name: 'Previous month' }).click()
    await page.getByRole('button', { name: 'Today' }).click()

    await page.getByRole('link', { name: 'Grades', exact: true }).click()
    await expect(page.getByText('18 / 20')).toBeVisible()
    await expect(page.getByText('Hidden fixture grade')).toHaveCount(0)

    await page.getByRole('link', { name: 'Settings', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Connection', exact: true })).toHaveCount(0)
    const theme = await page.locator('.theme-options').boundingBox()
    const reduceMotion = await page.getByRole('checkbox', { name: /Reduce motion/ }).boundingBox()
    expect(theme).not.toBeNull()
    expect(reduceMotion).not.toBeNull()
    expect(Math.abs(theme!.x + theme!.width - reduceMotion!.x - reduceMotion!.width)).toBeLessThan(
      2,
    )
    await page.getByLabel('Maximum read retries').fill('0')
    await page.getByRole('button', { name: 'Save synchronization settings' }).click()
    await expect(page.getByText('Synchronization preferences saved.')).toBeVisible()
    await page.reload()
    await expect(page.getByLabel('Maximum read retries')).toHaveValue('0')
    await page.getByRole('link', { name: 'Grades', exact: true }).click()

    fixture.offline()
    await page.getByRole('button', { name: 'Sync now' }).click()
    await expect(page.getByText('Offline · Showing cached data')).toBeVisible()
    await expect(page.getByText('18 / 20')).toBeVisible()
    await page.getByRole('link', { name: 'Settings', exact: true }).click()
    await page.getByRole('button', { name: 'Clear academic cache' }).click()
    await page.getByRole('button', { name: 'Clear saved data' }).click()
    await expect(page.getByText('Saved academic data cleared.')).toBeVisible()
    await page.getByRole('link', { name: 'Grades', exact: true }).click()
    await expect(page.getByText('This section has not synchronized yet.')).toBeVisible()
  } finally {
    await app.close()
    await fixture.close()
  }
})
