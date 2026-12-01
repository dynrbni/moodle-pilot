import { useState } from 'react'
import { Button } from '../components/ui/button'
import { AcademicPage, CourseFilter } from '../features/academic/components'
import { dateTime } from '../features/academic/status'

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
              <section className="connection-panel" aria-labelledby="agenda-title">
                <h2 id="agenda-title">Moodle events</h2>
                {rows.length ? (
                  <ul className="record-list">
                    {rows.map((event) => (
                      <li key={event.id}>
                        <strong>{event.name}</strong>
                        <span>{dateTime(event.date)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>No events in the selected courses.</p>
                )}
              </section>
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
                    const start = day.getTime() / 1000
                    const end = addDays(day, 1).getTime() / 1000
                    return (
                      <li
                        key={day.getTime()}
                        data-other-month={view === 'month' && day.getMonth() !== month.getMonth()}
                      >
                        <strong>{formatter.format(day)}</strong>
                        {rows
                          .filter(({ date }) => date >= start && date < end)
                          .map((event) => (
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
