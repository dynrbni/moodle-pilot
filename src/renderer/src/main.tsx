import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { AppInfo } from '../../shared/desktop'
import './styles.css'

type Status = { state: 'loading' } | { state: 'ready'; info: AppInfo } | { state: 'error' }

function DesktopHome() {
  const [status, setStatus] = useState<Status>({ state: 'loading' })

  useEffect(() => {
    let active = true
    window.moodlePilot
      .getAppInfo()
      .then((info) => {
        if (active) setStatus({ state: 'ready', info })
      })
      .catch(() => {
        if (active) setStatus({ state: 'error' })
      })
    return () => {
      active = false
    }
  }, [])

  return (
    <main>
      <section aria-labelledby="page-title">
        <h1 id="page-title">MoodlePilot</h1>
        <p>Desktop workspace for Moodle</p>
        <p role="status">
          {status.state === 'loading' && 'Reading application version…'}
          {status.state === 'ready' && `Version ${status.info.version}`}
          {status.state === 'error' &&
            'Application version unavailable. Restart MoodlePilot to retry.'}
        </p>
      </section>
    </main>
  )
}

const root = document.getElementById('root')
if (!root) throw new Error('Missing application root.')

createRoot(root).render(
  <StrictMode>
    <DesktopHome />
  </StrictMode>,
)
