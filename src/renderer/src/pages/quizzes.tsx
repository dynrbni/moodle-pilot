import { useState } from 'react'
import { moodleMessages } from '../features/accounts/accounts'
import { Button } from '../components/ui/button'
import { AcademicPage, CourseFilter } from '../features/academic/components'
import { openMoodle, useClock } from '../features/academic/hooks'
import { ActivityDetails, SegmentedFilter } from '../features/academic/records'
import { dateTime, quizStatus } from '../features/academic/status'

const stages = ['All', 'Available', 'Completed'] as const
type Stage = (typeof stages)[number]

export default function Quizzes() {
  const now = useClock()
  const [search, setSearch] = useState('')
  const [stage, setStage] = useState<Stage>('All')
  const [courseId, setCourseId] = useState('')
  return (
    <AcademicPage
      title="Quizzes"
      section="quizzes"
      search={{ label: 'Search quizzes', value: search, onChange: setSearch }}
    >
      {({ data, account }) => {
        const courses = data.data?.snapshot.courses.items ?? []
        const courseById = new Map(courses.map((course) => [course.id, course]))
        const query = search.trim().toLocaleLowerCase()
        const quizzes = (data.data?.snapshot.quizzes.items ?? [])
          .map((quiz) => ({ quiz, status: quizStatus(quiz, now) }))
          .filter(
            ({ quiz, status }) =>
              (!courseId || String(quiz.courseId) === courseId) &&
              (stage === 'All' ||
                (stage === 'Available'
                  ? ['Available', 'Attempt completed', 'Attempt in progress'].includes(status)
                  : status === 'Completed')) &&
              (!query ||
                `${quiz.name} ${courseById.get(quiz.courseId)?.name ?? ''}`
                  .toLocaleLowerCase()
                  .includes(query)),
          )
          .toSorted((a, b) => (a.quiz.closes ?? Infinity) - (b.quiz.closes ?? Infinity))
        const groups = [
          {
            name: 'Available',
            rows: quizzes.filter(({ status }) =>
              ['Available', 'Attempt completed', 'Attempt in progress'].includes(status),
            ),
          },
          { name: 'Upcoming', rows: quizzes.filter(({ status }) => status === 'Upcoming') },
          { name: 'Completed', rows: quizzes.filter(({ status }) => status === 'Completed') },
          {
            name: 'Other quizzes',
            rows: quizzes.filter(
              ({ status }) =>
                ![
                  'Available',
                  'Attempt completed',
                  'Attempt in progress',
                  'Upcoming',
                  'Completed',
                ].includes(status),
            ),
          },
        ]
        return (
          <>
            <div className="filter-toolbar">
              <SegmentedFilter
                label="Quiz status"
                options={stages}
                value={stage}
                onChange={setStage}
              />
              <details className="advanced-filters">
                <summary>
                  Filters{courseId && <span className="filter-dot" aria-label="active" />}
                </summary>
                <div className="filters">
                  <CourseFilter courses={courses} value={courseId} onChange={setCourseId} />
                </div>
              </details>
            </div>
            {quizzes.length ? (
              groups.map(
                (group) =>
                  group.rows.length > 0 && (
                    <section key={group.name} className="content-group" aria-label={group.name}>
                      <div className="group-heading">
                        <h2>{group.name}</h2>
                        <span className="group-count">{group.rows.length}</span>
                      </div>
                      <div className="group-list">
                        {group.rows.map(({ quiz, status }) => (
                          <ActivityDetails
                            key={quiz.id}
                            name={quiz.name}
                            course={courseById.get(quiz.courseId)}
                            status={status}
                            tone={status === 'Completed' ? 'success' : undefined}
                            date={status === 'Upcoming' ? quiz.opens : quiz.closes}
                            now={now}
                          >
                            {quiz.detailError && (
                              <p className="notice">{moodleMessages[quiz.detailError]}</p>
                            )}
                            <dl className="details-grid">
                              <div>
                                <dt>Opens</dt>
                                <dd>{dateTime(quiz.opens)}</dd>
                              </div>
                              <div>
                                <dt>Closes</dt>
                                <dd>{dateTime(quiz.closes)}</dd>
                              </div>
                              <div>
                                <dt>Attempts allowed</dt>
                                <dd>
                                  {quiz.attemptLimit === 0
                                    ? 'Unlimited'
                                    : (quiz.attemptLimit ?? '—')}
                                </dd>
                              </div>
                              <div>
                                <dt>Time limit</dt>
                                <dd>
                                  {quiz.timeLimit === 0
                                    ? 'None'
                                    : quiz.timeLimit === undefined
                                      ? '—'
                                      : `${Math.ceil(quiz.timeLimit / 60)} min`}
                                </dd>
                              </div>
                              <div>
                                <dt>Maximum grade</dt>
                                <dd>{quiz.maxGrade ?? '—'}</dd>
                              </div>
                              <div>
                                <dt>Navigation</dt>
                                <dd>
                                  {quiz.navigation === 'seq'
                                    ? 'Sequential'
                                    : quiz.navigation === 'free'
                                      ? 'Free'
                                      : '—'}
                                </dd>
                              </div>
                            </dl>
                            {quiz.description && (
                              <p className="academic-description">{quiz.description}</p>
                            )}
                            {quiz.attempts?.length ? (
                              <ul className="attempt-list">
                                {quiz.attempts.map((attempt) => (
                                  <li key={attempt.id}>
                                    Attempt {attempt.number} · {attempt.state}
                                    {attempt.finished ? ` · ${dateTime(attempt.finished)}` : ''}
                                  </li>
                                ))}
                              </ul>
                            ) : null}
                            <Button
                              type="button"
                              variant="outline"
                              onClick={() => void openMoodle(account?.id, 'module', quiz.moduleId)}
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
              <p className="notice">No quizzes match the selected filters.</p>
            )}
          </>
        )
      }}
    </AcademicPage>
  )
}
