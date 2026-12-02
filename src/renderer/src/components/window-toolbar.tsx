import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDownToLine, ArrowLeft, ArrowRight, PanelLeft } from 'lucide-react'
import { useEffect, useState } from 'react'
import { notify } from '../notifications'
import { repositoryUrl } from '../../../shared/desktop'
import type { WindowCommand, WindowState } from '../../../shared/desktop'
import { Button } from './ui/button'

const windowQuery = ['window-state']

export function useWindowState() {
  const queryClient = useQueryClient()
  const { data } = useQuery({
    queryKey: windowQuery,
    queryFn: () => window.moodlePilot.getWindowState(),
    staleTime: Infinity,
    retry: false,
  })

  useEffect(
    () =>
      window.moodlePilot.onWindowChange(
        () => void queryClient.invalidateQueries({ queryKey: windowQuery }),
      ),
    [queryClient],
  )

  return data
}

function run(command: WindowCommand) {
  void window.moodlePilot.runWindowCommand(command).catch(() => {
    notify('error', 'Could not complete the window action.')
  })
}

export function WindowToolbar({
  state,
  collapsed,
  toggleSidebar,
}: {
  state: WindowState | undefined
  collapsed: boolean
  toggleSidebar: () => void
}) {
  const { data: info } = useQuery({
    queryKey: ['app-info'],
    queryFn: () => window.moodlePilot.getAppInfo(),
    staleTime: Infinity,
    retry: false,
  })
  const [checkingUpdate, setCheckingUpdate] = useState(false)
  const sidebarLabel = collapsed ? 'Expand sidebar' : 'Collapse sidebar'

  return (
    <header className="window-toolbar" aria-label="Window controls">
      <div className="window-nav">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Back"
          title="Back"
          disabled={!state?.canGoBack}
          onClick={() => run('back')}
        >
          <ArrowLeft size={16} aria-hidden />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Forward"
          title="Forward"
          disabled={!state?.canGoForward}
          onClick={() => run('forward')}
        >
          <ArrowRight size={16} aria-hidden />
        </Button>
        <span className="window-divider" aria-hidden />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="window-sidebar-toggle"
          aria-label={sidebarLabel}
          title={sidebarLabel}
          aria-controls="workspace-navigation"
          aria-expanded={!collapsed}
          onClick={toggleSidebar}
        >
          <PanelLeft size={16} aria-hidden />
        </Button>
      </div>
      <div className="window-actions">
        {info && (
          <span className="window-version" role="status">
            <span className="sr-only">Version </span>
            <span aria-hidden>v</span>
            {info.version}
          </span>
        )}
        <Button
          type="button"
          variant="outline"
          className="window-action"
          aria-label="GitHub"
          title={repositoryUrl}
          onClick={() => run('repository')}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
            <path d="M6.766 11.328c-2.063-.25-3.516-1.734-3.516-3.656 0-.781.281-1.625.75-2.188-.203-.515-.172-1.609.063-2.062.625-.078 1.468.25 1.968.703.594-.187 1.219-.281 1.985-.281.765 0 1.39.094 1.953.265.484-.437 1.344-.765 1.969-.687.218.422.25 1.515.046 2.047.5.593.766 1.39.766 2.203 0 1.922-1.453 3.375-3.547 3.64.531.344.89 1.094.89 1.954v1.625c0 .468.391.734.86.547C13.781 14.359 16 11.53 16 8.03 16 3.61 12.406 0 7.984 0 3.563 0 0 3.61 0 8.031a7.88 7.88 0 0 0 5.172 7.422c.422.156.828-.125.828-.547v-1.25c-.219.094-.5.156-.75.156-1.031 0-1.64-.562-2.078-1.609-.172-.422-.36-.672-.719-.719-.187-.015-.25-.093-.25-.187 0-.188.313-.328.625-.328.453 0 .844.281 1.25.86.313.452.64.655 1.031.655s.641-.14 1-.5c.266-.265.47-.5.657-.656" />
          </svg>
          <span>GitHub</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          className="window-action"
          aria-label="Check update"
          title="Check for releases on GitHub"
          loading={checkingUpdate}
          onClick={() => {
            setCheckingUpdate(true)
            void window.moodlePilot
              .runWindowCommand('releases')
              .catch(() => notify('error', 'Could not open GitHub releases.'))
              .finally(() => setCheckingUpdate(false))
          }}
        >
          <ArrowDownToLine size={14} aria-hidden />
          <span>Check update</span>
        </Button>
      </div>
    </header>
  )
}
