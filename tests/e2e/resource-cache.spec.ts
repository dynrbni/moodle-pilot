import { expect, test } from '@playwright/test'
import { launchWorkspace } from '../fixtures/platform'
import type { Page } from '@playwright/test'
import { startMoodleFixture } from '../fixtures/moodle'

async function connect(page: Page, server: string, username: string, displayName: string) {
  await page.getByRole('link', { name: 'Moodle Connections', exact: true }).click()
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

test('fills the PDF viewport and zooms around the pointer with wheel and pinch', async ({}, testInfo) => {
  const fixture = await startMoodleFixture({ protectedPdf: { pages: 4, pagePadding: 0 } })
  const executablePath = process.env.MOODLEPILOT_E2E_EXECUTABLE
  const app = await launchWorkspace({
    executablePath,
    args: [...(executablePath ? [] : ['.']), `--user-data-dir=${testInfo.outputPath('profile')}`],
  })
  try {
    const page = await app.firstWindow()
    await connect(page, fixture.url, 'fixture-learner', 'Fixture Learner')
    await page.getByRole('link', { name: 'Courses', exact: true }).click()
    await page.getByRole('link', { name: 'Fixture Biology' }).click()
    await page.getByRole('link', { name: 'Open Reference handout' }).click()
    await page.getByRole('button', { name: 'Open reference.pdf' }).click()
    await expect(page.locator('.pdf-text')).toContainText('Fixture reading page 1')
    const stage = page.locator('.pdf-stage')
    const sheet = page.locator('.pdf-sheet')
    const zoom = page.locator('output[aria-label="PDF zoom"]')
    const bounds = await stage.boundingBox()
    const frame = await page.locator('.workspace-frame').boundingBox()
    if (!bounds || !frame) throw new Error('PDF viewport is unavailable')
    expect(frame.y + frame.height - (bounds.y + bounds.height)).toBeLessThan(18)

    const x = Math.round(bounds.x + bounds.width * 0.45)
    const y = Math.round(bounds.y + bounds.height * 0.45)
    const position = async () => {
      const rect = await sheet.boundingBox()
      if (!rect) throw new Error('PDF page is unavailable')
      return { x: (x - rect.x) / rect.width, y: (y - rect.y) / rect.height }
    }
    const previous = await position()
    const initialZoom = await zoom.textContent()
    await page.mouse.move(x, y)
    await page.keyboard.down('Control')
    await page.mouse.wheel(0, -190)
    await page.keyboard.up('Control')
    await expect(zoom).not.toHaveText(initialZoom ?? '')
    await expect
      .poll(async () => {
        const current = await position()
        return Math.max(Math.abs(current.x - previous.x), Math.abs(current.y - previous.y))
      })
      .toBeLessThan(0.004)

    const wire = await page.context().newCDPSession(page)
    const beforePinch = await zoom.textContent()
    await wire.send('Input.synthesizePinchGesture', {
      x,
      y,
      scaleFactor: 1.25,
      gestureSourceType: 'mouse',
    })
    await expect(zoom).not.toHaveText(beforePinch ?? '')
    await expect
      .poll(async () => {
        const current = await position()
        return Math.max(Math.abs(current.x - previous.x), Math.abs(current.y - previous.y))
      })
      .toBeLessThan(0.008)
    expect(await page.evaluate(() => window.visualViewport?.scale)).toBe(1)

    const beforeScroll = await zoom.textContent()
    await page.mouse.move(x, y)
    await page.mouse.wheel(0, 10_000)
    await expect
      .poll(() => stage.evaluate((node) => node.scrollHeight - node.clientHeight - node.scrollTop))
      .toBeLessThanOrEqual(1)
    await expect(zoom).toHaveText(beforeScroll ?? '')

    await page.getByRole('button', { name: 'Enter PDF fullscreen' }).click()
    await expect(page.locator('.pdf-layout:fullscreen')).toBeVisible()
    await expect(page.locator('.workspace')).toHaveAttribute('data-fullscreen', 'true')
    await expect(page.getByRole('searchbox', { name: 'Search PDF' })).toBeVisible()
    const fullscreenStage = await stage.boundingBox()
    await page.evaluate(() => {
      const exit = document.exitFullscreen.bind(document)
      document.exitFullscreen = async () => {
        document.exitFullscreen = exit
        throw new Error('Fixture fullscreen failure')
      }
    })
    await page.getByRole('button', { name: 'Exit PDF fullscreen' }).click()
    const errorToast = page.locator('.pdf-layout:fullscreen [data-sonner-toast][data-type="error"]')
    await expect(errorToast).toContainText('Could not change PDF fullscreen mode.')
    await expect(errorToast).toBeVisible()
    expect(await stage.boundingBox()).toEqual(fullscreenStage)
    await errorToast.getByRole('button', { name: 'Dismiss notification' }).click()
    await page.getByRole('button', { name: 'Exit PDF fullscreen' }).click()
    await expect(page.locator('.pdf-layout:fullscreen')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Enter PDF fullscreen' })).toBeVisible()
    await expect(page.locator('.workspace')).toHaveAttribute('data-fullscreen', 'false')
    await page.getByRole('button', { name: 'Fit page' }).click()
    await expect
      .poll(() => stage.evaluate((node) => node.scrollHeight - node.clientHeight))
      .toBeLessThanOrEqual(1)
  } finally {
    await app.close()
    await fixture.close()
  }
})

test('keeps a large protected PDF readable offline and isolates access between accounts', async ({}, testInfo) => {
  test.setTimeout(60_000)
  const fixture = await startMoodleFixture({ protectedPdf: { pages: 400, pagePadding: 20_000 } })
  const app = await launchWorkspace({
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
