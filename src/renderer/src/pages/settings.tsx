import { Link } from 'react-router-dom'
import { Button } from '../components/ui/button'
import { diagnosticsPath } from '../features/accounts/diagnostics-route'
import { SynchronizationSettings } from '../features/academic/settings'
import { Page } from '../components/page'
import { appearances, usePreferences } from '../preferences'
import { AccountSettings } from '../features/platform/profile'

export default function Settings() {
  const appearance = usePreferences((state) => state.appearance)
  const setAppearance = usePreferences((state) => state.setAppearance)
  const reduceMotion = usePreferences((state) => state.reduceMotion)
  const setReduceMotion = usePreferences((state) => state.setReduceMotion)
  const sidebarCollapsed = usePreferences((state) => state.sidebarCollapsed)
  const toggleSidebar = usePreferences((state) => state.toggleSidebar)

  return (
    <Page title="Settings">
      <SynchronizationSettings
        theme={
          <fieldset className="setting-row">
            <legend className="sr-only">Theme</legend>
            <span aria-hidden>Theme</span>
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
        }
      >
        <label className="setting-row">
          Reduce motion
          <input
            className="toggle"
            type="checkbox"
            checked={reduceMotion}
            onChange={(event) => setReduceMotion(event.target.checked)}
          />
        </label>
        <label className="setting-row sidebar-width-setting">
          Collapse sidebar
          <input
            className="toggle"
            type="checkbox"
            checked={sidebarCollapsed}
            onChange={toggleSidebar}
          />
        </label>
      </SynchronizationSettings>
      <AccountSettings />
      <section className="connection-panel settings-links" aria-labelledby="moodle-connections">
        <div className="section-toolbar">
          <h2 id="moodle-connections">Moodle Connections</h2>
          <Button asChild variant="outline">
            <Link to={diagnosticsPath}>Diagnostics</Link>
          </Button>
        </div>
      </section>
    </Page>
  )
}
