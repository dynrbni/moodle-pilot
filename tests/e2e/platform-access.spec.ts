import { _electron as electron, expect, test } from '@playwright/test'
import { emitCallback, platformFixture, signInPlatform, updatePlatform } from '../fixtures/platform'
import { startMoodleFixture } from '../fixtures/moodle'

test('requires OAuth, invalidates access immediately, and recovers when eligible', async ({}, testInfo) => {
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${testInfo.outputPath('profile')}`],
  })
  try {
    await platformFixture(app)
    const page = await app.firstWindow()
    await page.evaluate(() => window.moodlePilot.retryPlatformAccess())
    await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible({
      timeout: 15_000,
    })
    for (const provider of ['Google', 'GitHub']) {
      await expect(
        page.getByRole('button', { name: 'Continue with ' + provider }).locator('svg'),
      ).toBeVisible()
    }
    expect(
      await page.evaluate(async () =>
        window.moodlePilot.getAccounts().then(
          () => false,
          () => true,
        ),
      ),
    ).toBe(true)
    await emitCallback(app, 'moodlepilot://auth/callback?code=moodlepilot-fixture-code')
    await expect(page.getByRole('heading', { name: 'Sign in to MoodlePilot' })).toBeVisible()
    await signInPlatform(app, page, 'GitHub')
    const providerUrl = await app.evaluate(
      () => Reflect.get(globalThis, 'moodlePilotPlatformFixture').opened[0],
    )
    expect(new URL(providerUrl).searchParams.get('provider')).toBe('github')
    expect(new URL(providerUrl).searchParams.get('code_challenge_method')?.toLowerCase()).toBe(
      's256',
    )

    await updatePlatform(app, { offline: true })
    await expect(page.getByRole('heading', { name: 'You’re offline' })).toBeVisible()
    expect(
      await page.evaluate(async () =>
        window.moodlePilot.getAccounts().then(
          () => false,
          () => true,
        ),
      ),
    ).toBe(true)
    await updatePlatform(app, { offline: false })
    await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible()

    await updatePlatform(app, {
      maintenance: {
        active: true,
        title: 'Fixture maintenance',
        message: 'Workspace is locked.',
        estimatedAt: null,
      },
    })
    await expect(page.getByRole('heading', { name: 'Fixture maintenance' })).toBeVisible()
    await updatePlatform(app, {
      maintenance: { active: false, title: 'Fixture maintenance', message: '', estimatedAt: null },
    })
    await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible()

    await updatePlatform(app, { suspended: true })
    await expect(page.getByRole('heading', { name: 'Account suspended' })).toBeVisible()
    await updatePlatform(app, {
      suspended: false,
      version: {
        minimum: '99.0.0',
        latest: '100.0.0',
        forceLatest: false,
        notes: '',
        downloadUrl: 'https://github.com/dynrbni/moodle-pilot/releases',
      },
    })
    await expect(page.getByRole('heading', { name: 'Update MoodlePilot' })).toBeVisible()
  } finally {
    await app.close()
  }
})

test('keeps Moodle connections separate between platform accounts and runs approved managed practice', async ({}, testInfo) => {
  const fixture = await startMoodleFixture()
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${testInfo.outputPath('profile')}`],
  })
  try {
    await platformFixture(app)
    const page = await app.firstWindow()
    await page.evaluate(() => window.moodlePilot.retryPlatformAccess())
    await signInPlatform(app, page)
    expect(
      await page.evaluate(
        async (server) =>
          (
            await window.moodlePilot.signIn({
              server,
              username: 'fixture-learner',
              password: 'synthetic classroom pass',
              allowLocalHttp: true,
            })
          ).ok,
        fixture.url,
      ),
    ).toBe(true)
    await page.evaluate(() => window.moodlePilot.signOutPlatform())
    await expect(page.getByRole('heading', { name: 'Sign in to MoodlePilot' })).toBeVisible()

    await updatePlatform(app, { account: '10000000-0000-4000-8000-000000000002', cloudAi: true })
    await signInPlatform(app, page)
    expect(
      await page.evaluate(async () => {
        const result = await window.moodlePilot.getAccounts()
        return result.ok && result.data.entries.length
      }),
    ).toBe(0)

    await page.getByRole('link', { name: 'AI Configuration' }).click()
    await expect(page.getByRole('heading', { name: 'Model', exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Usage', exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Generation' })).toHaveCount(0)
    await expect(page.getByRole('heading', { name: /How MoodlePilot AI/ })).toHaveCount(0)
    await expect(
      page.locator('.page-footer').getByRole('button', { name: 'Save configuration' }),
    ).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Model' })).toHaveValue('moodle-ai')
    await page.getByRole('radio', { name: 'deep' }).check()
    await page.getByRole('button', { name: 'Save configuration' }).click()
    await page.getByRole('link', { name: 'Open managed practice' }).click()
    await page.getByRole('checkbox', { name: /seasons/i }).check()
    await page.getByRole('button', { name: 'Explain selected questions' }).click()
    await expect(page.getByText('Earth’s axis is tilted.')).toBeVisible()
    expect(
      await app.evaluate(() => Reflect.get(globalThis, 'moodlePilotPlatformFixture').mode),
    ).toBe('deep')
    await page.getByRole('link', { name: 'Settings', exact: true }).click()
    await page.getByRole('link', { name: 'View profile' }).click()
    await expect(page.getByRole('heading', { name: 'MoodlePilot Profile' })).toBeVisible()
  } finally {
    await Promise.all([app.close(), fixture.close()])
  }
})

test('associates legacy 9Router settings only with the consenting account', async ({}, testInfo) => {
  const profile = testInfo.outputPath('profile')
  const { mkdir, writeFile, readFile } = await import('node:fs/promises')
  const { join } = await import('node:path')
  const { defaultAiSettings } = await import('../../src/shared/ai')
  await mkdir(profile, { recursive: true })
  const oldSettings = { ...defaultAiSettings, baseUrl: 'http://127.0.0.1:21328/v1' }
  const oldFile = join(profile, 'ai-configuration.json')
  await writeFile(oldFile, JSON.stringify(oldSettings), { mode: 0o600 })
  const app = await electron.launch({ args: ['.', `--user-data-dir=${profile}`] })
  try {
    await platformFixture(app)
    const page = await app.firstWindow()
    await page.evaluate(() => window.moodlePilot.retryPlatformAccess())
    await signInPlatform(app, page)
    const configuration = () =>
      page.evaluate(async () => {
        const settings = await window.moodlePilot.getAiConfiguration()
        return settings.ok ? settings.data.baseUrl : null
      })
    expect(await configuration()).toBe(defaultAiSettings.baseUrl)
    await page.getByRole('link', { name: 'Settings', exact: true }).click()
    await page.getByRole('link', { name: 'View profile' }).click()
    await page.getByRole('button', { name: 'Associate existing data' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Associate existing data' }).click()
    await expect.poll(configuration).toBe(oldSettings.baseUrl)
    expect(JSON.parse(await readFile(oldFile, 'utf8'))).toEqual(oldSettings)

    await page.evaluate(() => window.moodlePilot.signOutPlatform())
    await expect(page.getByRole('heading', { name: 'Sign in to MoodlePilot' })).toBeVisible()
    await updatePlatform(app, { account: '10000000-0000-4000-8000-000000000002' })
    await signInPlatform(app, page)
    expect(await configuration()).toBe(defaultAiSettings.baseUrl)
  } finally {
    await app.close()
  }
})
