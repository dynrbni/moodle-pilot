import { readFileSync } from 'node:fs'
import { _electron as electron, expect as playwrightExpect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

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
  await expect(page.getByRole('heading', { name: 'MoodlePilot Fixture' })).toBeVisible()
  await page.getByRole('link', { name: 'Courses', exact: true }).click()
  await page.getByRole('link', { name: fixture.courseName }).click()
}

test('opens protected PDFs using a worker and restores the last page', async ({}, testInfo) => {
  if (!fixture) return
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${testInfo.outputPath('profile')}`],
  })
  try {
    const page = await app.firstWindow()
    await signIn(page, fixture)
    await page.getByRole('link', { name: 'Open Fixture PDF' }).click()
    await page.getByRole('button', { name: 'Open fixture-reading.pdf' }).click()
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
    await page.getByRole('button', { name: 'Open fixture-reading.pdf' }).click()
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
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${testInfo.outputPath('profile')}`],
  })
  try {
    const page = await app.firstWindow()
    await signIn(page, fixture)
    await page.getByRole('link', { name: 'Open Fixture Manual Quiz' }).click()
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
    const first = page.getByRole('group', { name: 'Question 1', exact: true })
    await expect(first.getByRole('radio').first()).toBeVisible()
    await expect(first.getByRole('img', { name: 'Synthetic diagram' })).toBeVisible()
    await expect(first.getByRole('img', { name: 'Synthetic diagram' })).toHaveAttribute(
      'src',
      /^blob:/,
    )
    await expect(first.locator('.katex')).toHaveCount(1)
    await first.getByRole('radio').first().check()
    await first.getByRole('checkbox', { name: 'Flag for review' }).check()
    await page.getByRole('button', { name: 'Save answers' }).click()
    await expect(page.getByText('All changes saved')).toBeVisible()
    await page.getByRole('button', { name: 'Back to quiz' }).click()
    await page.getByRole('button', { name: 'Resume attempt' }).click()
    await expect(first.getByRole('radio').first()).toBeChecked()
    await expect(first.getByRole('checkbox', { name: 'Flag for review' })).toBeChecked()
    await expect(first.getByRole('radio', { name: 'Clear my choice' })).toHaveCount(0)
    const clear = first.getByRole('button', { name: 'Clear my choice' })
    await clear.click()
    await expect(first.getByRole('radio', { checked: true })).toHaveCount(0)
    await expect(clear).toBeDisabled()
    await page.getByRole('button', { name: 'Save answers' }).click()
    await expect(page.getByText('All changes saved')).toBeVisible()
    await page.getByRole('button', { name: 'Back to quiz' }).click()
    await resume.click()
    await expect(first.getByRole('radio').first()).toBeVisible()
    await expect(first.getByRole('radio', { checked: true })).toHaveCount(0)
    await expect(first.getByRole('checkbox', { name: 'Flag for review' })).toBeChecked()
    await page.getByRole('button', { name: 'Next page' }).click()
    const essay = page.getByRole('group', { name: 'Question 7', exact: true })
    await expect(essay.getByRole('textbox')).toBeVisible()
    await essay.getByRole('textbox').fill('A synthetic essay response.')
    await essay.getByLabel('Essay attachments').setInputFiles({
      name: 'essay.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Synthetic essay attachment'),
    })
    await page.getByRole('button', { name: 'Save answers' }).click()
    await expect(essay.getByRole('button', { name: 'Open essay.txt' })).toBeVisible()
    await page.getByRole('button', { name: 'Finish attempt…' }).click()
    await expect(page.getByRole('heading', { name: 'Submission summary' })).toBeVisible()
    await page.getByRole('button', { name: 'Submit attempt…' }).click()
    await page.getByRole('button', { name: 'Confirm quiz submission' }).click()
    await expect(page.getByText(/Moodle confirmed submission/)).toBeVisible()
    await start.click({ timeout: 18_000 })
    await page.getByRole('button', { name: 'Confirm start' }).click()
    await expect(first.getByRole('radio').first()).toBeVisible()
    await expect(page.getByText('Attempt 2', { exact: true })).toBeVisible()
  } finally {
    await app.close()
  }
})

test('reads a Moodle Page and Book and preserves the chapter position', async ({}, testInfo) => {
  if (!fixture) return
  const app = await electron.launch({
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
  const app = await electron.launch({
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
  const app = await electron.launch({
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

test('follows Moodle sequential navigation and refuses secure browser requirements', async ({}, testInfo) => {
  if (!fixture) return
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${testInfo.outputPath('profile')}`],
  })
  try {
    const page = await app.firstWindow()
    await signIn(page, fixture)
    await page.getByRole('link', { name: 'Open Fixture Restricted Quiz' }).click()
    await expect(page.getByText(/requires an examination control/)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Start attempt' })).toHaveCount(0)
    await page.getByRole('link', { name: fixture.courseName }).click()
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
