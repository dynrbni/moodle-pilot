import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { AccessSnapshot } from '../../../../shared/platform'
import { Button } from '../../components/ui/button'
import { Spinner } from '../../components/loading'
import { usePreferences } from '../../preferences'
import { PlatformContext } from './context'
import { GitHubLogo, GoogleLogo } from './provider-logos'

function gateContent(access: Exclude<AccessSnapshot, { state: 'READY' }>): {
  title: string
  message: string
} {
  switch (access.state) {
    case 'INITIALIZING':
    case 'CHECKING_CONNECTION':
      return { title: 'Starting MoodlePilot', message: 'Checking access to your workspace.' }
    case 'OFFLINE':
      return {
        title: 'You’re offline',
        message:
          'Connect to the internet to access your workspace. MoodlePilot will retry automatically.',
      }
    case 'BACKEND_UNAVAILABLE':
      return {
        title: 'MoodlePilot is unavailable',
        message:
          access.message ??
          'The MoodlePilot server could not be reached. We’ll try again automatically.',
      }
    case 'MAINTENANCE':
      return { title: access.maintenance.title, message: access.maintenance.message }
    case 'UPDATE_REQUIRED':
      return {
        title: 'Update MoodlePilot',
        message: `Version ${access.required} or newer is required. You have version ${access.installed}.`,
      }
    case 'ACCOUNT_PENDING':
      return {
        title: 'Account awaiting approval',
        message: 'An administrator must approve your MoodlePilot account.',
      }
    case 'ACCOUNT_SUSPENDED':
      return {
        title: 'Account suspended',
        message: 'Contact your MoodlePilot administrator about restoring access.',
      }
    case 'REGISTRATION_CLOSED':
      return {
        title: 'Registration is closed',
        message: 'Existing MoodlePilot accounts can still sign in.',
      }
    case 'AUTHENTICATING':
      return {
        title: 'Complete sign-in in your browser',
        message: 'MoodlePilot will open your workspace when sign-in finishes.',
      }
    case 'UNAUTHENTICATED':
      return {
        title: 'Sign in to MoodlePilot',
        message: 'Use your MoodlePilot account to connect Moodle sites and access your workspace.',
      }
  }
}

function LockedWorkspace({ access }: { access: Exclude<AccessSnapshot, { state: 'READY' }> }) {
  const appearance = usePreferences((state) => state.appearance)
  const reduceMotion = usePreferences((state) => state.reduceMotion)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const { title, message } = gateContent(access)
  const loading = ['INITIALIZING', 'CHECKING_CONNECTION', 'AUTHENTICATING'].includes(access.state)
  const login = access.state === 'UNAUTHENTICATED' || access.state === 'REGISTRATION_CLOSED'
  const api = window.moodlePilot

  async function run(action: () => Promise<void>) {
    setError('')
    setWorking(true)
    try {
      await action()
    } catch {
      setError('This action could not be completed. Try again.')
    } finally {
      setWorking(false)
    }
  }

  return (
    <div
      className="workspace platform-lock"
      data-appearance={appearance}
      data-reduced-motion={reduceMotion}
    >
      <header className="window-toolbar platform-titlebar" aria-label="MoodlePilot" />
      <main className="platform-entry" aria-labelledby="platform-entry-title">
        <img src={`${import.meta.env.BASE_URL}moodlepilot.png`} alt="" width={42} height={42} />
        <div aria-live="polite">
          <h1 id="platform-entry-title">{title}</h1>
          <p>{message}</p>
          {access.state === 'MAINTENANCE' && access.maintenance.estimatedAt && (
            <p>Estimated completion {new Date(access.maintenance.estimatedAt).toLocaleString()}</p>
          )}
        </div>
        {'message' in access && access.message && login && <p role="alert">{access.message}</p>}
        {error && <p role="alert">{error}</p>}
        {loading && <Spinner />}
        <div className="platform-actions">
          {login && (
            <>
              <Button
                variant="outline"
                disabled={working}
                onClick={() => void run(() => api.signInPlatform('google'))}
              >
                <GoogleLogo />
                Continue with Google
              </Button>
              <Button
                variant="outline"
                disabled={working}
                onClick={() => void run(() => api.signInPlatform('github'))}
              >
                <GitHubLogo />
                Continue with GitHub
              </Button>
            </>
          )}
          {access.state === 'AUTHENTICATING' && (
            <Button
              variant="outline"
              disabled={working}
              onClick={() => void run(api.cancelPlatformSignIn)}
            >
              Cancel sign-in
            </Button>
          )}
          {access.state === 'UPDATE_REQUIRED' && (
            <Button disabled={working} onClick={() => void run(api.openPlatformUpdate)}>
              Open GitHub Releases
            </Button>
          )}
          {!loading && !login && (
            <Button
              variant="outline"
              disabled={working}
              onClick={() => void run(api.retryPlatformAccess)}
            >
              Retry
            </Button>
          )}
          {access.signedIn && !login && access.state !== 'AUTHENTICATING' && !loading && (
            <Button
              variant="ghost"
              disabled={working}
              onClick={() => void run(api.signOutPlatform)}
            >
              Sign out
            </Button>
          )}
        </div>
      </main>
    </div>
  )
}

function ProtectedWorkspace({
  access,
  children,
}: {
  access: Extract<AccessSnapshot, { state: 'READY' }>
  children: ReactNode
}) {
  const [cache] = useState(() => new QueryClient())
  useEffect(() => () => cache.clear(), [cache])
  return (
    <PlatformContext value={access}>
      <QueryClientProvider client={cache}>{children}</QueryClientProvider>
    </PlatformContext>
  )
}

export function AccessGate({ children }: { children: ReactNode }) {
  const [access, setAccess] = useState<AccessSnapshot>({ state: 'INITIALIZING' })
  useEffect(() => {
    const api = window.moodlePilot
    let updated = false
    let mounted = true
    let workspaceOpen = false
    function applySnapshot(snapshot: AccessSnapshot) {
      if (snapshot.state === 'READY') workspaceOpen = true
      else if (workspaceOpen && !snapshot.signedIn) {
        workspaceOpen = false
        window.history.replaceState(null, '', '#/')
      }
      setAccess(snapshot)
    }
    const unsubscribe = api.onPlatformAccess((snapshot) => {
      updated = true
      applySnapshot(snapshot)
    })
    function revalidate() {
      void api.retryPlatformAccess().catch(() => {})
    }
    void api
      .getPlatformAccess()
      .then((snapshot) => {
        if (mounted && !updated) applySnapshot(snapshot)
      })
      .catch(() => {
        if (mounted && !updated) setAccess({ state: 'BACKEND_UNAVAILABLE' })
      })
    window.addEventListener('online', revalidate)
    window.addEventListener('offline', revalidate)
    return () => {
      mounted = false
      unsubscribe()
      window.removeEventListener('online', revalidate)
      window.removeEventListener('offline', revalidate)
    }
  }, [])
  return access.state === 'READY' ? (
    <ProtectedWorkspace key={access.profile.id} access={access}>
      {children}
    </ProtectedWorkspace>
  ) : (
    <LockedWorkspace access={access} />
  )
}
