import { useQuery } from '@tanstack/react-query'
import { HardDrive, Info, Monitor, Network } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '../components/ui/button'
import { diagnosticsPath } from '../features/accounts/diagnostics-route'
import { AcademicCacheActions, SynchronizationSettings } from '../features/academic/settings'
import { SyncBar } from '../features/academic/components'
import { useAccounts } from '../features/accounts/accounts'
import { CacheLimit } from '../features/learning/cache-settings'
import { Page } from '../components/page'
import { SettingsPanel } from '../components/settings-panel'
import { appearances, usePreferences } from '../preferences'
import { AccountSettings } from '../features/platform/profile'
import { notify } from '../notifications'

export default function Settings() {
  const appearance = usePreferences((state) => state.appearance)
  const setAppearance = usePreferences((state) => state.setAppearance)
  const reduceMotion = usePreferences((state) => state.reduceMotion)
  const setReduceMotion = usePreferences((state) => state.setReduceMotion)
  const sidebarCollapsed = usePreferences((state) => state.sidebarCollapsed)
  const toggleSidebar = usePreferences((state) => state.toggleSidebar)
  const accounts = useAccounts()
  const account = accounts.data?.entries.find((entry) => entry.id === accounts.data?.activeId)
  const { data: info } = useQuery({
    queryKey: ['app-info'],
    queryFn: () => window.moodlePilot.getAppInfo(),
    staleTime: Infinity,
    retry: false,
  })
  const connected = account?.session === 'saved' || account?.session === 'temporary'

  return (
    <Page title="Settings" actions={<SyncBar />}>
      <div className="preferences-layout">
        <AccountSettings />
        <SettingsPanel
          id="settings-appearance"
          title="Appearance"
          description="How MoodlePilot looks and feels on this device."
          icon={<Monitor size={17} />}
        >
          <fieldset className="preferences-row">
            <legend className="sr-only">Theme</legend>
            <span aria-hidden>
              <strong>Theme</strong>
              <small>Follow the system appearance or choose a theme.</small>
            </span>
            <div className="theme-options">
              {appearances.map((option) => (
                <label key={option}>
                  <input
                    type="radio"
                    name="theme"
                    checked={appearance === option}
                    onChange={() => setAppearance(option)}
                  />
                  <span>{option}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <label className="preferences-row">
            <span>
              <strong>Reduce motion</strong>
              <small>Turn off interface transitions and animations.</small>
            </span>
            <input
              className="toggle"
              type="checkbox"
              checked={reduceMotion}
              onChange={(event) => setReduceMotion(event.target.checked)}
            />
          </label>
          <label className="preferences-row">
            <span>
              <strong>Collapse sidebar</strong>
              <small>Give the current page more space.</small>
            </span>
            <input
              className="toggle"
              type="checkbox"
              checked={sidebarCollapsed}
              onChange={toggleSidebar}
            />
          </label>
        </SettingsPanel>
        <SynchronizationSettings />
        {account && (
          <SettingsPanel
            id="settings-storage"
            title="Storage"
            description="Cached Moodle content on this device."
            icon={<HardDrive size={17} />}
          >
            <div className="preferences-body">
              <CacheLimit account={account.id} />
            </div>
            <div className="preferences-footer">
              <AcademicCacheActions account={account.id} />
            </div>
          </SettingsPanel>
        )}
        <SettingsPanel
          id="settings-connection"
          title="Connection"
          description="The active Moodle site for this workspace."
          icon={<Network size={17} />}
        >
          <div className="preferences-row">
            <span>
              <strong>{account?.institution ?? 'No Moodle connection selected'}</strong>
              {account && (
                <small>
                  {new URL(account.server).host}
                  {account.moodleRelease ? ` · Moodle ${account.moodleRelease}` : ''}
                </small>
              )}
            </span>
            {account && (
              <span className="ai-config-status" data-tone={connected ? 'success' : 'warning'}>
                {connected ? 'Connected' : 'Sign-in required'}
              </span>
            )}
          </div>
          <div className="preferences-footer">
            <Button asChild variant="outline">
              <Link to="/connections">Manage connections</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to={diagnosticsPath}>Diagnostics</Link>
            </Button>
          </div>
        </SettingsPanel>
        <SettingsPanel
          id="settings-about"
          title="About"
          description="Version and build details."
          icon={<Info size={17} />}
        >
          <div className="preferences-row">
            <span>
              <strong>Version</strong>
              <small>
                {info?.electron
                  ? `Electron ${info.electron} · ${info.arch}`
                  : 'MoodlePilot desktop'}
              </small>
            </span>
            <span>{info?.version ? `v${info.version}` : 'Unavailable'}</span>
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                void window.moodlePilot
                  .runWindowCommand('releases')
                  .catch(() => notify('error', 'Could not open GitHub releases.'))
              }
            >
              Check for updates
            </Button>
          </div>
          <div className="preferences-footer">
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                void window.moodlePilot
                  .runWindowCommand('repository')
                  .catch(() => notify('error', 'Could not open the repository.'))
              }
            >
              View repository
            </Button>
          </div>
        </SettingsPanel>
      </div>
    </Page>
  )
}
