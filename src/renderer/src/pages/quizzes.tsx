import { useState } from 'react'
import { moodleMessages } from '../features/accounts/accounts'
import { Button } from '../components/ui/button'
import { AcademicPage, CourseFilter } from '../features/academic/components'
import { openMoodle, useClock } from '../features/academic/hooks'
import { dateTime, quizStatus } from '../features/academic/status'

export default function Quizzes() {
  const now = useClock()
  const [courseId, setCourseId] = useState('')
  return (
    <AcademicPage title="Quizzes" section="quizzes">
      {({ data, account }) => {
        const courses = data.data?.snapshot.courses.items ?? []
        const names = new Map(courses.map(({ id, name }) => [id, name]))
        const quizzes = (data.data?.snapshot.quizzes.items ?? []).filter(
          (quiz) => !courseId || String(quiz.courseId) === courseId,
        )
        return (
          <>
            <CourseFilter courses={courses} value={courseId} onChange={setCourseId} />
            {quizzes.length ? (
              quizzes.map((quiz) => (
                <details key={quiz.id} className="connection-panel">
                  <summary>{quiz.name}</summary>
                  <p>
                    {names.get(quiz.courseId) ?? 'Course'} · {quizStatus(quiz, now)}
                  </p>
                  {quiz.detailError && <p className="notice">{moodleMessages[quiz.detailError]}</p>}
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
                      <dd>{quiz.attemptLimit === 0 ? 'Unlimited' : (quiz.attemptLimit ?? '—')}</dd>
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
                  {quiz.description && <p className="academic-description">{quiz.description}</p>}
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
                </details>
              ))
            ) : (
              <p className="notice">No quizzes in the selected courses.</p>
            )}
          </>
        )
      }}
    </AcademicPage>
  )
}
