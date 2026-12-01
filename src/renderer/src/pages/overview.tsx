import { Link } from 'react-router-dom'
import type { AcademicSnapshot, CalendarEvent } from '../../../shared/academic'
import { Page } from '../components/page'
import { Button } from '../components/ui/button'
import { SyncBar } from '../features/academic/components'
import { useAcademic, useClock } from '../features/academic/hooks'
import { ActivityRow, CourseCard } from '../features/academic/records'
import {
  academicCounts,
  assignmentStatus,
  hasAcademicData,
  quizStatus,
} from '../features/academic/status'

function completedActivities(courses: AcademicSnapshot['courses']) {
  if (courses.state === 'partial' || !hasAcademicData(courses)) return undefined
  const completions = courses.items.flatMap(({ sections }) =>
    (sections ?? []).flatMap(({ modules }) =>
      modules.map(({ completed }) => completed).filter((completed) => completed !== undefined),
    ),
  )
  return courses.items.length && !completions.length
    ? undefined
    : completions.filter(Boolean).length
}

function eventPath(event: CalendarEvent, snapshot: AcademicSnapshot) {
  const course = snapshot.courses.items.find(({ id }) => id === event.courseId)
  if (!course) return undefined
  const quizzes = snapshot.quizzes.items.filter(({ courseId }) => courseId === course.id)
  const assignments = snapshot.assignments.items.filter(({ courseId }) => courseId === course.id)
  const module = course.sections
    ?.flatMap(({ modules }) => modules)
    .find(({ id }) => id === event.moduleId)
  if (module && !module.available) return undefined
  const quiz = quizzes.find(
    ({ id, moduleId }) =>
      event.activityType === 'quiz' && (moduleId === event.moduleId || id === event.activityId),
  )
  const assignment = assignments.find(
    ({ id, moduleId }) =>
      event.activityType === 'assign' && (moduleId === event.moduleId || id === event.activityId),
  )
  const fallback =
    !event.moduleId && !event.activityId
      ? [
          ...quizzes
            .filter(
              (item) =>
                (event.type === 'open'
                  ? item.opens
                  : event.type === 'close'
                    ? item.closes
                    : undefined) === event.date,
            )
            .map(({ moduleId }) => ({ moduleId, quiz: true })),
          ...assignments
            .filter((item) => event.type === 'due' && item.due === event.date)
            .map(({ moduleId }) => ({ moduleId, quiz: false })),
        ]
      : []
  const candidate = quiz
    ? { moduleId: quiz.moduleId, quiz: true }
    : assignment
      ? { moduleId: assignment.moduleId, quiz: false }
      : module && ['quiz', 'assign'].includes(module.type) && module.type === event.activityType
        ? { moduleId: module.id, quiz: module.type === 'quiz' }
        : fallback.length === 1
          ? fallback[0]
          : undefined
  if (
    !candidate ||
    course.sections?.some(({ modules }) =>
      modules.some(({ id, available }) => id === candidate.moduleId && !available),
    )
  )
    return undefined
  return `/courses/${course.id}/activity/${candidate.moduleId}${candidate.quiz ? '?resume=1' : ''}`
}

function OverviewData({ snapshot, now }: { snapshot: AcademicSnapshot; now: number }) {
  const counts = academicCounts(snapshot, now)
  const metrics = [
    {
      name: 'Enrolled courses',
      value: hasAcademicData(snapshot.courses) ? snapshot.courses.items.length : undefined,
      path: '/courses',
    },
    {
      name: 'Pending assignments',
      value: counts.assignments,
      partial: counts.assignmentsPartial,
      path: '/assignments',
    },
    { name: 'Available quizzes', value: counts.quizzes, path: '/quizzes' },
    {
      name: 'Completed activities',
      value: completedActivities(snapshot.courses),
      path: '/courses',
    },
  ]
  const courses = snapshot.courses.items
  const courseById = new Map(courses.map((course) => [course.id, course]))
  const deadlines = snapshot.events.items
    .filter((event) => event.date >= now)
    .toSorted((a, b) => a.date - b.date)
    .slice(0, 5)
  const recentCourses = courses
    .toSorted((a, b) => (b.lastAccess ?? 0) - (a.lastAccess ?? 0))
    .slice(0, 4)

  return (
    <>
      <ul className="overview-metrics" aria-label="Academic summary">
        {metrics.map(({ name, value, partial, path }) => (
          <li key={name}>
            <Link to={path}>
              <strong data-unavailable={value === undefined}>
                {value ?? '—'}
                {partial && <span aria-hidden>+</span>}
              </strong>
              <span>
                {name}
                {value === undefined && <span className="sr-only"> unavailable</span>}
                {partial && <small className="overview-metric-note">Partial Moodle data</small>}
              </span>
            </Link>
          </li>
        ))}
      </ul>

      <section className="content-group" aria-labelledby="due-next">
        <div className="group-heading">
          <h2 id="due-next">Due next</h2>
          <Link to="/calendar" aria-label="See all Moodle events">
            See all
          </Link>
        </div>
        {deadlines.length ? (
          <ul className="group-list">
            {deadlines.map((event) => {
              const path = eventPath(event, snapshot)
              const row = (
                <ActivityRow
                  name={event.name}
                  course={courseById.get(event.courseId ?? 0)}
                  date={event.date}
                  now={now}
                  status={event.date - now <= 86_400 ? 'Due soon' : undefined}
                  tone={event.date - now <= 86_400 ? 'warning' : undefined}
                />
              )
              return path ? (
                <li key={event.id}>
                  <Link
                    className="activity-row due-activity-link"
                    to={path}
                    aria-label={event.name}
                  >
                    {row}
                  </Link>
                </li>
              ) : (
                <li key={event.id} className="activity-row">
                  {row}
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="notice">
            {hasAcademicData(snapshot.events)
              ? 'No upcoming deadlines in the current Moodle data.'
              : 'Calendar data is unavailable.'}
          </p>
        )}
      </section>

      <section className="content-group" aria-labelledby="overview-courses">
        <div className="group-heading">
          <h2 id="overview-courses">Courses</h2>
          <Link to="/courses" aria-label="See all courses">
            See all
          </Link>
        </div>
        {recentCourses.length ? (
          <ul className="course-grid overview-course-grid">
            {recentCourses.map((course) => (
              <CourseCard
                key={course.id}
                course={course}
                assignmentCount={
                  counts.assignments === undefined || counts.assignmentsPartial
                    ? undefined
                    : snapshot.assignments.items.filter(
                        (item) =>
                          item.courseId === course.id &&
                          ['Available', 'In progress', 'Overdue'].includes(
                            assignmentStatus(item, now),
                          ),
                      ).length
                }
                quizCount={
                  counts.quizzes === undefined
                    ? undefined
                    : snapshot.quizzes.items.filter(
                        (item) =>
                          item.courseId === course.id && quizStatus(item, now) === 'Available',
                      ).length
                }
              />
            ))}
          </ul>
        ) : (
          <p className="notice">
            {hasAcademicData(snapshot.courses)
              ? 'Moodle returned no enrolled courses.'
              : 'Course data is unavailable.'}
          </p>
        )}
      </section>
    </>
  )
}

export function Overview() {
  const now = useClock()
  const { accounts, account, data } = useAcademic()
  const snapshot = data.data?.snapshot

  return (
    <Page title="Overview" actions={account && <SyncBar />}>
      {account ? (
        <>
          <div className="workspace-account section-toolbar">
            <div>
              <h2>Welcome, {account.displayName}</h2>
              <p className="muted">{account.institution}</p>
            </div>
            <Button asChild variant="outline">
              <Link to="/connections">Manage account</Link>
            </Button>
          </div>
          {data.isPending && (
            <p className="notice" role="status">
              Loading cached Moodle data…
            </p>
          )}
          {data.isError && (
            <p className="notice error-notice" role="alert">
              {data.error.message}
            </p>
          )}
          {snapshot && <OverviewData snapshot={snapshot} now={now} />}
        </>
      ) : (
        <section className="empty-panel" aria-labelledby="empty-title">
          <img src={`${import.meta.env.BASE_URL}moodlepilot.png`} alt="" width={48} height={48} />
          <h2 id="empty-title">Moodle workspace</h2>
          {accounts.isPending ? (
            <p role="status">Loading Moodle connection…</p>
          ) : accounts.isError ? (
            <p role="alert">{accounts.error.message}</p>
          ) : (
            <p>Connect your Moodle account with the Moodle Mobile Web Service.</p>
          )}
          <Button asChild>
            <Link to="/connections">Connect Moodle</Link>
          </Button>
        </section>
      )}
    </Page>
  )
}
