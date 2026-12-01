import { useState } from 'react'
import type { CalendarEvent } from '../../../shared/academic'
import { Button } from '../components/ui/button'
import { AcademicPage, CourseFilter } from '../features/academic/components'
import { useClock } from '../features/academic/hooks'
import { ActivityRow, activityDay } from '../features/academic/records'

const formatter = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
})
const monthFormatter = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' })
type View = 'month' | 'week' | 'agenda'

function addDays(date: Date, days: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
}

function firstOfWeek(date: Date) {
  return addDays(date, -((date.getDay() + 6) % 7))
}

export default function Calendar() {
  const now = useClock()
  const [view, setView] = useState<View>('agenda')
  const [cursor, setCursor] = useState(() => new Date())
  const [courseId, setCourseId] = useState('')
  const month = new Date(cursor.getFullYear(), cursor.getMonth(), 1)
  const week = firstOfWeek(cursor)
  const first = view === 'month' ? firstOfWeek(month) : week
  const firstOfNextMonth = new Date(month.getFullYear(), month.getMonth() + 1, 1)
  const dayCount =
    view === 'week'
      ? 7
      : Math.round(
          (firstOfWeek(addDays(firstOfNextMonth, 6)).getTime() - first.getTime()) / 86_400_000,
        )

  function move(direction: number) {
    setCursor(
      view === 'month'
        ? new Date(month.getFullYear(), month.getMonth() + direction, 1)
        : addDays(cursor, direction * 7),
    )
  }

  return (
    <AcademicPage title="Calendar" section="events">
      {({ data }) => {
        const courses = data.data?.snapshot.courses.items ?? []
        const rows = (data.data?.snapshot.events.items ?? [])
          .filter((item) => !courseId || String(item.courseId) === courseId)
          .toSorted((a, b) => a.date - b.date)

        const coursesById = new Map(courses.map((course) => [course.id, course]))
        const days = new Map<number, CalendarEvent[]>()
        for (const event of rows) {
          const day = new Date(event.date * 1000).setHours(0, 0, 0, 0)
          const events = days.get(day)
          if (events) events.push(event)
          else days.set(day, [event])
        }

        return (
          <>
            <div className="filters">
              <CourseFilter courses={courses} value={courseId} onChange={setCourseId} />
              <label className="filter">
                View
                <select
                  className="field"
                  aria-label="View"
                  value={view}
                  onChange={(event) => {
                    const selected = event.target.value
                    if (selected === 'month' || selected === 'week' || selected === 'agenda')
                      setView(selected)
                  }}
                >
                  <option value="agenda">Agenda</option>
                  <option value="week">Week</option>
                  <option value="month">Month</option>
                </select>
              </label>
            </div>
            {view === 'agenda' ? (
              <div className="calendar-agenda">
                {days.size ? (
                  Array.from(days, ([day, events]) => (
                    <section
                      key={day}
                      className="content-group"
                      aria-label={activityDay(day / 1000, now)}
                    >
                      <div className="group-heading">
                        <h2>{activityDay(day / 1000, now)}</h2>
                        <span className="group-count">{events.length}</span>
                      </div>
                      <ul className="group-list">
                        {events.map((event) => (
                          <li key={event.id} className="activity-row">
                            <ActivityRow
                              name={event.name}
                              course={
                                event.courseId === undefined
                                  ? undefined
                                  : coursesById.get(event.courseId)
                              }
                              date={event.date}
                              now={now}
                            />
                          </li>
                        ))}
                      </ul>
                    </section>
                  ))
                ) : (
                  <p className="notice">No events in the selected courses.</p>
                )}
              </div>
            ) : (
              <section className="connection-panel" aria-label="Calendar grid">
                <div className="section-toolbar">
                  <h2>
                    {view === 'month'
                      ? monthFormatter.format(month)
                      : `${formatter.format(week)} – ${formatter.format(addDays(week, 6))}`}
                  </h2>
                  <div className="form-actions">
                    <Button type="button" variant="outline" onClick={() => move(-1)}>
                      Previous {view}
                    </Button>
                    <Button type="button" variant="outline" onClick={() => setCursor(new Date())}>
                      Today
                    </Button>
                    <Button type="button" variant="outline" onClick={() => move(1)}>
                      Next {view}
                    </Button>
                  </div>
                </div>
                <p>Dates outside Moodle’s synchronized window may have no cached events.</p>
                <ul className="calendar-grid">
                  {Array.from({ length: dayCount }, (_, i) => addDays(first, i)).map((day) => {
                    return (
                      <li
                        key={day.getTime()}
                        data-other-month={view === 'month' && day.getMonth() !== month.getMonth()}
                        data-today={day.toDateString() === new Date(now * 1000).toDateString()}
                      >
                        <strong>{formatter.format(day)}</strong>
                        {days.get(day.getTime())?.map((event) => (
                          <p key={event.id}>{event.name}</p>
                        ))}
                      </li>
                    )
                  })}
                </ul>
              </section>
            )}
          </>
        )
      }}
    </AcademicPage>
  )
}
