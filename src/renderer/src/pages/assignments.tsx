import { useState } from 'react'
import { moodleMessages } from '../features/accounts/accounts'
import { Button } from '../components/ui/button'
import { AcademicPage, CourseFilter } from '../features/academic/components'
import { openMoodle, useClock } from '../features/academic/hooks'
import { assignmentStatus, dateTime } from '../features/academic/status'

export default function Assignments() {
  const now = useClock()
  const [courseId, setCourseId] = useState('')
  const [status, setStatus] = useState('')
  const [deadline, setDeadline] = useState('')
  return (
    <AcademicPage title="Assignments" section="assignments">
      {({ data, account }) => {
        const courses = data.data?.snapshot.courses.items ?? []
        const assignments = data.data?.snapshot.assignments.items ?? []
        const names = new Map(courses.map(({ id, name }) => [id, name]))
        const rows = assignments.map((item) => ({ item, label: assignmentStatus(item, now) }))
        const statuses = [...new Set(rows.map(({ label }) => label))].sort()
        const cutoff = now + 7 * 24 * 60 * 60
        const filtered = rows
          .filter(
            ({ item, label }) =>
              (!courseId || String(item.courseId) === courseId) &&
              (!status || status === label) &&
              (!deadline || (item.due && item.due >= now && item.due <= cutoff)),
          )
          .sort((a, b) => (a.item.due ?? Infinity) - (b.item.due ?? Infinity))
        return (
          <>
            <div className="filters">
              <CourseFilter courses={courses} value={courseId} onChange={setCourseId} />
              <label className="filter">
                Status
                <select
                  className="field"
                  aria-label="Status"
                  value={status}
                  onChange={(event) => setStatus(event.target.value)}
                >
                  <option value="">All statuses</option>
                  {statuses.map((label) => (
                    <option key={label}>{label}</option>
                  ))}
                </select>
              </label>
              <label className="filter">
                Deadline
                <select
                  className="field"
                  aria-label="Deadline"
                  value={deadline}
                  onChange={(event) => setDeadline(event.target.value)}
                >
                  <option value="">Any deadline</option>
                  <option value="week">Next 7 days</option>
                </select>
              </label>
            </div>
            {filtered.length ? (
              filtered.map(({ item, label }) => (
                <details key={item.id} className="connection-panel">
                  <summary>{item.name}</summary>
                  <p>
                    {names.get(item.courseId) ?? 'Course'} · {label}
                  </p>
                  {item.detailError && <p className="notice">{moodleMessages[item.detailError]}</p>}
                  <dl className="details-grid">
                    <div>
                      <dt>Opens</dt>
                      <dd>{dateTime(item.opens)}</dd>
                    </div>
                    <div>
                      <dt>Due</dt>
                      <dd>{dateTime(item.due)}</dd>
                    </div>
                    <div>
                      <dt>Maximum grade</dt>
                      <dd>{item.maxGrade ?? '—'}</dd>
                    </div>
                  </dl>
                  {item.instructions && <p className="academic-description">{item.instructions}</p>}
                  {item.attachments.length > 0 && (
                    <p>Attachments in Moodle · {item.attachments.join(', ')}</p>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void openMoodle(account?.id, 'module', item.moduleId)}
                  >
                    Open in Moodle
                  </Button>
                </details>
              ))
            ) : (
              <p className="notice">No assignments match the selected filters.</p>
            )}
          </>
        )
      }}
    </AcademicPage>
  )
}
