import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDownToLine, ArrowLeft, ArrowRight, PanelLeft } from 'lucide-react'
import { useEffect, useState } from 'react'
import { notify } from '../notifications'
import { repositoryUrl } from '../../../shared/desktop'
import type { WindowCommand, WindowState } from '../../../shared/desktop'
import { Button } from './ui/button'
import { GitHubLogo } from '../features/platform/provider-logos'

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
          <GitHubLogo size={14} />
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
