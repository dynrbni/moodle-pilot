import { launchWorkspace, updatePlatform, workspaceFixtureAccount } from '../fixtures/platform'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { expect as playwrightExpect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { defaultAiSettings } from '../../src/shared/ai'

interface Fixture {
  username: string
  password: string
  course: number
  courseName: string
  pdf: number
  page: number
  book: number
  quiz: number
  assignment: number
  secureAiModule: number
  secureAiQuiz: number
  practiceModule: number
  practiceQuiz: number
  sequentialModule: number
  sequentialQuiz: number
}

function readFixture(): Fixture | undefined {
  const path = process.env.MOODLEPILOT_LOCAL_FIXTURE
  return path ? JSON.parse(readFileSync(path, 'utf8')) : undefined
}

const expect = playwrightExpect.configure({ timeout: 18_000 })
test.describe.configure({ timeout: 120_000 })

const fixture = readFixture()
test.skip(!fixture, 'Requires a synthetic course on the local Moodle Docker server.')

async function signIn(page: Page, fixture: Fixture) {
  await page.getByRole('link', { name: 'Connect Moodle', exact: true }).click()
  await page.getByRole('button', { name: 'Add Moodle account' }).click()
  await page.getByLabel('Moodle server URL').fill('http://localhost:8000')
  await page.getByLabel('Username').fill(fixture.username)
  await page.getByLabel('Password').fill(fixture.password)
  await page.getByLabel('Allow HTTP for local Moodle development').check()
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'MoodlePilot Fixture' })).toBeVisible({
    timeout: 45_000,
  })
  await page.getByRole('link', { name: 'Courses', exact: true }).click()
  await page.getByRole('link', { name: fixture.courseName }).click()
}

test('opens protected PDFs using a worker and restores the last page', async ({}, testInfo) => {
  if (!fixture) return
  const app = await launchWorkspace({
    args: ['.', `--user-data-dir=${testInfo.outputPath('profile')}`],
  })
  try {
    const page = await app.firstWindow()
    await signIn(page, fixture)
    await page.getByRole('link', { name: 'Open Fixture PDF' }).click()
    await expect(page.getByRole('heading', { name: 'Course activities' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Fixture PDF' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Open file', exact: true })).toHaveCount(0)
    await page.locator('.activity-hero').click()
    await expect(page.getByRole('button', { name: 'Next page' })).toBeEnabled()
    await expect(page.locator('canvas[aria-label="PDF page 1"]')).toBeVisible()
    await page.getByRole('searchbox', { name: 'Search PDF' }).fill('semaphore')
    await expect(page.getByText('2 matches')).toBeVisible()
    await page.getByRole('button', { name: 'Next page' }).click()
    await expect(page.getByRole('spinbutton', { name: 'Page' })).toHaveValue('2')
    await page.getByRole('button', { name: 'Fit page' }).click()
    await expect(page.getByRole('button', { name: 'Fit page' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await page.getByRole('button', { name: 'Back to activity' }).click()
    await page.locator('.learning-files li').filter({ hasText: 'fixture-reading.pdf' }).click()
    await expect(page.getByRole('spinbutton', { name: 'Page' })).toHaveValue('2')
    await expect(page.getByRole('button', { name: 'Fit page' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  } finally {
    await app.close()
  }
})

test('saves, resumes and submits a synthetic Moodle quiz manually', async ({}, testInfo) => {
  if (!fixture) return
  const app = await launchWorkspace({
    args: ['.', `--user-data-dir=${testInfo.outputPath('profile')}`],
  })
  try {
    const page = await app.firstWindow()
    await signIn(page, fixture)
    await page.getByRole('link', { name: 'Open Fixture Manual Quiz' }).click()
    await app.evaluate(() => {
      const fetchFromMoodle = globalThis.fetch
      globalThis.fetch = async (input, init) => {
        const body = init?.body
        if (
          body instanceof URLSearchParams &&
          body.get('wsfunction') === 'mod_quiz_get_attempt_data'
        ) {
          globalThis.fetch = fetchFromMoodle
          await new Promise((resolve) => setTimeout(resolve, 800))
          return new Response(null, { status: 503 })
        }
        return fetchFromMoodle(input, init)
      }
    })
    const start = page.getByRole('button', { name: 'Start attempt' })
    const resume = page.getByRole('button', { name: 'Resume attempt' })
    await expect(start.or(resume)).toBeVisible()
    if (await start.isVisible()) {
      await start.click()
      await expect(page.getByRole('heading', { name: 'Start timed attempt?' })).toBeVisible()
      await page.getByRole('button', { name: 'Cancel', exact: true }).click()
      await expect(resume).toHaveCount(0)
      await start.click()
      await page.getByRole('button', { name: 'Confirm start' }).click()
    } else {
      await resume.click()
    }
    await expect(
      page.getByRole('status').filter({ hasText: 'Loading quiz questions…' }),
    ).toBeVisible()
    await expect(page.locator('.quiz-loading .skeleton-answer')).toHaveCount(4)
    await expect(page.getByText('All changes saved')).toHaveCount(0)
    await expect(
      page
        .locator('[data-sonner-toast][data-type="error"]')
        .filter({ hasText: 'Could not reach Moodle' }),
    ).toBeVisible()
    await expect(page.locator('.page-view .error-notice')).toHaveCount(0)
    await page.getByRole('button', { name: 'Retry loading attempt' }).click()
    const first = page.getByRole('group', { name: 'Question 1', exact: true })
    await expect(first.getByRole('radio').first()).toBeVisible()
    const header = page.locator('.page > .page-heading')
    const status = header.getByRole('group', { name: 'Quiz attempt status' })
    await expect(status.getByText('Attempt 1', { exact: true })).toBeVisible()
    await expect(status.getByText('In progress', { exact: true })).toBeVisible()
    await expect(status.getByLabel('Time remaining')).toBeVisible()
    await expect(status.getByText('All changes saved')).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Course location' })).toBeHidden()
    await expect(page.getByRole('heading', { name: 'Fixture Manual Quiz' })).toHaveCount(1)
    await expect(first.getByRole('img', { name: 'Synthetic diagram' })).toBeVisible()
    await expect(first.getByRole('img', { name: 'Synthetic diagram' })).toHaveAttribute(
      'src',
      /^blob:/,
    )
    await expect(first.locator('.katex')).toHaveCount(1)
    await expect(first.getByRole('table', { name: 'Synthetic measurements' })).toBeVisible()
    const navigator = page.getByRole('navigation', { name: 'Quiz questions' })
    const flag = first.getByRole('button', { name: 'Flag for review' })
    await expect(
      navigator.getByRole('button', { name: 'Go to question 1, unanswered', exact: true }),
    ).toBeVisible()
    await expect(first.getByRole('radio').first()).toHaveAccessibleName(/^A\./)
    await first.getByRole('radio').first().check()
    await flag.click()
    await expect(
      navigator.getByRole('button', { name: 'Go to question 1, answered, flagged', exact: true }),
    ).toBeVisible()
    await expect(page.getByRole('button', { name: 'Save answers' })).toHaveCount(0)
    await expect(page.getByText('All changes saved')).toBeVisible()
    const back = header.getByRole('button', { name: 'Back to quiz' })
    const leaveDialog = page.getByRole('alertdialog', { name: 'Leave this quiz attempt?' })
    await expect(
      page.locator('.page-view').getByRole('button', { name: 'Back to quiz' }),
    ).toHaveCount(0)
    await back.click()
    await expect(leaveDialog.getByText(/The timer will keep running/)).toBeVisible()
    await leaveDialog.getByRole('button', { name: 'Leave attempt' }).click()
    await page.getByRole('button', { name: 'Resume attempt' }).click()
    await expect(first.getByRole('radio').first()).toBeChecked()
    await expect(flag).toHaveAttribute('aria-pressed', 'true')
    await expect(first.getByRole('radio', { name: 'Clear my choice' })).toHaveCount(0)
    const clear = first.getByRole('button', { name: 'Clear my choice' })
    await clear.click()
    await expect(first.getByRole('radio', { checked: true })).toHaveCount(0)
    await expect(clear).toBeDisabled()
    await expect(page.getByText('All changes saved')).toBeVisible()
    await back.click()
    await leaveDialog.getByRole('button', { name: 'Leave attempt' }).click()
    await resume.click()
    await expect(first.getByRole('radio').first()).toBeVisible()
    await expect(first.getByRole('radio', { checked: true })).toHaveCount(0)
    await expect(flag).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: 'Next page' }).click()
    const essay = page.getByRole('group', { name: 'Question 7', exact: true })
    await expect(essay.getByRole('textbox', { name: 'Answer to Question 7' })).toBeVisible()
    await expect(essay.getByRole('group', { name: 'Answer formatting' })).toHaveCount(0)
    await essay.getByRole('textbox').fill('A synthetic essay response.')
    await essay.getByLabel('Essay attachments').setInputFiles({
      name: 'essay.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Synthetic essay attachment'),
    })
    await expect(essay.getByRole('button', { name: 'Open essay.txt' })).toBeVisible()
    await page.getByRole('button', { name: 'Finish attempt…' }).click()
    await expect(page.getByRole('heading', { name: 'Submission summary' })).toBeVisible()
    await expect(
      page.locator('.page-view').getByRole('button', { name: 'Back to quiz' }),
    ).toHaveCount(0)
    await back.click()
    await leaveDialog.getByRole('button', { name: 'Keep working' }).click()
    await expect(leaveDialog).toBeHidden()
    await expect(page.getByRole('heading', { name: 'Submission summary' })).toBeVisible()
    const dialog = page.getByRole('alertdialog', { name: 'Submit this quiz attempt?' })
    await page.getByRole('button', { name: 'Submit attempt…' }).click()
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toBeHidden()
    await page.getByRole('button', { name: 'Submit attempt…' }).click()
    await dialog.getByRole('button', { name: 'Confirm quiz submission' }).click()
    await expect(page.getByText(/Moodle confirmed submission/)).toBeVisible()
    await page.getByRole('button', { name: 'Review attempt 1', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Attempt 1 review' })).toBeVisible()
    await page.getByRole('button', { name: 'Back to quiz' }).click()
    await start.click({ timeout: 18_000 })
    await page.getByRole('button', { name: 'Confirm start' }).click()
    await expect(first.getByRole('radio').first()).toBeVisible()
    await expect(page.getByText('Attempt 2', { exact: true })).toBeVisible()
  } finally {
    await app.close()
  }
})

test('formats essay answers in place and preserves formatting in Moodle', async ({}, testInfo) => {
  if (!fixture) return
  const app = await launchWorkspace({
    args: ['.', `--user-data-dir=${testInfo.outputPath('profile')}`],
  })
  try {
    const page = await app.firstWindow()
    await signIn(page, fixture)
    await page.getByRole('link', { name: 'Open Fixture Rich Essay Quiz' }).click()
    await page.getByRole('button', { name: 'Start attempt' }).click()
    const essay = page.getByRole('group', { name: 'Question 1', exact: true })
    const answer = essay.getByRole('textbox', { name: 'Answer to Question 1' })
    const bold = essay.getByRole('button', { name: 'Bold', exact: true })
    const italic = essay.getByRole('button', { name: 'Italic', exact: true })
    await expect(answer).toHaveAttribute('contenteditable', 'true')
    await expect(essay.getByText('Preview formatted text')).toHaveCount(0)
    await expect(essay.getByText('Answer text Question 1')).toHaveCount(0)
    await answer.focus()
    await bold.click()
    await page.keyboard.type('Bold phrase')
    await expect(answer.locator('b, strong')).toHaveText('Bold phrase')
    await answer.evaluate((field) => {
      const range = document.createRange()
      range.selectNodeContents(field)
      const selection = window.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(range)
    })
    await bold.click()
    await expect(answer.locator('b, strong')).toHaveCount(0)
    await italic.click()
    await expect(answer.locator('i, em')).toHaveText('Bold phrase')
    await expect(page.getByText('All changes saved')).toBeVisible()
    await page.reload()
    await page.getByRole('button', { name: 'Resume attempt' }).click()
    await expect(answer.locator('i, em')).toHaveText('Bold phrase')
    await page.getByRole('button', { name: 'Finish attempt…' }).click()
    await page.getByRole('button', { name: 'Submit attempt…' }).click()
    await page.getByRole('button', { name: 'Confirm quiz submission' }).click()
    await expect(page.getByText(/Moodle confirmed submission/)).toBeVisible()
    await app.evaluate(() => {
      const fetchFromMoodle = globalThis.fetch
      const release = new Promise<void>((resolve) =>
        process.once('release-quiz-review-test', resolve),
      )
      globalThis.fetch = async (input, init) => {
        const body = init?.body
        if (
          body instanceof URLSearchParams &&
          body.get('wsfunction') === 'mod_quiz_get_attempt_review' &&
          body.get('page') === '0'
        ) {
          await release
        }
        return fetchFromMoodle(input, init)
      }
    })
    await page.reload()
    try {
      await expect(page.getByRole('heading', { name: 'Your attempts' })).toBeVisible()
      await expect(page.getByText('Checking review access…')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Review attempt 1', exact: true })).toHaveCount(
        0,
      )
      await expect(page.getByRole('button', { name: 'Refresh quiz status' })).toHaveCount(0)
    } finally {
      await app.evaluate(() => Reflect.apply(process.emit, process, ['release-quiz-review-test']))
    }
    await page.getByRole('button', { name: 'Review attempt 1', exact: true }).click()
    await page.locator('.quiz-review-question summary').click()
    await expect(page.locator('i, em').filter({ hasText: 'Bold phrase' })).toBeVisible()
  } finally {
    await app.close()
  }
})

test('navigates questions and keeps the shell fixed in a single-page Moodle quiz', async ({}, testInfo) => {
  if (!fixture) return
  const app = await launchWorkspace({
    args: ['.', `--user-data-dir=${testInfo.outputPath('profile')}`],
  })
  try {
    const page = await app.firstWindow()
    await signIn(page, fixture)
    await page.getByRole('link', { name: 'Open Fixture Single Page Quiz' }).click()
    await page.getByRole('button', { name: 'Start attempt' }).click()
    const navigator = page.getByRole('navigation', { name: 'Quiz questions' })
    await expect(navigator.getByRole('button')).toHaveCount(4)
    await expect(page.getByText('Current page', { exact: true })).toHaveCount(0)
    const last = page.getByRole('group', { name: 'Question 4', exact: true })
    await navigator.getByRole('button', { name: 'Go to question 4, unanswered' }).click()
    await expect(last).toBeFocused()
    const initial = await last.boundingBox()
    expect(initial?.y).toBeGreaterThan(60)
    const lastPrompt = last.locator('.quiz-question-body').first()
    const bounds = await lastPrompt.boundingBox()
    await page.mouse.move(bounds!.x + 30, bounds!.y + 20)
    await page.mouse.down()
    await page.mouse.move(bounds!.x + 40, (await page.evaluate(() => innerHeight)) - 2, {
      steps: 8,
    })
    await page.mouse.wheel(0, 300)
    await page.mouse.up()
    expect(
      await page.evaluate(() => ({
        shell: document.querySelector('.workspace-frame')?.scrollTop,
        window: window.scrollY,
      })),
    ).toEqual({ shell: 0, window: 0 })
    await expect(lastPrompt).toHaveCSS('user-select', 'text')
    await app.evaluate(() => {
      const fetchFromMoodle = globalThis.fetch
      globalThis.fetch = async (input, init) => {
        if (
          init?.body instanceof URLSearchParams &&
          init.body.get('wsfunction') === 'mod_quiz_get_attempt_summary'
        ) {
          await new Promise((resolve) => setTimeout(resolve, 900))
        }
        return fetchFromMoodle(input, init)
      }
    })
    const finish = page.getByRole('button', { name: 'Finish attempt…' })
    await finish.click()
    await expect(finish).toHaveAttribute('aria-busy', 'true')
    await expect(page.getByText('Updating quiz…')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Submission summary' })).toBeVisible()
    await page.getByRole('button', { name: 'Submit attempt…' }).click()
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Confirm quiz submission' })
      .click()
    await expect(page.getByText(/Moodle confirmed submission/)).toBeVisible()
    await expect(
      page.getByRole('region', { name: 'Your attempts' }).getByText('0 / 100', { exact: true }),
    ).toBeVisible()
    await expect(page.getByText('Review is not permitted.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Review attempt 1' })).toHaveCount(0)
  } finally {
    await app.close()
  }
})

test('reads a Moodle Page and Book and preserves the chapter position', async ({}, testInfo) => {
  if (!fixture) return
  const app = await launchWorkspace({
    args: ['.', `--user-data-dir=${testInfo.outputPath('profile')}`],
  })
  try {
    const page = await app.firstWindow()
    await signIn(page, fixture)
    await page.getByRole('link', { name: 'Open Fixture Page' }).click()
    await expect(page.getByRole('heading', { name: 'Synthetic educational content' })).toBeVisible()
    await expect(page.getByText('throw 42')).toHaveCount(0)
    await expect(page.locator('.katex')).toHaveCount(1)
    await page.getByRole('link', { name: fixture.courseName }).click()
    await page.getByRole('link', { name: 'Open Fixture Book' }).click()
    await expect(page.getByText('Synthetic book content')).toBeVisible()
    await page.getByRole('button', { name: 'Next chapter' }).click()
    await expect(page.getByText('Synthetic subchapter content')).toBeVisible()
    await page.reload({ timeout: 20_000 })
    await expect(page.getByText('Synthetic subchapter content')).toBeVisible()
  } finally {
    await app.close()
  }
})

test('restores an assignment draft, validates file types and submits to Moodle', async ({}, testInfo) => {
  if (!fixture) return
  const app = await launchWorkspace({
    args: ['.', `--user-data-dir=${testInfo.outputPath('profile')}`],
  })
  try {
    const page = await app.firstWindow()
    await signIn(page, fixture)
    await page.getByRole('link', { name: 'Open Fixture Assignment' }).click()
    await expect(page.getByText('Write a synthetic lab note.')).toBeVisible()
    await page.getByRole('textbox', { name: 'Online text' }).fill('Synthetic lab notes')
    await page.getByRole('button', { name: 'Save local draft' }).click()
    await expect(page.getByText('Draft saved on this device.')).toBeVisible()
    await page.reload({ timeout: 20_000 })
    await expect(page.getByRole('textbox', { name: 'Online text' })).toHaveValue(
      'Synthetic lab notes',
    )
    const picker = page.getByLabel('Choose submission files or drop them here')
    await picker.setInputFiles({
      name: 'fixture.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('wrong type'),
    })
    await expect(page.getByText(/did not allow the type/)).toBeVisible()
    await picker.setInputFiles({
      name: 'fixture.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Synthetic attachment'),
    })
    await page.getByRole('button', { name: 'Save draft to Moodle…' }).click()
    await page.getByRole('button', { name: 'Confirm save to Moodle' }).click()
    await expect(page.getByText('Draft in Moodle', { exact: true })).toBeVisible()
    await expect(page.getByText('fixture.txt', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Submit saved draft…' }).click()
    await page.getByRole('button', { name: 'Confirm assignment submission' }).click()
    await expect(page.getByText('Submitted', { exact: true })).toBeVisible()
  } finally {
    await app.close()
  }
})

test('previews protected Word, spreadsheet, and PowerPoint files', async ({}, testInfo) => {
  if (!fixture) return
  const app = await launchWorkspace({
    args: ['.', `--user-data-dir=${testInfo.outputPath('profile')}`],
  })
  try {
    const page = await app.firstWindow()
    await signIn(page, fixture)
    for (const [activity, file, content] of [
      ['Fixture Word', 'fixture.docx', 'Synthetic Word document'],
      ['Fixture Spreadsheet', 'fixture.xlsx', 'Synthetic cell'],
      ['Fixture Slides', 'fixture.pptx', 'Synthetic first slide'],
    ] as const) {
      await page.getByRole('link', { name: `Open ${activity}` }).click()
      await page.getByRole('button', { name: `Open ${file}` }).click()
      await expect(page.getByText(content, { exact: true })).toBeVisible()
      await page.getByRole('button', { name: 'Back to activity' }).click()
      await page.getByRole('link', { name: 'Back to course' }).click()
    }
  } finally {
    await app.close()
  }
})

test('allows windowed navigation and paste in a lab exam configured without browser security', async ({}, testInfo) => {
  if (!fixture) return
  const app = await launchWorkspace({
    args: ['.', `--user-data-dir=${testInfo.outputPath('profile')}`],
  })
  try {
    const page = await app.firstWindow()
    await signIn(page, fixture)
    const exam = page.getByRole('link', { name: 'Open Windowed Lab Exam' })
    await exam.click()
    await page.getByRole('button', { name: 'Start attempt' }).click()
    await page.getByRole('button', { name: 'Confirm start' }).click()
    const answer = page.getByRole('group', { name: 'Question 1', exact: true }).getByRole('textbox')
    await expect(answer).toBeVisible()
    const timer = page.getByLabel('Time remaining')
    await expect(timer).toBeVisible()
    await expect(page.locator(':fullscreen')).toHaveCount(0)
    const beforeMinimize = await timer.innerText()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.minimize())
    await expect
      .poll(() =>
        app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isMinimized()),
      )
      .toBe(true)
    await app.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0]
      window?.restore()
      window?.focus()
    })
    await expect(timer).not.toHaveText(beforeMinimize)
    expect(
      await answer.evaluate((input) =>
        ['copy', 'paste', 'cut'].every((type) =>
          input.dispatchEvent(new ClipboardEvent(type, { bubbles: true, cancelable: true })),
        ),
      ),
    ).toBe(true)
    await app.evaluate(({ Menu }) => {
      Menu.prototype.popup = function () {
        Reflect.set(
          Menu,
          'fixtureEditMenu',
          this.items.map(({ role }) => role),
        )
      }
    })
    await answer.click({ button: 'right' })
    await expect
      .poll(() => app.evaluate(({ Menu }) => Reflect.get(Menu, 'fixtureEditMenu')))
      .toEqual(expect.arrayContaining(['copy', 'paste', 'cut', 'undo', 'redo', 'selectall']))
    await answer.fill('Temporary')
    await answer.press('ControlOrMeta+A')
    await answer.press('Backspace')
    await expect(answer).toHaveValue('')
    await app.evaluate(() => {
      const fetchFromMoodle = globalThis.fetch
      globalThis.fetch = async (input, init) => {
        if (
          init?.body instanceof URLSearchParams &&
          init.body.get('wsfunction') === 'mod_quiz_save_attempt'
        ) {
          globalThis.fetch = fetchFromMoodle
          return new Response(null, { status: 503 })
        }
        return fetchFromMoodle(input, init)
      }
    })
    await answer.fill('Synthetic lab response')
    await expect(
      page.getByText('Moodle could not save your changes. MoodlePilot will retry.'),
    ).toBeVisible()
    await page.getByRole('button', { name: 'Back to quiz' }).click()
    await page
      .getByRole('alertdialog', { name: 'Leave this quiz attempt?' })
      .getByRole('button', { name: 'Leave attempt' })
      .click()
    await page.getByRole('button', { name: 'Resume attempt' }).click()
    await expect(answer).toHaveValue('Synthetic lab response')
    await expect(page.getByText('All changes saved')).toBeVisible()
    await page.getByRole('button', { name: 'Next page' }).click()
    await expect(page.getByRole('group', { name: 'Question 2', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Next page' }).click()
    const blank = page.getByRole('combobox', { name: 'Blank 1', exact: true })
    await blank.selectOption({ index: 1 })
    const choice = await blank.inputValue()
    await expect(page.getByText('All changes saved')).toBeVisible()
    await page.getByRole('button', { name: 'Previous page' }).click()
    await page.getByRole('button', { name: 'Next page' }).click()
    await expect(blank).toHaveValue(choice)
    await page.getByRole('button', { name: 'Finish attempt…' }).click()
    await page.getByRole('button', { name: 'Submit attempt…' }).click()
    await page.getByRole('button', { name: 'Confirm quiz submission' }).click()
    await expect(page.getByText('Moodle confirmed submission of attempt 1.')).toBeVisible()
    await page.getByRole('link', { name: 'AI Configuration' }).click()
    await page.getByRole('radio', { name: '9Router', exact: true }).check()
    const baseUrl = page.getByLabel('Base URL')
    await baseUrl.fill('http://localhost:20128/v1')
    await baseUrl.press('ControlOrMeta+A')
    expect(await baseUrl.evaluate((input: HTMLInputElement) => input.selectionEnd)).toBe(25)
    await baseUrl.evaluate((input) => {
      for (const type of ['copy', 'paste']) {
        input.addEventListener(type, (event) => {
          event.preventDefault()
          input.setAttribute('data-fixture-' + type, 'true')
        })
      }
    })
    await baseUrl.press('ControlOrMeta+C')
    await baseUrl.press('ControlOrMeta+V')
    await expect(baseUrl).toHaveAttribute('data-fixture-copy', 'true')
    await expect(baseUrl).toHaveAttribute('data-fixture-paste', 'true')
    await app.evaluate(({ Menu }) => Reflect.deleteProperty(Menu, 'fixtureEditMenu'))
    await baseUrl.click({ button: 'right' })
    await expect
      .poll(() => app.evaluate(({ Menu }) => Reflect.get(Menu, 'fixtureEditMenu')))
      .toEqual(expect.arrayContaining(['copy', 'paste', 'selectall']))
  } finally {
    await app.close()
  }
})

test('recognizes Moodle Safe Exam Browser requirements and leaves native start unavailable', async ({}, testInfo) => {
  if (!fixture) return
  const app = await launchWorkspace({
    args: ['.', `--user-data-dir=${testInfo.outputPath('profile')}`],
  })
  try {
    const page = await app.firstWindow()
    await signIn(page, fixture)
    await page.getByRole('link', { name: 'Open Fixture Safe Exam Browser Quiz' }).click()
    await expect(
      page.locator('.quiz-detail').getByText(/This quiz requires Safe Exam Browser/),
    ).toBeVisible()
    await expect(
      page.locator('[data-sonner-toast]').getByText(/This quiz requires Safe Exam Browser/),
    ).toBeVisible()
    await expect(page.getByRole('button', { name: 'Start attempt' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Open in Moodle' })).toBeVisible()
    await expect(page.getByText('No attempts yet.')).toBeVisible()
  } finally {
    await app.close()
  }
})

test('runs a Moodle secure-window quiz in a normal window with copy and paste available', async ({}, testInfo) => {
  if (!fixture) return
  const app = await launchWorkspace({
    args: ['.', `--user-data-dir=${testInfo.outputPath('profile')}`],
  })
  try {
    const page = await app.firstWindow()
    await signIn(page, fixture)
    const exam = page.getByRole('link', { name: 'Open Fixture Restricted Quiz' })
    const [, moduleId] = (await exam.getAttribute('href'))?.match(/\/activity\/(\d+)/) ?? []
    if (!moduleId) throw new Error('Fixture exam route is missing')
    const target = { courseId: Number(fixture.course), moduleId: Number(moduleId) }
    const reported = await page.evaluate(async (target) => {
      const accounts = await window.moodlePilot.getAccounts()
      if (!accounts.ok || !accounts.data.activeId) throw new Error('Fixture account is missing')
      return window.moodlePilot.runQuiz(accounts.data.activeId, target, { kind: 'details' })
    }, target)
    expect(reported).toMatchObject({
      ok: true,
      data: { security: { browser: 'secure-window' } },
    })
    await exam.click()
    await app.evaluate(({ shell }) => {
      Object.assign(shell, {
        openExternal: async (url: string) => {
          Reflect.set(shell, 'fixtureQuizUrl', url)
        },
      })
    })
    await expect(page.getByText('No attempts yet.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Open in Moodle' })).toHaveCount(0)
    const start = page.getByRole('button', { name: 'Start attempt' })
    await expect(start).toBeDisabled()
    await page.getByLabel('Quiz password').fill('fixture-exam-password')
    await start.click()
    await page.getByRole('button', { name: 'Confirm start' }).click()
    const question = page.getByRole('group', { name: 'Question 1', exact: true })
    await expect(question).toBeVisible()
    await expect(page.locator(':fullscreen')).toHaveCount(0)
    await expect(page.locator('.quiz-screen')).toBeVisible()
    await expect(page.locator('.workspace')).toHaveAttribute('data-fullscreen', 'false')
    await expect(page.getByRole('heading', { name: 'Fixture Restricted Quiz' })).toHaveCount(1)
    await page.getByRole('button', { name: 'Back to quiz' }).click()
    const leaveDialog = page.getByRole('alertdialog', { name: 'Leave this quiz attempt?' })
    await expect(leaveDialog).toBeVisible()
    await leaveDialog.getByRole('button', { name: 'Keep working' }).click()
    await expect(leaveDialog).toBeHidden()
    const timer = page.getByLabel('Time remaining')
    const beforeExit = await timer.innerText()
    await question.getByRole('radio').first().check()
    await question.getByRole('button', { name: 'Flag for review' }).click()
    await expect(page.getByText('All changes saved')).toBeVisible()
    expect(
      await question.evaluate((node) =>
        node.dispatchEvent(new Event('paste', { bubbles: true, cancelable: true })),
      ),
    ).toBe(true)
    expect(
      await question.evaluate((node) =>
        node.dispatchEvent(new Event('copy', { bubbles: true, cancelable: true })),
      ),
    ).toBe(true)
    await expect(timer).not.toHaveText(beforeExit)
    await expect(question.getByRole('radio').first()).toBeChecked()
    await expect(question.getByRole('button', { name: 'Flag for review' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    const viewState = await page.evaluate(async (target) => {
      const accounts = await window.moodlePilot.getAccounts()
      if (!accounts.ok || !accounts.data.activeId) throw new Error('Fixture account is missing')
      const { activeId } = accounts.data
      const details = await window.moodlePilot.runQuiz(activeId, target, { kind: 'details' })
      if (!details.ok || !details.data.attempts[0]) throw new Error('Attempt not found')
      const result = await window.moodlePilot.runQuiz(activeId, target, {
        kind: 'summary',
        attemptId: details.data.attempts[0].id,
        password: 'fixture-exam-password',
      })
      return result.ok ? 'ok' : result.error
    }, target)
    expect(viewState).toBe('ok')
    await page.getByRole('button', { name: 'Finish attempt…' }).click()
    await expect(page.getByRole('heading', { name: 'Submission summary' })).toBeVisible()
    await page.getByRole('button', { name: 'Submit attempt…' }).click()
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Confirm quiz submission' })
      .click()
    await expect(page.getByText('Moodle confirmed submission of attempt 1.')).toBeVisible()
    await expect(page.locator(':fullscreen')).toHaveCount(0)
    expect(await app.evaluate(({ shell }) => Reflect.get(shell, 'fixtureQuizUrl'))).toBeUndefined()
  } finally {
    await app.close()
  }
})

test('follows Moodle sequential navigation when a compatible server omits its method', async ({}, testInfo) => {
  if (!fixture) return
  const app = await launchWorkspace({
    args: ['.', `--user-data-dir=${testInfo.outputPath('profile')}`],
  })
  try {
    const page = await app.firstWindow()
    await signIn(page, fixture)
    await app.evaluate(() => {
      const fetchFromMoodle = globalThis.fetch
      globalThis.fetch = async (input, init) => {
        const response = await fetchFromMoodle(input, init)
        if (
          !(init?.body instanceof URLSearchParams) ||
          init.body.get('wsfunction') !== 'mod_quiz_get_quizzes_by_courses'
        )
          return response
        const result: { quizzes?: { name: string; navmethod?: string }[] } = await response
          .clone()
          .json()
        const quiz = result.quizzes?.find(({ name }) => name === 'Fixture Sequential Quiz')
        if (!quiz) return response
        delete quiz.navmethod
        return new Response(JSON.stringify(result), {
          headers: response.headers,
          status: response.status,
        })
      }
    })
    await page.getByRole('link', { name: 'Open Fixture Sequential Quiz' }).click()
    await page.getByRole('button', { name: 'Start attempt' }).click()
    await expect(page.getByRole('group', { name: 'Question 1', exact: true })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Quiz pages' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Previous page' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Next page' }).click()
    await expect(
      page.getByRole('group', { name: 'Question 2', exact: true }).getByRole('textbox'),
    ).toBeVisible()
    await page.getByRole('button', { name: 'Next page' }).click()
    await expect(
      page.getByRole('group', { name: 'Question 3', exact: true }).getByRole('textbox'),
    ).toBeVisible()
    await expect(page.getByRole('button', { name: 'Finish attempt…' })).toBeVisible()
  } finally {
    await app.close()
  }
})

test('runs text and image AI in a Secure Window quiz without fullscreen', async ({}, testInfo) => {
  if (!fixture) return
  const prompts: unknown[] = []
  const provider = createServer(async (request, response) => {
    response.setHeader('content-type', 'application/json')
    if (request.url === '/v1/models') {
      response.end(
        JSON.stringify({ data: [{ id: 'fixture/vision', capabilities: { vision: true } }] }),
      )
      return
    }
    let body = ''
    for await (const chunk of request) body += chunk
    const content = JSON.parse(body).messages[1].content
    prompts.push(content)
    const question = JSON.parse(
      (typeof content === 'string' ? content : content[0].text).split('\nImages follow')[0],
    )
    response.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                questionId: question.questionId,
                type: question.type,
                answer: [1],
              }),
            },
          },
        ],
      }),
    )
  })
  provider.listen(0, '127.0.0.1')
  await once(provider, 'listening')
  const address = provider.address()
  if (!address || typeof address === 'string') throw new Error('Missing provider port.')
  const app = await launchWorkspace({
    args: ['.', `--user-data-dir=${testInfo.outputPath('profile')}`],
  })
  try {
    const page = await app.firstWindow()
    await signIn(page, fixture)
    const settings = {
      ...defaultAiSettings,
      baseUrl: `http://127.0.0.1:${address.port}/v1`,
      model: 'fixture/vision',
      key: 'synthetic-vision-key',
    }
    expect(
      await page.evaluate((input) => window.moodlePilot.saveAiConfiguration(input), settings),
    ).toMatchObject({ ok: true })
    await page.evaluate(() =>
      window.moodlePilot.saveAiPreferences({ provider: '9router', reasoning: 'balanced' }),
    )
    await page.getByRole('link', { name: 'Open Fixture Secure AI Practice' }).click()
    await page.getByRole('button', { name: 'Start attempt' }).click()
    const first = page.getByRole('group', { name: 'Question 1', exact: true })
    const all = page.getByRole('button', { name: 'AI Answer All' })
    await expect(all).toBeEnabled()
    await expect(first.getByRole('button', { name: 'AI Answer', exact: true })).toBeEnabled()
    await expect(page.getByText('Uses your saved 9Router connection.')).toBeVisible()
    expect(prompts).toHaveLength(0)
    await expect(page.locator(':fullscreen')).toHaveCount(0)
    await expect(page.locator('.quiz-screen')).toBeVisible()
    await expect(page.locator('.workspace')).toHaveAttribute('data-fullscreen', 'false')
    await first.getByRole('button', { name: 'AI Answer', exact: true }).click()
    await expect(first.getByRole('radio').first()).toBeChecked({ timeout: 45_000 })
    await expect(page.getByText('All changes saved')).toBeVisible()
    expect(prompts[0]).toMatchObject([
      { type: 'text', text: expect.stringContaining('[Image 1]') },
      {
        type: 'image_url',
        image_url: { url: expect.stringMatching(/^data:image\/png;base64,iVBOR/) },
      },
    ])
    expect(JSON.stringify(prompts[0])).not.toMatch(/pluginfile|wstoken|synthetic-vision-key/)
    await all.click()
    await expect(page.getByText('AI processing complete', { exact: true })).toBeVisible({
      timeout: 45_000,
    })
    const second = page.getByRole('group', { name: 'Question 2', exact: true })
    await expect(second.getByRole('radio').first()).toBeChecked()
    await expect(page.getByText('All changes saved')).toBeVisible()
    expect(typeof prompts[1]).toBe('string')
    expect(
      await first.evaluate((node) =>
        node.dispatchEvent(new Event('paste', { bubbles: true, cancelable: true })),
      ),
    ).toBe(true)
    await page.getByRole('button', { name: 'Back to quiz' }).click()
    await page.getByRole('button', { name: 'Leave attempt' }).click()
    await expect(page.locator(':fullscreen')).toHaveCount(0)
  } finally {
    await app.close()
    provider.closeAllConnections()
    await new Promise<void>((resolve) => provider.close(() => resolve()))
  }
})

test('refreshes an expired attempt before entry and explains its released review', async ({}, testInfo) => {
  if (!fixture) return
  const app = await launchWorkspace({
    args: ['.', `--user-data-dir=${testInfo.outputPath('profile')}`],
  })
  try {
    const page = await app.firstWindow()
    await updatePlatform(app, { cloudAi: true })
    await signIn(page, fixture)
    await page.getByRole('link', { name: 'Open Fixture Expired Quiz' }).click()
    await expect(page.getByText('Submitted', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Resume attempt' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Start attempt' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Review attempt 1', exact: true }).click()
    await page.locator('.quiz-review-question summary').click()
    await page.getByRole('button', { name: 'Explain with AI' }).click()
    await expect(page.getByText('Earth’s axis is tilted.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Finish attempt…' })).toHaveCount(0)
    const sent = await app.evaluate(
      () => Reflect.get(globalThis, 'moodlePilotPlatformFixture').managedRequests,
    )
    expect(sent).toEqual([
      {
        id: expect.any(String),
        items: ['30000000-0000-4000-8000-000000000001'],
        mode: 'balanced',
        version: expect.any(String),
      },
    ])
  } finally {
    await app.close()
  }
})

test('answers all 20 Moodle questions despite a bad answer and a timed-out batch', async ({}, testInfo) => {
  if (!fixture) return
  const app = await launchWorkspace({
    args: ['.', `--user-data-dir=${testInfo.outputPath('profile')}`],
  })
  try {
    const page = await app.firstWindow()
    const essay = '30000000-0000-4000-8000-000000000001'
    const choice = '30000000-0000-4000-8000-000000000002'
    const image = '30000000-0000-4000-8000-000000000003'
    const remaining = Array.from({ length: 17 }, (_, index) => ({
      id: `30000000-0000-4000-8000-${String(index + 4).padStart(12, '0')}`,
      title: `Question ${index + 4}`,
      question: `Fixture batch question ${index + 4}`,
      choices: ['Alpha', 'Bravo', 'Charlie', 'Delta'],
      hasImage: false,
    }))
    const cloudItems = [
      { id: essay, title: 'Seasons', question: 'Why do seasons change?', hasImage: false },
      {
        id: choice,
        title: 'Planets',
        question: 'Which planet is closest to the Sun?',
        hasImage: false,
        choices: ['Earth', 'Mars', 'Mercury', 'Venus'],
      },
      {
        id: image,
        title: 'Colors',
        question: 'Which color is the square in the image?',
        choices: ['Red', 'Blue', 'Green', 'Yellow'],
        hasImage: true,
        imageDigest: '0000000000000000000000000000000000000000000000000000000000000000',
      },
      ...remaining,
    ]
    await updatePlatform(app, { cloudAi: true, personalAi: false, cloudItems })
    const current = await page.evaluate(() => window.moodlePilot.getAiPreferences())
    expect(current.provider).toBe('moodlepilot')
    await signIn(page, fixture)
    await page.getByRole('link', { name: 'Open Fixture Managed AI Quiz' }).click()
    await page.getByRole('button', { name: 'Start attempt' }).click()
    await expect(page.getByText('Uses MoodlePilot AI.')).toBeVisible()
    const imageQuestion = page.getByRole('group', { name: 'Question 3', exact: true })
    await imageQuestion.getByRole('button', { name: 'AI Answer', exact: true }).click()
    await expect(
      page.getByText(
        'This question’s image does not match an approved MoodlePilot AI catalog item.',
      ),
    ).toBeVisible()
    await updatePlatform(app, {
      cloudRetryItem: image,
      cloudTimeoutItem: remaining[1]!.id,
      cloudItems: cloudItems.map((item) =>
        item.id === image
          ? {
              ...item,
              imageDigest: '10c24c21719a20741945f5957b0ee95cdc6062492513cb7a2151a5f5fb62642f',
            }
          : item,
      ),
    })
    await page.getByRole('button', { name: 'AI Answer All' }).click()
    await expect(page.getByRole('textbox', { name: 'Answer to Question 1' })).toHaveText(
      'Earth’s axis is tilted.',
    )
    await expect(page.getByRole('radio', { name: /Mercury/ })).toBeChecked()
    await expect(page.getByText('AI processing complete', { exact: true })).toBeVisible({
      timeout: 65_000,
    })
    await expect(imageQuestion.getByRole('radio', { name: /Red/ })).toBeChecked()
    const sent = await app.evaluate(
      () => Reflect.get(globalThis, 'moodlePilotPlatformFixture').managedRequests,
    )
    await expect(page.getByText('20 answered · 0 skipped · 0 failed · 0 cancelled')).toBeVisible()
    const ids = cloudItems.map(({ id }) => id)
    const firstPass = Array.from({ length: 5 }, (_, i) => ids.slice(i * 4, i * 4 + 4))
    expect(sent).toEqual([
      ...firstPass.map((items) => expect.objectContaining({ items, purpose: 'quiz-answer' })),
      expect.objectContaining({
        items: [image, ...firstPass[1]!.slice(0, 3)],
        repairChoices: true,
      }),
      expect.objectContaining({ items: [firstPass[1]![3]], repairChoices: true }),
    ])
  } finally {
    await app.close()
  }
})

test('configures 9Router and answers only approved local practice questions', async ({}, testInfo) => {
  testInfo.setTimeout(210_000)
  if (!fixture) return
  let calls = 0
  let catalogCalls = 0
  let advertised = true
  let delay = 0
  let numericalCalls = 0
  let answerBody = ''
  const provider = createServer(async (request, response) => {
    if (request.headers.authorization !== 'Bearer fixture-router-key') {
      response.writeHead(401).end()
      return
    }
    if (request.url === '/v1/models') {
      response.setHeader('content-type', 'application/json')
      catalogCalls++
      response.end(
        JSON.stringify({
          data: advertised
            ? [
                {
                  id: 'fixture/model',
                  display_name: 'Fixture model',
                  owned_by: 'Lab',
                  reasoning: true,
                },
                { id: 'other/secondary', display_name: 'Secondary', owned_by: 'Other Provider' },
                { id: 'other/hidden', enabled: false },
              ]
            : [],
        }),
      )
      return
    }
    if (request.url !== '/v1/chat/completions') {
      response.writeHead(404).end()
      return
    }
    let body = ''
    for await (const chunk of request) body += chunk
    const { messages, model } = JSON.parse(body)
    if (model !== 'fixture/model') {
      response.writeHead(404).end()
      return
    }
    let content = 'OK'
    if (messages[1].content !== 'Connection test.') {
      calls++
      answerBody = messages[1].content
      const input = JSON.parse(answerBody)
      const answer = input.fields.map(
        (
          field: { format: string; options?: { number: number; selectable: boolean }[] },
          index: number,
        ) =>
          field.format === 'option number'
            ? field.options?.find((option) => option.selectable)?.number
            : field.format === 'boolean'
              ? index === 0
              : field.format === 'number'
                ? 0.25
                : 'Synthetic AI response',
      )
      content = JSON.stringify({ questionId: input.questionId, type: input.type, answer })
      if (input.type === 'numerical' && !delay && ++numericalCalls === 1) {
        content = JSON.stringify({
          questionId: input.questionId,
          type: input.type,
          answer: ['0.25 units'],
        })
      }
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay))
    }
    response.setHeader('content-type', 'application/json')
    response.end(
      JSON.stringify({ choices: [{ message: { content } }], usage: { total_tokens: 12 } }),
    )
  })
  provider.listen(0, '127.0.0.1')
  await once(provider, 'listening')
  const address = provider.address()
  if (!address || typeof address === 'string') throw new Error('Missing mock provider port.')
  const profile = testInfo.outputPath('profile')
  const app = await launchWorkspace({ args: ['.', `--user-data-dir=${profile}`] })
  try {
    const page = await app.firstWindow()
    await signIn(page, fixture)
    const practice = page.getByRole('link', { name: 'Open MoodlePilot AI Practice: Fixture' })
    const ordinary = page.getByRole('link', { name: 'Open Fixture Manual Quiz' })
    const restricted = page.getByRole('link', { name: 'Open Fixture Restricted Quiz' })
    const [, restrictedModule] =
      (await restricted.getAttribute('href'))?.match(/\/activity\/(\d+)/) ?? []
    const [, practiceModule] =
      (await practice.getAttribute('href'))?.match(/\/activity\/(\d+)/) ?? []
    await practice.click()
    await page.getByRole('button', { name: 'Start attempt' }).click()
    const second = page.getByRole('group', { name: 'Question 2', exact: true })
    const individual = second.getByRole('button', { name: 'AI Answer', exact: true })
    const all = page.getByRole('button', { name: 'AI Answer All' })
    await expect(second).toBeVisible()
    await expect(individual).toBeDisabled()
    await expect(all).toBeDisabled()
    await expect(page.getByText('MoodlePilot AI is disabled on the server.')).toBeVisible()
    await page.getByRole('link', { name: 'AI Configuration' }).click()
    await page.getByRole('radio', { name: '9Router', exact: true }).check()
    await page.getByLabel('Base URL').fill(`http://127.0.0.1:${address.port}/v1/v1`)
    await page.locator('#router-key').fill('fixture-router-key')
    await page.getByRole('button', { name: 'Refresh models' }).click()
    const selector = page.locator('#router-model')
    await expect(selector.locator('optgroup')).toHaveCount(2)
    await page.getByRole('button', { name: 'Show model search' }).click()
    await page.getByRole('searchbox', { name: 'Search models' }).fill('fixture')
    await expect(selector.locator('option[value="other/secondary"]')).toHaveCount(0)
    await selector.selectOption('fixture/model')
    await page.getByRole('searchbox', { name: 'Search models' }).clear()
    await expect(selector.locator('option[value="other/secondary"]')).toHaveCount(1)
    await expect(selector.locator('option[value="other/hidden"]')).toHaveCount(0)
    await page.getByRole('button', { name: 'Test connection' }).click()
    await expect(page.getByText('Selected model verified.')).toBeVisible()
    await expect(page.getByText('9Router connected', { exact: true })).toBeVisible()
    await page.getByRole('radio', { name: 'fast', exact: true }).check()
    await expect(page.getByText('Unsaved changes', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Save configuration' }).click()
    await expect(page.getByText('AI configuration saved.')).toBeVisible()
    await expect(page.locator('#router-key')).toHaveValue('')
    const stored = readFileSync(
      `${profile}/platform-accounts/${workspaceFixtureAccount}/ai-configuration.json`,
      'utf8',
    )
    expect(stored).not.toContain('fixture-router-key')
    const saved = JSON.parse(stored)
    expect(saved.encryptedKey).toBeTruthy()
    expect(saved.reasoning).toBe('fast')
    expect(saved.savedAt).toBeGreaterThan(0)
    writeFileSync(
      `${profile}/platform-accounts/${workspaceFixtureAccount}/ai-configuration.json`,
      JSON.stringify({ ...saved, practiceEnabled: false }),
    )
    await page.reload()
    await expect(page.getByRole('radio', { name: 'fast', exact: true })).toBeChecked()
    await expect(page.getByText('All settings saved')).toBeVisible()
    await expect(selector).toHaveValue('fixture/model')
    await expect(page.getByText(/2 discovered/)).toBeVisible()
    const beforeRefresh = catalogCalls
    advertised = false
    await page.getByRole('button', { name: 'Refresh models' }).click()
    await expect(page.getByText('Selected model unavailable. Choose another model.')).toBeVisible()
    await expect(page.getByText(/No models available/)).toBeVisible()
    expect(catalogCalls).toBe(beforeRefresh + 1)
    advertised = true
    await page.getByRole('button', { name: 'Refresh models' }).click()
    await expect(selector).toHaveValue('fixture/model')
    await page.getByRole('link', { name: 'Courses', exact: true }).click()
    await page.getByRole('link', { name: fixture.courseName }).click()
    await practice.click()
    expect(
      await page.evaluate(
        async (location) => {
          const accounts = await window.moodlePilot.getAccounts()
          if (!accounts.ok || !accounts.data.activeId) throw new Error('No active fixture account.')
          const details = await window.moodlePilot.runQuiz(accounts.data.activeId, location, {
            kind: 'details',
          })
          if (!details.ok) throw new Error(details.error)
          return details.data.practiceEligible
        },
        { courseId: Number(fixture.course), moduleId: Number(practiceModule) },
      ),
    ).toBe(true)
    await page.getByRole('button', { name: 'Resume attempt' }).click()
    const first = page.getByRole('group', { name: 'Question 1', exact: true })
    await expect(all).toBeEnabled()
    await first.getByRole('checkbox').first().check()
    await individual.click()
    await expect(second.getByRole('radio').first()).toBeChecked()
    await expect(page.getByText('All changes saved')).toBeVisible()
    expect(answerBody).not.toMatch(/wstoken|fixture-router-key|username|Synthetic diagram/)
    const safety = await page.evaluate(
      async ({ courseId, moduleId, quizId }) => {
        const accounts = await window.moodlePilot.getAccounts()
        if (!accounts.ok || !accounts.data.activeId) return false
        const id = accounts.data.activeId
        const details = await window.moodlePilot.runQuiz(
          id,
          { courseId, moduleId: quizId },
          { kind: 'details' },
        )
        if (!details.ok || !details.data.attempts[0]) return false
        const denied = await window.moodlePilot.runPracticeAi(
          id,
          { courseId, moduleId },
          {
            id: crypto.randomUUID(),
            attemptId: details.data.attempts[0].id,
            skipSlots: [],
          },
        )
        return !denied.ok && denied.message.includes('did not return an active attempt')
      },
      {
        courseId: Number(fixture.course),
        moduleId: Number(restrictedModule),
        quizId: Number(practiceModule),
      },
    )
    expect(safety).toBe(true)
    delay = 2400
    await all.click()
    await expect.poll(() => calls).toBeGreaterThan(1)
    await expect(all).toBeDisabled()
    const progressBar = page.getByRole('progressbar', { name: 'AI question progress' })
    await expect(progressBar).toBeVisible()
    await expect(progressBar).toHaveCSS('height', '5px')
    await page.getByRole('button', { name: 'Cancel AI processing' }).click()
    await expect(page.getByText('AI processing cancelled', { exact: true })).toBeVisible()
    delay = 0
    await app.evaluate(({ BrowserWindow }) => {
      const contents = BrowserWindow.getAllWindows()[0]!.webContents
      const send = contents.send.bind(contents)
      contents.send = (channel, ...args) => {
        if (channel !== 'ai:progress' || args[0]?.outcome?.slot !== 6) send(channel, ...args)
      }
    })
    await all.click()
    await expect(page.getByText('AI processing complete', { exact: true })).toBeVisible({
      timeout: 40_000,
    })
    await expect(progressBar).toHaveAttribute('aria-valuenow', '6')
    expect(numericalCalls).toBe(2)
    await expect(first.getByRole('checkbox').first()).toBeChecked()
    await expect(page.getByText('All changes saved')).toBeVisible()
    await page.getByRole('button', { name: 'Next page' }).click()
    await expect(
      page.getByRole('group', { name: 'Question 3', exact: true }).getByRole('textbox'),
    ).toHaveValue('Synthetic AI response')
    await expect(
      page.getByRole('group', { name: 'Question 4', exact: true }).getByRole('textbox'),
    ).toHaveValue('0.25')
    await expect(page.getByRole('button', { name: 'Finish attempt…' })).toBeVisible()
    await page.getByRole('link', { name: 'Courses', exact: true }).click()
    await page.getByRole('link', { name: fixture.courseName }).click()
    await ordinary.click()
    await page.getByRole('button', { name: 'Start attempt' }).click()
    await page.getByRole('button', { name: 'Confirm start' }).click()
    await expect(all).toBeEnabled()
    await expect(page.getByText('In progress', { exact: true })).toBeVisible()
    await page.getByRole('link', { name: 'Courses', exact: true }).click()
    await page.getByRole('link', { name: fixture.courseName }).click()
    await page.getByRole('link', { name: 'Open Fixture Sequential Quiz' }).click()
    await page.getByRole('button', { name: 'Start attempt' }).click()
    const beforePageBatch = calls
    await page.getByRole('button', { name: 'AI Answer This Page' }).click()
    await expect(page.getByText('AI processing complete', { exact: true })).toBeVisible()
    expect(calls).toBe(beforePageBatch + 1)
    await expect(page.getByRole('button', { name: 'Finish attempt…' })).toHaveCount(0)
  } finally {
    await app.close()
    provider.closeAllConnections()
    await new Promise<void>((resolve) => provider.close(() => resolve()))
  }
})

test('uses the configured live 9Router for a Secure Window practice', async ({}, testInfo) => {
  const executablePath = process.env.MOODLEPILOT_LIVE_APP
  const configuration = process.env.MOODLEPILOT_LIVE_AI_CONFIGURATION
  test.skip(
    !executablePath || !configuration,
    'Requires the packaged app and saved local 9Router settings.',
  )
  if (!fixture || !executablePath || !configuration) return
  const profile = testInfo.outputPath('profile')
  const workspace = `${profile}/platform-accounts/${workspaceFixtureAccount}`
  mkdirSync(workspace, { recursive: true, mode: 0o700 })
  copyFileSync(configuration, `${workspace}/ai-configuration.json`)
  writeFileSync(
    `${workspace}/ai-provider.json`,
    JSON.stringify({ provider: '9router', reasoning: 'balanced' }),
  )

  const app = await launchWorkspace({ executablePath, args: [`--user-data-dir=${profile}`] })
  try {
    await app.evaluate(() => {
      const requests: { model: string; image: boolean; status: number }[] = []
      Reflect.set(globalThis, 'observedRouterRequests', requests)
      const fetchLive = globalThis.fetch
      globalThis.fetch = async (input, options) => {
        const response = await fetchLive(input, options)
        if (String(input).endsWith('/chat/completions') && typeof options?.body === 'string') {
          const { model, messages } = JSON.parse(options.body)
          requests.push({
            model,
            image: Array.isArray(messages[1].content),
            status: response.status,
          })
        }
        return response
      }
    })
    const page = await app.firstWindow()
    await signIn(page, fixture)
    const settings = await page.evaluate(() => window.moodlePilot.getAiConfiguration())
    expect(settings.ok).toBe(true)
    if (!settings.ok) throw new Error('Test profile did not load saved AI settings.')
    expect(settings.data.hasKey).toBe(true)
    await page.getByRole('link', { name: 'Open Fixture Secure AI Practice' }).click()
    await page.getByRole('button', { name: /^(Start|Resume) attempt$/ }).click()
    const first = page.getByRole('group', { name: 'Question 1', exact: true })
    await expect(first.getByRole('img', { name: 'Colored square' })).toBeVisible()
    const answer = first.getByRole('button', { name: 'AI Answer', exact: true })
    await expect(answer).toBeEnabled()
    await answer.click()
    await expect(first.getByRole('radio', { name: /Red/ })).toBeChecked({ timeout: 45_000 })
    await expect(page.getByText('All changes saved')).toBeVisible()
    await page.getByRole('button', { name: 'AI Answer All' }).click()
    await expect(page.getByText('AI processing complete', { exact: true })).toBeVisible({
      timeout: 45_000,
    })
    const second = page.getByRole('group', { name: 'Question 2', exact: true })
    await expect(second.getByRole('radio', { checked: true })).toHaveCount(1)
    await expect(page.getByText('All changes saved')).toBeVisible()
    expect(await app.evaluate(() => Reflect.get(globalThis, 'observedRouterRequests'))).toEqual(
      expect.arrayContaining([
        { model: settings.data.model, image: true, status: 200 },
        { model: settings.data.model, image: false, status: 200 },
      ]),
    )
    await page.getByRole('button', { name: 'Back to quiz' }).click()
    await page.getByRole('button', { name: 'Leave attempt' }).click()
    await page.getByRole('button', { name: 'Resume attempt' }).click()
    await expect(first.getByRole('radio', { name: /Red/ })).toBeChecked()
    await expect(second.getByRole('radio', { checked: true })).toHaveCount(1)
  } finally {
    await app.close()
  }
})
