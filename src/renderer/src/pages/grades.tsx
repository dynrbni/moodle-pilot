import { useState } from 'react'
import { AcademicPage, CourseFilter } from '../features/academic/components'
import { CourseDot, Progress } from '../features/academic/records'

function gradeProgress(grade: string | undefined, maximum: string | undefined) {
  if (!grade?.trim() || !maximum?.trim()) return undefined
  const value = Number(grade)
  const max = Number(maximum)
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) return undefined
  return Math.min(100, Math.max(0, (value / max) * 100))
}

export default function Grades() {
  const [courseId, setCourseId] = useState('')
  return (
    <AcademicPage title="Grades" section="grades">
      {({ data }) => {
        const courses = data.data?.snapshot.courses.items ?? []
        const grades = data.data?.snapshot.grades.items ?? []
        const shown = courses.filter(
          ({ id }) =>
            (!courseId || String(id) === courseId) && grades.some((grade) => grade.courseId === id),
        )
        return (
          <>
            <CourseFilter courses={courses} value={courseId} onChange={setCourseId} />
            {shown.length ? (
              shown.map((course) => (
                <section className="content-group" key={course.id} aria-label={course.name}>
                  <div className="group-heading">
                    <CourseDot id={course.id} />
                    <h2>{course.name}</h2>
                  </div>
                  <ul className="group-list grade-list">
                    {grades
                      .filter(({ courseId }) => courseId === course.id)
                      .map((grade) => {
                        const progress = gradeProgress(grade.grade, grade.maxGrade)
                        return (
                          <li className="grade-row" key={grade.id}>
                            <div>
                              <strong>{grade.name}</strong>
                              {progress !== undefined && (
                                <Progress
                                  label={`${grade.name} grade percentage`}
                                  value={progress}
                                />
                              )}
                              {grade.feedback && (
                                <p className="academic-description">{grade.feedback}</p>
                              )}
                            </div>
                            <span className="grade-score">
                              {grade.grade && grade.grade !== '-' ? grade.grade : 'Ungraded'}
                              {grade.maxGrade ? ` / ${grade.maxGrade}` : ''}
                            </span>
                          </li>
                        )
                      })}
                  </ul>
                </section>
              ))
            ) : (
              <p className="notice">No grade items are available for the selected courses.</p>
            )}
          </>
        )
      }}
    </AcademicPage>
  )
}
