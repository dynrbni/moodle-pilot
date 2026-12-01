import { _electron as electron, expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { startMoodleFixture } from '../fixtures/moodle'

async function connect(page: Page, server: string, username: string, displayName: string) {
  await page.getByRole('link', { name: 'Connections', exact: true }).click()
  await page.getByRole('button', { name: 'Add Moodle account' }).click()
  await page.getByLabel('Moodle server URL').fill(server)
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password').fill('synthetic classroom pass')
  await page.getByLabel('Allow HTTP for local Moodle development').check()
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByRole('heading', { name: displayName })).toBeVisible()
  const account = await page.evaluate(async () => {
    const result = await window.moodlePilot.getAccounts()
    return result.ok ? result.data.activeId : null
  })
  if (!account) throw new Error('Fixture account not available')
  return account
}

test('keeps a large protected PDF readable offline and isolates access between accounts', async ({}, testInfo) => {
  test.setTimeout(60_000)
  const fixture = await startMoodleFixture({ protectedPdf: { pages: 400, pagePadding: 20_000 } })
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${testInfo.outputPath('profile')}`],
  })
  try {
    const page = await app.firstWindow()
    const learner = await connect(page, fixture.url, 'fixture-learner', 'Fixture Learner')
    const assignment = { courseId: 7, moduleId: 19 }
    const draftResult = await page.evaluate(
      ({ learner, assignment }) =>
        window.moodlePilot.runAssignment(learner, assignment, {
          kind: 'write-draft',
          draft: { text: 'Synthetic private draft', format: 2, revision: 'a'.repeat(64) },
        }),
      { learner, assignment },
    )
    expect(draftResult).toEqual({ ok: true, data: true })
    const partner = await connect(page, fixture.url, 'fixture-partner', 'Fixture Partner')
    const location = { courseId: 7, moduleId: 39 }
    const denied = await page.evaluate(
      async ({ learner, partner, location, assignment }) => ({
        otherAccount: await window.moodlePilot.getLearningActivity(learner, location),
        restricted: await window.moodlePilot.getLearningActivity(partner, location),
        otherDraft: await window.moodlePilot.runAssignment(learner, assignment, {
          kind: 'read-draft',
        }),
        ownDraft: await window.moodlePilot.runAssignment(partner, assignment, {
          kind: 'read-draft',
        }),
        invalid: await window.moodlePilot
          .getLearningActivity(partner, { ...location, moduleId: -1 })
          .then(
            () => false,
            () => true,
          ),
      }),
      { learner, partner, location, assignment },
    )
    expect(denied).toEqual({
      otherAccount: { ok: false, error: 'cancelled' },
      restricted: { ok: false, error: 'denied' },
      otherDraft: { ok: false, error: 'cancelled' },
      ownDraft: { ok: true, data: null },
      invalid: true,
    })
    await page.evaluate((id) => window.moodlePilot.selectAccount(id), learner)
    await page.reload()
    await page.getByRole('link', { name: 'Courses', exact: true }).click()
    await page.getByRole('link', { name: 'Fixture Biology' }).click()
    await page.getByRole('link', { name: 'Open Reference handout' }).click()
    const start = performance.now()
    await page.getByRole('button', { name: 'Open reference.pdf' }).click()
    await expect(page.getByText('of 400', { exact: true })).toBeVisible()
    await expect(page.locator('.pdf-text')).toContainText('Fixture reading page 1')
    const elapsed = Math.round(performance.now() - start)
    console.log(`Synthetic 400-page PDF, 8 MB, first rendered page: ${elapsed} ms`)
    await page.getByRole('button', { name: 'Back to activity' }).click()
    fixture.offline()
    await page.reload()
    await expect(page.getByText('Offline · Showing cached learning material')).toBeVisible()
    await page.getByRole('button', { name: 'Open reference.pdf' }).click()
    await expect(page.getByText('of 400', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Next page' })).toBeEnabled()
    const afterSignOut = await page.evaluate(
      async ({ learner, assignment }) => {
        await window.moodlePilot.signOut(learner)
        return window.moodlePilot.runAssignment(learner, assignment, { kind: 'read-draft' })
      },
      { learner, assignment },
    )
    expect(afterSignOut).toEqual({ ok: false, error: 'expired' })
  } finally {
    await app.close()
    await fixture.close()
  }
})
