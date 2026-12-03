import {
  BookOpen,
  Brain,
  CalendarDays,
  ClipboardList,
  FileQuestion,
  GraduationCap,
  LayoutDashboard,
  CircleUserRound,
  Settings2,
} from 'lucide-react'
import { lazy, Suspense, useRef } from 'react'
import { WorkspaceToaster } from './components/workspace-toaster'
import { Link, Navigate, Route, Routes, useLocation, useMatch } from 'react-router-dom'
import { WindowToolbar, useWindowState } from './components/window-toolbar'
import { PageSkeleton } from './components/loading'
import type { LoadingPage } from './components/loading'
import { Page } from './components/page'
import { useAcademic, useAcademicLifecycle, useClock } from './features/academic/hooks'
import { academicCounts } from './features/academic/status'
import { AccountSwitcher } from './features/accounts/account-switcher'
import { diagnosticsPath } from './features/accounts/diagnostics-route'
import { Overview } from './pages/overview'
import { usePreferences } from './preferences'
import { Announcements } from './features/platform/announcements'

const Learning = lazy(() => import('./pages/learning'))
const Courses = lazy(() => import('./pages/courses'))
const Assignments = lazy(() => import('./pages/assignments'))
const Quizzes = lazy(() => import('./pages/quizzes'))
const Calendar = lazy(() => import('./pages/calendar'))
const Grades = lazy(() => import('./pages/grades'))
const Connections = lazy(() => import('./pages/connections'))
const Diagnostics = lazy(() => import('./pages/diagnostics'))
const Settings = lazy(() => import('./pages/settings'))
const AiConfiguration = lazy(() => import('./pages/ai-configuration'))
const Profile = lazy(() => import('./pages/profile'))
const CloudPractice = lazy(() => import('./pages/cloud-practice'))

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
    name: 'Intelligence',
    links: [{ name: 'AI Configuration', to: '/ai', icon: Brain, Page: AiConfiguration }],
  },
  {
    name: 'App',
    links: [
      { name: 'Moodle Connections', to: '/connections', icon: CircleUserRound, Page: Connections },
      { name: 'Settings', to: '/settings', icon: Settings2, Page: Settings },
    ],
  },
]
const destinations = navigationGroups.flatMap(({ links }) => links)
const routeSkeletons: Record<string, LoadingPage> = {
  '/': 'overview',
  '/courses': 'courses',
  '/assignments': 'assignments',
  '/quizzes': 'quizzes',
  '/calendar': 'events',
  '/grades': 'grades',
  '/connections': 'accounts',
  '/settings': 'settings',
  '/ai': 'settings',
  [diagnosticsPath]: 'accounts',
}

const macOS = navigator.userAgent.includes('Macintosh')

export function App() {
  useAcademicLifecycle()
  const content = useRef<HTMLElement>(null)
  const appearance = usePreferences((state) => state.appearance)
  const collapsed = usePreferences((state) => state.sidebarCollapsed)
  const toggleSidebar = usePreferences((state) => state.toggleSidebar)
  const reduceMotion = usePreferences((state) => state.reduceMotion)
  const { accounts, account, data } = useAcademic()
  const now = useClock()
  const snapshot = data.data?.snapshot
  const counts = academicCounts(snapshot, now)
  const { pathname } = useLocation()
  const activity = useMatch('/courses/:courseId/activity/:moduleId')
  const courseDetail = useMatch('/courses/:courseId')
  const loadingPage = activity
    ? 'activity'
    : courseDetail
      ? 'course'
      : (routeSkeletons[pathname] ?? 'overview')
  const loadingTitle = activity
    ? 'Course activities'
    : courseDetail
      ? 'Course details'
      : (destinations.find(({ to }) => to === pathname)?.name ?? 'Workspace')
  const moduleId = Number(activity?.params.moduleId)
  const courseId = Number(activity?.params.courseId)
  const hasActivity = (items: { courseId: number; moduleId: number }[] | undefined) =>
    items?.some((item) => item.courseId === courseId && item.moduleId === moduleId)
  const activitySection = hasActivity(snapshot?.quizzes.items)
    ? '/quizzes'
    : hasActivity(snapshot?.assignments.items)
      ? '/assignments'
      : undefined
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
        <div className="workspace-frame" data-sidebar-collapsed={collapsed}>
          <div className="sidebar-slot">
            <aside className="sidebar">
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
                        <Link
                          key={to}
                          to={to}
                          aria-current={
                            pathname === to ||
                            activitySection === to ||
                            (!activitySection &&
                              to === '/courses' &&
                              pathname.startsWith('/courses/')) ||
                            (to === '/settings' && pathname.startsWith('/settings/'))
                              ? 'page'
                              : undefined
                          }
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
                        </Link>
                      )
                    })}
                  </div>
                ))}
              </nav>
              {account && accounts.data && (
                <AccountSwitcher
                  active={account}
                  entries={accounts.data.entries}
                  collapsed={collapsed}
                />
              )}
            </aside>
          </div>
          <main id="workspace-content" ref={content}>
            <Announcements />
            <Suspense
              fallback={
                <Page title={loadingTitle}>
                  <PageSkeleton kind={loadingPage} />
                </Page>
              }
            >
              <Routes>
                {destinations.map(({ to, Page }) => (
                  <Route
                    key={to}
                    path={to === '/courses' ? '/courses/:courseId?' : to}
                    element={<Page />}
                  />
                ))}
                <Route path="/courses/:courseId/activity/:moduleId" element={<Learning />} />
                <Route path={diagnosticsPath} element={<Diagnostics />} />
                <Route path="/settings/profile" element={<Profile />} />
                <Route path="/ai/practice" element={<CloudPractice />} />
                <Route path="*" element={<Navigate replace to="/" />} />
              </Routes>
            </Suspense>
          </main>
        </div>
      </div>
      <WorkspaceToaster appearance={appearance} reduceMotion={reduceMotion} content={content} />
    </>
  )
}
