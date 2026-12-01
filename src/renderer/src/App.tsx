import { useQuery } from '@tanstack/react-query'
import {
  BookOpen,
  LayoutDashboard,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  Settings2,
} from 'lucide-react'
import { domAnimation, LazyMotion, MotionConfig } from 'motion/react'
import { lazy, Suspense } from 'react'
import { NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { Button } from './components/ui/button'
import { useAccounts } from './features/accounts/accounts'
import { Overview } from './pages/overview'
import { usePreferences } from './preferences'

const Connections = lazy(() => import('./pages/connections'))
const Settings = lazy(() => import('./pages/settings'))

const destinations = [
  { name: 'Overview', to: '/', icon: LayoutDashboard },
  { name: 'Connections', to: '/connections', icon: Plug },
  { name: 'Settings', to: '/settings', icon: Settings2 },
]

export function App() {
  const appearance = usePreferences((state) => state.appearance)
  const collapsed = usePreferences((state) => state.sidebarCollapsed)
  const toggleSidebar = usePreferences((state) => state.toggleSidebar)
  const reduceMotion = usePreferences((state) => state.reduceMotion)
  const info = useQuery({
    queryKey: ['app-info'],
    queryFn: () => window.moodlePilot.getAppInfo(),
    staleTime: Infinity,
    retry: false,
  })
  const accounts = useAccounts()
  const active = accounts.data?.entries.find(({ id }) => id === accounts.data?.activeId)
  const SidebarIcon = collapsed ? PanelLeftOpen : PanelLeftClose

  return (
    <MotionConfig reducedMotion={reduceMotion ? 'always' : 'user'}>
      <LazyMotion features={domAnimation} strict>
        <div className="workspace" data-appearance={appearance} data-reduced-motion={reduceMotion}>
          <aside className="sidebar" data-collapsed={collapsed}>
            <div className="sidebar-title">
              <BookOpen size={19} aria-hidden />
              <span>MoodlePilot</span>
            </div>
            <nav id="workspace-navigation" aria-label="Workspace">
              {destinations.map(({ name, to, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  end
                  aria-label={name}
                  title={collapsed ? name : undefined}
                >
                  <Icon size={18} aria-hidden />
                  <span>{name}</span>
                </NavLink>
              ))}
            </nav>
            {active && (
              <NavLink
                className="sidebar-account"
                to="/connections"
                aria-label={`Manage account for ${active.displayName}`}
              >
                <span className="avatar-initial" aria-hidden>
                  {Array.from(active.displayName)[0]?.toLocaleUpperCase()}
                </span>
                <span className="sidebar-account-name">{active.displayName}</span>
              </NavLink>
            )}
            <div className="sidebar-footer">
              <p role="status">
                {info.isPending
                  ? 'Reading version…'
                  : info.isError
                    ? 'Version unavailable'
                    : `Version ${info.data.version}`}
              </p>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                aria-controls="workspace-navigation"
                aria-expanded={!collapsed}
                onClick={toggleSidebar}
              >
                <SidebarIcon size={19} aria-hidden />
              </Button>
            </div>
          </aside>
          <main id="workspace-content">
            <Routes>
              <Route path="/" element={<Overview />} />
              <Route
                path="/connections"
                element={
                  <Suspense
                    fallback={
                      <p className="page" role="status">
                        Loading connections…
                      </p>
                    }
                  >
                    <Connections />
                  </Suspense>
                }
              />
              <Route
                path="/settings"
                element={
                  <Suspense
                    fallback={
                      <p className="page" role="status">
                        Loading settings…
                      </p>
                    }
                  >
                    <Settings />
                  </Suspense>
                }
              />
              <Route path="*" element={<Navigate replace to="/" />} />
            </Routes>
          </main>
        </div>
      </LazyMotion>
    </MotionConfig>
  )
}
