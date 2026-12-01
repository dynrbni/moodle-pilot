import { useState } from 'react'
import { moodleMessages } from '../features/accounts/accounts'
import { Button } from '../components/ui/button'
import { AcademicPage, CourseFilter } from '../features/academic/components'
import { openMoodle, useClock } from '../features/academic/hooks'
import { ActivityDetails, SegmentedFilter } from '../features/academic/records'
import { assignmentStatus, dateTime } from '../features/academic/status'

const stages = ['All', 'To do', 'Overdue', 'Submitted'] as const
type Stage = (typeof stages)[number]

function completed(label: string) {
  return label === 'Submitted' || label === 'Graded'
}

function matchesStage(label: string, stage: Stage) {
  if (stage === 'Submitted') return completed(label)
  if (stage === 'Overdue') return label === 'Overdue'
  if (stage === 'To do') return ['Available', 'In progress', 'Upcoming'].includes(label)
  return true
}

export default function Assignments() {
  const now = useClock()
  const [courseId, setCourseId] = useState('')
  const [search, setSearch] = useState('')
  const [stage, setStage] = useState<Stage>('All')
  const [status, setStatus] = useState('')
  const [deadline, setDeadline] = useState('')
  return (
    <AcademicPage
      title="Assignments"
      section="assignments"
      search={{ label: 'Search assignments', value: search, onChange: setSearch }}
    >
      {({ data, account }) => {
        const courses = data.data?.snapshot.courses.items ?? []
        const assignments = data.data?.snapshot.assignments.items ?? []
        const courseById = new Map(courses.map((course) => [course.id, course]))
        const query = search.trim().toLocaleLowerCase()
        const rows = assignments.map((item) => ({ item, label: assignmentStatus(item, now) }))
        const statuses = [...new Set(rows.map(({ label }) => label))].sort()
        const cutoff = now + 7 * 24 * 60 * 60
        const filtered = rows
          .filter(
            ({ item, label }) =>
              (!courseId || String(item.courseId) === courseId) &&
              (status ? status === label : matchesStage(label, stage)) &&
              (!query ||
                `${item.name} ${courseById.get(item.courseId)?.name ?? ''}`
                  .toLocaleLowerCase()
                  .includes(query)) &&
              (!deadline || (item.due && item.due >= now && item.due <= cutoff)),
          )
          .sort((a, b) => (a.item.due ?? Infinity) - (b.item.due ?? Infinity))
        const groups = [
          { name: 'Overdue', rows: filtered.filter(({ label }) => label === 'Overdue') },
          {
            name: 'This week',
            rows: filtered.filter(
              ({ item, label }) =>
                !completed(label) &&
                label !== 'Overdue' &&
                item.due !== undefined &&
                item.due >= now &&
                item.due <= cutoff,
            ),
          },
          {
            name: 'Later',
            rows: filtered.filter(
              ({ item, label }) =>
                !completed(label) &&
                label !== 'Overdue' &&
                item.due !== undefined &&
                item.due > cutoff,
            ),
          },
          {
            name: 'Other assignments',
            rows: filtered.filter(
              ({ item, label }) =>
                !completed(label) &&
                label !== 'Overdue' &&
                (item.due === undefined || item.due < now),
            ),
          },
          { name: 'Submitted', rows: filtered.filter(({ label }) => completed(label)) },
        ]
        return (
          <>
            <div className="filter-toolbar">
              <SegmentedFilter
                label="Assignment status"
                options={stages}
                value={status ? undefined : stage}
                onChange={(value) => {
                  setStage(value)
                  setStatus('')
                }}
              />
              <details className="advanced-filters">
                <summary>
                  Filters
                  {(courseId || deadline || status) && (
                    <span className="filter-dot" aria-label="active" />
                  )}
                </summary>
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
              </details>
            </div>
            {filtered.length ? (
              groups.map(
                (group) =>
                  group.rows.length > 0 && (
                    <section key={group.name} className="content-group" aria-label={group.name}>
                      <div className="group-heading">
                        <h2>{group.name}</h2>
                        <span className="group-count">{group.rows.length}</span>
                      </div>
                      <div className="group-list">
                        {group.rows.map(({ item, label }) => (
                          <ActivityDetails
                            key={item.id}
                            name={item.name}
                            course={courseById.get(item.courseId)}
                            status={label}
                            tone={
                              completed(label)
                                ? 'success'
                                : label === 'Overdue'
                                  ? 'danger'
                                  : undefined
                            }
                            now={now}
                            date={item.due}
                          >
                            {item.detailError && (
                              <p className="notice">{moodleMessages[item.detailError]}</p>
                            )}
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
                            {item.instructions && (
                              <p className="academic-description">{item.instructions}</p>
                            )}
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
                          </ActivityDetails>
                        ))}
                      </div>
                    </section>
                  ),
              )
            ) : (
              <p className="notice">No assignments match the selected filters.</p>
            )}
          </>
        )
      }}
    </AcademicPage>
  )
}
