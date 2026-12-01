import {
  BookOpen,
  CalendarDays,
  ClipboardList,
  FileQuestion,
  GraduationCap,
  LayoutDashboard,
  CircleUserRound,
  Settings2,
} from 'lucide-react'
import { lazy, Suspense } from 'react'
import { Toaster } from 'sonner'
import { NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { WindowToolbar, useWindowState } from './components/window-toolbar'
import { useAcademic, useAcademicLifecycle, useClock } from './features/academic/hooks'
import { academicCounts } from './features/academic/status'
import { AccountSwitcher } from './features/accounts/account-switcher'
import { diagnosticsPath } from './features/accounts/diagnostics-route'
import { Overview } from './pages/overview'
import { usePreferences } from './preferences'

const Learning = lazy(() => import('./pages/learning'))
const Courses = lazy(() => import('./pages/courses'))
const Assignments = lazy(() => import('./pages/assignments'))
const Quizzes = lazy(() => import('./pages/quizzes'))
const Calendar = lazy(() => import('./pages/calendar'))
const Grades = lazy(() => import('./pages/grades'))
const Connections = lazy(() => import('./pages/connections'))
const Diagnostics = lazy(() => import('./pages/diagnostics'))
const Settings = lazy(() => import('./pages/settings'))

const navigationGroups = [
  {
    name: 'Library',
    links: [
      { name: 'Overview', to: '/', icon: LayoutDashboard, Page: Overview },
      { name: 'Courses', to: '/courses', icon: BookOpen, Page: Courses },
    ],
  },
  {
    name: 'Work',
    links: [
      { name: 'Assignments', to: '/assignments', icon: ClipboardList, Page: Assignments },
      { name: 'Quizzes', to: '/quizzes', icon: FileQuestion, Page: Quizzes },
      { name: 'Calendar', to: '/calendar', icon: CalendarDays, Page: Calendar },
      { name: 'Grades', to: '/grades', icon: GraduationCap, Page: Grades },
    ],
  },
  {
    name: 'App',
    links: [
      { name: 'Account', to: '/connections', icon: CircleUserRound, Page: Connections },
      { name: 'Settings', to: '/settings', icon: Settings2, Page: Settings },
    ],
  },
]
const destinations = navigationGroups.flatMap(({ links }) => links)

const macOS = navigator.userAgent.includes('Macintosh')

export function App() {
  useAcademicLifecycle()
  const appearance = usePreferences((state) => state.appearance)
  const collapsed = usePreferences((state) => state.sidebarCollapsed)
  const toggleSidebar = usePreferences((state) => state.toggleSidebar)
  const reduceMotion = usePreferences((state) => state.reduceMotion)
  const { accounts, account, data } = useAcademic()
  const now = useClock()
  const counts = academicCounts(data.data?.snapshot, now)
  const windowState = useWindowState()

  return (
    <>
      <div
        className="workspace"
        data-appearance={appearance}
        data-reduced-motion={reduceMotion}
        data-mac={macOS}
        data-fullscreen={windowState?.fullscreen ?? false}
      >
        <WindowToolbar state={windowState} collapsed={collapsed} toggleSidebar={toggleSidebar} />
        <div className="workspace-frame">
          <aside className="sidebar" hidden={collapsed}>
            <div className="sidebar-title">
              <img
                src={`${import.meta.env.BASE_URL}moodlepilot.png`}
                alt=""
                width={26}
                height={26}
              />
              <span>MoodlePilot</span>
            </div>
            <nav id="workspace-navigation" aria-label="Workspace">
              {navigationGroups.map(({ name, links }) => (
                <div key={name} className="nav-group">
                  <p className="nav-label">{name}</p>
                  {links.map(({ name, to, icon: Icon }) => {
                    const count =
                      to === '/assignments'
                        ? counts.assignments
                        : to === '/quizzes'
                          ? counts.quizzes
                          : undefined
                    return (
                      <NavLink
                        key={to}
                        to={to}
                        end={to !== '/courses' && to !== '/settings'}
                        aria-label={name}
                        title={name}
                      >
                        <Icon size={17} strokeWidth={1.8} aria-hidden />
                        <span>{name}</span>
                        {typeof count === 'number' && count > 0 && (
                          <span className="nav-count" aria-hidden>
                            {count}
                            {to === '/assignments' && counts.assignmentsPartial ? '+' : ''}
                          </span>
                        )}
                      </NavLink>
                    )
                  })}
                </div>
              ))}
            </nav>
            {account && accounts.data && (
              <AccountSwitcher active={account} entries={accounts.data.entries} />
            )}
          </aside>
          <main id="workspace-content">
            <Suspense
              fallback={
                <p className="page-view" role="status">
                  Loading workspace…
                </p>
              }
            >
              <Routes>
                {destinations.map(({ to, Page }) => (
                  <Route key={to} path={to} element={<Page />} />
                ))}
                <Route path="/courses/:courseId" element={<Courses />} />
                <Route path="/courses/:courseId/activity/:moduleId" element={<Learning />} />
                <Route path={diagnosticsPath} element={<Diagnostics />} />
                <Route path="*" element={<Navigate replace to="/" />} />
              </Routes>
            </Suspense>
          </main>
        </div>
      </div>
      <Toaster position="bottom-center" theme={appearance} />
    </>
  )
}
