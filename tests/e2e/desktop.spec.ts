import { expect, test } from '@playwright/test'
import { launchWorkspace } from '../fixtures/platform'
import { startMoodleFixture } from '../fixtures/moodle'

test('animates the sidebar with the workspace and respects reduced motion', async ({}, testInfo) => {
  const app = await launchWorkspace({
    args: ['.', `--user-data-dir=${testInfo.outputPath('profile')}`],
  })
  try {
    const page = await app.firstWindow()
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible()
    const result = await page.locator('.workspace-frame').evaluate((frame) => {
      const sidebar = frame.querySelector('.sidebar-slot')!
      const main = frame.querySelector('main')!
      const icon = sidebar.querySelector('nav svg')!
      const before = sidebar.getBoundingClientRect().width
      const iconX = icon.getBoundingClientRect().x
      return new Promise<{ intermediate: boolean; aligned: boolean; stableIcon: boolean }>(
        (resolve) => {
          frame.addEventListener('transitionrun', function measure(event) {
            if (
              !(event instanceof TransitionEvent) ||
              event.target !== frame ||
              event.propertyName !== 'grid-template-columns'
            )
              return
            frame.removeEventListener('transitionrun', measure)
            const transition = frame
              .getAnimations()
              .find(
                (animation) =>
                  animation instanceof CSSTransition &&
                  animation.transitionProperty === 'grid-template-columns',
              )
            const duration = transition?.effect?.getComputedTiming().duration
            if (transition && typeof duration === 'number') {
              transition.pause()
              transition.currentTime = duration / 2
            }
            const rail = sidebar.getBoundingClientRect()
            transition?.play()
            resolve({
              intermediate: rail.width > 60 && rail.width < before,
              aligned: rail.right === main.getBoundingClientRect().left,
              stableIcon: iconX === icon.getBoundingClientRect().x,
            })
          })
          document.querySelector<HTMLButtonElement>('.window-sidebar-toggle')!.click()
        },
      )
    })
    expect(result).toEqual({ intermediate: true, aligned: true, stableIcon: true })
    const navigation = page.getByRole('navigation', { name: 'Workspace' })
    await expect(page.locator('.sidebar-slot')).toHaveCSS('width', '60px')
    await expect(navigation.locator('.nav-label').first()).toBeHidden()
    const settings = navigation.getByRole('link', { name: 'Settings' })
    await expect(settings).toBeVisible()
    await expect(settings).toHaveAttribute('title', 'Settings')
    await settings.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
    await expect(settings).toHaveAttribute('aria-current', 'page')
    await page.getByRole('button', { name: 'Expand sidebar' }).click()
    await expect(navigation.locator('.nav-label').first()).toBeVisible()
    await expect(page.getByRole('checkbox', { name: 'Reduce motion' })).toBeVisible()
    const sections = page.locator('.page-view > form > .settings-section')
    await expect(sections).toHaveCount(2)
    const delayed = await sections.evaluateAll(([first, second]) => {
      if (!first || !second) return false
      return (
        parseFloat(getComputedStyle(second).transitionDelay) >
        parseFloat(getComputedStyle(first).transitionDelay)
      )
    })
    expect(delayed).toBe(true)
    await page.getByRole('checkbox', { name: 'Reduce motion' }).check()
    await expect(page.locator('.workspace-frame')).toHaveCSS('transition-duration', '0s')
    await page.getByRole('checkbox', { name: 'Reduce motion' }).uncheck()
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect(page.locator('.workspace-frame')).toHaveCSS('transition-duration', '0s')
  } finally {
    await app.close()
  }
})

test('opens the workspace with a functioning preload bridge', async ({}, testInfo) => {
  const executablePath = process.env.MOODLEPILOT_E2E_EXECUTABLE
  const app = await launchWorkspace({
    executablePath,
    args: [...(executablePath ? [] : ['.']), `--user-data-dir=${testInfo.outputPath('profile')}`],
  })
  try {
    const page = await app.firstWindow()
    await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible()
    await expect(page.getByRole('status').filter({ hasText: /version/i })).toContainText(
      /v\d+\.\d+\.\d+/,
    )
    expect(await page.evaluate(() => typeof window.require)).toBe('undefined')
    await app.evaluate(({ shell }) => {
      const opened: string[] = []
      Object.assign(shell, {
        opened,
        openExternal: async (url: string) => {
          opened.push(url)
        },
      })
    })
    await page.getByRole('button', { name: 'GitHub', exact: true }).click()
    await expect
      .poll(() => app.evaluate(({ shell }) => Reflect.get(shell, 'opened')))
      .toEqual(['https://github.com/dynrbni/moodle-pilot'])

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
    await expect(page.locator('.sidebar-slot')).toHaveCSS('width', '60px')
    await expect(
      page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Courses' }),
    ).toBeVisible()
  } finally {
    await app.close()
  }
})

test('matches the window layout at both widths and uses native navigation and fullscreen', async ({}, testInfo) => {
  const fixture = await startMoodleFixture({ extraCourses: 4 })
  const app = await launchWorkspace({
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
    await toolbar.getByRole('button', { name: 'Collapse sidebar' }).click()
    await expect(page.locator('.sidebar-slot')).toHaveCSS('width', '60px')
    await page.getByRole('button', { name: /Switch Moodle account/ }).click()
    await expect(page.getByRole('group', { name: 'Moodle accounts' })).toBeVisible()
    await page.keyboard.press('Escape')
    await toolbar.getByRole('button', { name: 'Expand sidebar' }).click()
    await expect(page.locator('.sidebar-slot')).toHaveCSS('width', '252px')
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
    await expect(page).toHaveURL(/#\/courses$/)
    await expect(page.locator('.course-grid').getByRole('listitem')).toHaveCount(5)
  } finally {
    await app.close()
    await fixture.close()
  }
})
