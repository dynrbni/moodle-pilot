import { _electron as electron, expect } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import type { CloudCatalog, PlatformStatus } from '../../src/shared/platform'

export async function platformFixture(app: ElectronApplication) {
  await app.evaluate(({ net, shell }) => {
    const user = {
      id: '10000000-0000-4000-8000-000000000001',
      aud: 'authenticated',
      email: 'fixture-user@example.com',
      app_metadata: { provider: 'google' },
      user_metadata: {},
      created_at: '2026-01-01T00:00:00Z',
    }
    const fixture = {
      offline: false,
      unavailable: false,
      suspended: false,
      account: user.id,
      maintenance: {
        active: false,
        title: 'Fixture maintenance',
        message: 'Workspace is locked.',
        estimatedAt: null,
      },
      enabled: true,
      registrationOpen: true,
      personalAi: true,
      cloudAi: false,
      version: {
        minimum: '0.0.0',
        latest: '0.0.0',
        forceLatest: false,
        downloadUrl: 'https://github.com/dynrbni/moodle-pilot/releases',
        notes: '',
      },
      opened: [] as string[],
      mode: 'balanced',
      managedRequests: [] as unknown[],
      cloudRetryItem: null as string | null,
      cloudTimeoutItem: null as string | null,
      cloudItems: [
        {
          id: '30000000-0000-4000-8000-000000000001',
          title: 'Seasons',
          question: 'Why do seasons change?',
          hasImage: false,
        },
      ],
    }
    Object.assign(globalThis, { moodlePilotPlatformFixture: fixture })
    const actualFetch = globalThis.fetch
    const actualOnline = net.isOnline.bind(net)
    net.isOnline = () => !fixture.offline && actualOnline()
    const originalOpen = shell.openExternal
    shell.openExternal = async (url, options) => {
      if (new URL(url).pathname !== '/auth/v1/authorize') return originalOpen(url, options)
      fixture.opened.push(url)
    }
    globalThis.fetch = async (resource, options) => {
      const url = new URL(resource instanceof Request ? resource.url : String(resource))
      if (url.hostname !== 'prfcsrlsejsumkzfelbr.supabase.co') return actualFetch(resource, options)
      if (fixture.unavailable)
        return Response.json({ message: 'fixture unavailable' }, { status: 503 })
      if (url.pathname.endsWith('/mp_desktop_status')) return Response.json(fixture)
      if (url.pathname.endsWith('/mp_desktop_account')) {
        return Response.json({
          id: fixture.account,
          role: 'User',
          status: fixture.suspended ? 'suspended' : 'active',
          createdAt: user.created_at,
          email: user.email,
          displayName: 'Fixture MoodlePilot',
          avatarUrl: null,
          provider: 'google',
          permissions: [],
          usage: {
            limit: 75,
            used: 0,
            remaining: 75,
            unlimited: false,
            source: 'global',
            resetAt: '2030-01-01T17:00:00Z',
          },
          features: {},
          announcements: [],
        })
      }
      if (url.pathname === '/auth/v1/token') {
        const accessToken = [
          '{}',
          JSON.stringify({ sub: fixture.account, exp: 2_000_000_000 }),
          'fixture',
        ]
          .map((part) => Buffer.from(part).toString('base64url'))
          .join('.')
        return Response.json({
          access_token: accessToken,
          refresh_token: 'fixture-refresh',
          token_type: 'bearer',
          expires_in: 3600,
          user: { ...user, id: fixture.account },
        })
      }
      if (url.pathname === '/auth/v1/logout') return new Response(null, { status: 204 })
      if (url.pathname.endsWith('/mp_ai_catalog')) {
        return Response.json(
          fixture.cloudAi
            ? {
                status: 'AVAILABLE',
                model: 'moodle-ai',
                modes: ['fast', 'balanced', 'deep'],
                maxQuestions: 5,
                timeoutSeconds: 20,
                concurrency: 1,
                maxOutputTokens: 4000,
                vision: true,
                items: fixture.cloudItems,
              }
            : { status: 'AI_DISABLED' },
        )
      }
      if (url.pathname.endsWith('/managed-ai')) {
        const body = JSON.parse(String(options?.body))
        if (body.action === 'status') return Response.json({ status: 'OK' })
        fixture.mode = body.mode
        fixture.managedRequests.push(body)
        if (
          !body.repairChoices &&
          fixture.cloudTimeoutItem &&
          body.items.includes(fixture.cloudTimeoutItem)
        )
          return Response.json({ status: 'PROVIDER_TIMEOUT' })
        return Response.json({
          status: 'OK',
          answers: (body.items as string[]).map((id) =>
            !body.repairChoices && id === fixture.cloudRetryItem
              ? { id, explanation: '', error: 'INVALID_PROVIDER_RESPONSE' }
              : {
                  id,
                  explanation:
                    id === '30000000-0000-4000-8000-000000000001' ? 'Earth’s axis is tilted.' : '3',
                },
          ),
        })
      }
      return Response.json(null)
    }
  })
}

export const workspaceFixtureAccount = '10000000-0000-4000-8000-000000000001'

export async function updatePlatform(
  app: ElectronApplication,
  changes: Partial<PlatformStatus> & {
    offline?: boolean
    unavailable?: boolean
    suspended?: boolean
    account?: string
    cloudItems?: CloudCatalog['items']
    cloudRetryItem?: string
    cloudTimeoutItem?: string
  },
) {
  await app.evaluate((_electron, update) => {
    Object.assign(Reflect.get(globalThis, 'moodlePilotPlatformFixture'), update)
  }, changes)
  const page = await app.firstWindow()
  await page.evaluate(() => window.moodlePilot.retryPlatformAccess())
}

export async function signInPlatform(
  app: ElectronApplication,
  page: Page,
  provider: 'Google' | 'GitHub' = 'Google',
) {
  const previous = await app.evaluate(
    () => Reflect.get(globalThis, 'moodlePilotPlatformFixture').opened.length,
  )
  await page.getByRole('button', { name: 'Continue with ' + provider }).click()
  await expect
    .poll(async () =>
      app.evaluate(() => Reflect.get(globalThis, 'moodlePilotPlatformFixture').opened.length),
    )
    .toBeGreaterThan(previous)
  await emitCallback(app, 'moodlepilot://auth/callback?code=moodlepilot-fixture-code')
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible()
}

export function emitCallback(app: ElectronApplication, callback: string) {
  return app.evaluate(
    ({ app }, url) => app.emit('open-url', { preventDefault() {} }, url),
    callback,
  )
}

export async function launchWorkspace(options: Parameters<typeof electron.launch>[0]) {
  const app = await electron.launch(options)
  try {
    await platformFixture(app)
    const page = await app.firstWindow()
    await page.evaluate(() => window.moodlePilot.retryPlatformAccess())
    const signIn = page.getByRole('heading', { name: 'Sign in to MoodlePilot' })
    const overview = page.getByRole('heading', { name: 'Overview' })
    await expect(signIn.or(overview)).toBeVisible({ timeout: 15_000 })
    if (await signIn.isVisible()) await signInPlatform(app, page)
    return app
  } catch (error) {
    await app.close()
    throw error
  }
}
