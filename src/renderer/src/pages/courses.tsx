import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { AcademicPage } from '../features/academic/components'
import { openMoodle } from '../features/academic/hooks'
import { moodleMessages } from '../features/accounts/accounts'
import { Button } from '../components/ui/button'

const labels: Record<string, string> = {
  assign: 'Assignment',
  quiz: 'Quiz',
  resource: 'File',
  url: 'Link',
  page: 'Page',
  folder: 'Files',
}

export default function Courses() {
  const { courseId } = useParams()
  const [search, setSearch] = useState('')
  return (
    <AcademicPage title={courseId ? 'Course details' : 'Courses'} section="courses">
      {({ data, account }) => {
        const courses = data.data?.snapshot.courses.items ?? []
        if (courseId) {
          const course = courses.find(({ id }) => String(id) === courseId)
          if (!course)
            return (
              <p className="notice">
                This course is unavailable. <Link to="/courses">Back to courses</Link>
              </p>
            )
          return (
            <>
              <div className="section-toolbar">
                <h2>{course.name}</h2>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void openMoodle(account?.id, 'course', course.id)}
                >
                  Open in Moodle
                </Button>
              </div>
              {course.summary && <p className="academic-description">{course.summary}</p>}
              {course.progress !== undefined && <p>{Math.round(course.progress)}% complete</p>}
              {course.contentsError && (
                <p role="status" className="notice">
                  {course.sections ? 'Saved course contents · ' : ''}
                  {moodleMessages[course.contentsError]}
                </p>
              )}
              {course.sections?.length
                ? course.sections.map((section) => (
                    <section key={section.id} className="connection-panel">
                      <h3>{section.name}</h3>
                      {!section.modules.length && <p>No activities in this section.</p>}
                      <ul className="record-list">
                        {section.modules.map((module) => (
                          <li key={module.id}>
                            <div>
                              <strong>{module.name}</strong>
                              <p>
                                {labels[module.type] ?? module.type}
                                {module.completed ? ' · Complete' : ''}
                              </p>
                              {!module.available && (
                                <p>{module.restriction || 'Restricted in Moodle'}</p>
                              )}
                            </div>
                            {module.available && (
                              <Button
                                type="button"
                                variant="outline"
                                onClick={() => void openMoodle(account?.id, 'module', module.id)}
                              >
                                Open in Moodle
                              </Button>
                            )}
                          </li>
                        ))}
                      </ul>
                    </section>
                  ))
                : !course.contentsError && (
                    <p className="notice">No course sections are available.</p>
                  )}
            </>
          )
        }
        const query = search.trim().toLocaleLowerCase()
        const visible = courses.filter((course) =>
          `${course.name} ${course.shortName}`.toLocaleLowerCase().includes(query),
        )
        return (
          <>
            <label className="filter">
              Search courses
              <input
                className="field"
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            {visible.length === 0 ? (
              <p className="notice">
                {search ? 'No courses match this search.' : 'Moodle returned no enrolled courses.'}
              </p>
            ) : (
              <ul className="record-list connection-panel">
                {visible.map((course) => (
                  <li key={course.id}>
                    <div>
                      <Link to={`/courses/${course.id}`}>{course.name}</Link>
                      <p>{course.shortName}</p>
                    </div>
                    {course.progress !== undefined && (
                      <span>{Math.round(course.progress)}% complete</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </>
        )
      }}
    </AcademicPage>
  )
}
