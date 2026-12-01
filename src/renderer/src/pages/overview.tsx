import { BookOpen } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { Dataset } from '../../../shared/academic'
import { Page } from '../components/page'
import { Button } from '../components/ui/button'
import { SyncBar } from '../features/academic/components'
import { useAcademic, useClock } from '../features/academic/hooks'
import { assignmentStatus, dateTime, quizStatus } from '../features/academic/status'

const countdownFormat = new Intl.RelativeTimeFormat(undefined, { numeric: 'always' })
function countdown(deadline: number, now: number) {
  const minutes = Math.ceil((deadline - now) / 60)
  if (minutes < 60) return countdownFormat.format(minutes, 'minute')
  if (minutes < 1440) return countdownFormat.format(Math.ceil(minutes / 60), 'hour')
  return countdownFormat.format(Math.ceil(minutes / 1440), 'day')
}

function hasData(dataset: Dataset<unknown[]> | undefined) {
  return (
    dataset?.state === 'ready' ||
    dataset?.state === 'partial' ||
    (dataset?.state === 'error' && dataset.updatedAt !== undefined)
  )
}

function count<T>(dataset: Dataset<T[]>, include: (item: T) => boolean = () => true) {
  if (!hasData(dataset)) return 'Unavailable'
  return dataset.items.filter(include).length
}

export function Overview() {
  const now = useClock()
  const { accounts, account, data } = useAcademic()
  const snapshot = data.data?.snapshot
  const metrics = snapshot
    ? [
        { name: 'Enrolled courses', value: count(snapshot.courses), path: '/courses' },
        {
          name: 'Pending assignments',
          value:
            snapshot.assignments.state === 'partial' ||
            snapshot.assignments.items.some(({ status }) => !status)
              ? 'Unavailable'
              : count(snapshot.assignments, (item) =>
                  ['Available', 'In progress', 'Overdue'].includes(assignmentStatus(item, now)),
                ),
          path: '/assignments',
        },
        {
          name: 'Available quizzes',
          value:
            snapshot.quizzes.state === 'partial' ||
            snapshot.quizzes.items.some(({ attempts }) => !attempts)
              ? 'Unavailable'
              : count(snapshot.quizzes, (item) => quizStatus(item, now) === 'Available'),
          path: '/quizzes',
        },
        {
          name: 'Reported activity completions',
          value:
            snapshot.courses.items.length &&
            !snapshot.courses.items.some((course) =>
              course.sections?.some(({ modules }) =>
                modules.some((module) => module.completed !== undefined),
              ),
            )
              ? 'Unavailable'
              : snapshot.courses.state === 'ready' ||
                  (snapshot.courses.state === 'error' && snapshot.courses.updatedAt)
                ? snapshot.courses.items
                    .flatMap((course) => course.sections ?? [])
                    .flatMap(({ modules }) => modules)
                    .filter(({ completed }) => completed).length
                : 'Unavailable',
          path: '/courses',
        },
      ]
    : []
  const deadlines = (snapshot?.events.items ?? [])
    .filter((event) => event.date >= now)
    .toSorted((a, b) => a.date - b.date)
    .slice(0, 5)
  const recent = (snapshot?.courses.items ?? [])
    .filter((course) => course.lastAccess)
    .toSorted((a, b) => (b.lastAccess ?? 0) - (a.lastAccess ?? 0))
    .slice(0, 4)

  return (
    <Page title="Overview">
      {account ? (
        <>
          <div className="section-toolbar">
            <div>
              <h2>Welcome, {account.displayName}</h2>
              <p className="muted">{account.institution}</p>
            </div>
            <Button asChild variant="outline">
              <Link to="/connections">Manage Moodle connection</Link>
            </Button>
          </div>
          <SyncBar />
          {data.isPending && <p role="status">Loading cached Moodle data…</p>}
          {data.isError && (
            <p className="notice error-notice" role="alert">
              {data.error.message}
            </p>
          )}
          {metrics.length > 0 && (
            <dl className="metrics">
              {metrics.map((metric) => (
                <div key={metric.name}>
                  <dt>
                    <Link to={metric.path}>{metric.name}</Link>
                  </dt>
                  <dd>{metric.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {snapshot && (
            <div className="overview-columns">
              <section className="connection-panel" aria-labelledby="deadlines">
                <h2 id="deadlines">Upcoming deadlines</h2>
                {deadlines.length ? (
                  <ul className="record-list">
                    {deadlines.map((event) => (
                      <li key={event.id}>
                        <strong>{event.name}</strong>
                        <span>
                          {dateTime(event.date)} · {countdown(event.date, now)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>
                    {hasData(snapshot.events)
                      ? 'No upcoming deadlines in the current Moodle data.'
                      : 'Calendar data is unavailable.'}
                  </p>
                )}
              </section>
              <section className="connection-panel" aria-labelledby="recent">
                <h2 id="recent">Recently accessed courses</h2>
                {recent.length ? (
                  <ul className="record-list">
                    {recent.map((course) => (
                      <li key={course.id}>
                        <Link to={`/courses/${course.id}`}>{course.name}</Link>
                        <span>{dateTime(course.lastAccess)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>
                    {hasData(snapshot.courses)
                      ? 'Moodle has reported no recent course access.'
                      : 'Recent course activity is unavailable.'}
                  </p>
                )}
              </section>
            </div>
          )}
        </>
      ) : (
        <section className="empty-panel" aria-labelledby="empty-title">
          <div className="empty-icon">
            <BookOpen size={24} aria-hidden />
          </div>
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
