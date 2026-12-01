import { useState } from 'react'
import { AcademicPage, CourseFilter } from '../features/academic/components'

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
                <section className="connection-panel" key={course.id}>
                  <h2>{course.name}</h2>
                  <ul className="record-list">
                    {grades
                      .filter(({ courseId }) => courseId === course.id)
                      .map((grade) => (
                        <li key={grade.id}>
                          <div>
                            <strong>{grade.name}</strong>
                            {grade.feedback && (
                              <p className="academic-description">{grade.feedback}</p>
                            )}
                          </div>
                          <span>
                            {grade.grade && grade.grade !== '-' ? grade.grade : 'Ungraded'}
                            {grade.maxGrade ? ` / ${grade.maxGrade}` : ''}
                          </span>
                        </li>
                      ))}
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
