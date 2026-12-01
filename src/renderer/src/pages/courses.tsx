import '../styles/learning.css'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CourseCard, Progress } from '../features/academic/records'
import { AcademicPage } from '../features/academic/components'
import { CompletionButton, CourseExtras } from '../features/learning/course-extras'
import { dateTime } from '../features/academic/status'
import { nativeActivityTypes } from '../../../shared/learning'
import { moodleMessages } from '../features/accounts/accounts'
import { Button } from '../components/ui/button'

const labels: Record<string, string> = {
  assign: 'Assignment',
  quiz: 'Quiz',
  resource: 'File',
  url: 'Link',
  page: 'Page',
  book: 'Book',
  label: 'Text and media',
  folder: 'Files',
}

export default function Courses() {
  const { courseId } = useParams()
  const [search, setSearch] = useState('')
  return (
    <AcademicPage
      title={courseId ? 'Course details' : 'Courses'}
      section="courses"
      search={
        courseId ? undefined : { label: 'Search courses', value: search, onChange: setSearch }
      }
    >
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
          const deadlineList = [
            ...(data.data?.snapshot.assignments.items ?? [])
              .filter((item) => item.courseId === course.id)
              .map((item) => ({ ...item, date: item.due })),
            ...(data.data?.snapshot.quizzes.items ?? [])
              .filter((item) => item.courseId === course.id)
              .map((item) => ({ ...item, date: item.closes })),
          ]
            .filter((item) => item.date && item.date >= Date.now() / 1000)
            .sort((a, b) => (a.date ?? 0) - (b.date ?? 0))
          return (
            <>
              <div className="section-toolbar">
                <h2>{course.name}</h2>
                <Button variant="outline" asChild>
                  <Link to="/courses">All courses</Link>
                </Button>
              </div>
              {account?.capabilities.includes('core_enrol_get_users_courses') && (
                <CourseExtras
                  key={account.id + ':' + course.id}
                  account={account.id}
                  course={course.id}
                />
              )}
              {course.summary && <p className="academic-description">{course.summary}</p>}
              {course.completed === true && <p>Course complete</p>}
              {course.progress !== undefined && (
                <div className="course-detail-progress">
                  <Progress value={course.progress} label="Course completion" />
                  <span>{Math.round(course.progress)}% complete</span>
                </div>
              )}
              {deadlineList.length > 0 && (
                <details className="connection-panel course-section">
                  <summary>
                    <strong>Upcoming deadlines</strong>
                    <span>{deadlineList.length}</span>
                  </summary>
                  <ul className="record-list">
                    {deadlineList.map((item) => (
                      <li key={item.moduleId}>
                        <Link to={`/courses/${course.id}/activity/${item.moduleId}`}>
                          {item.name}
                        </Link>
                        <span>{dateTime(item.date)}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {course.contentsError && (
                <p role="status" className="notice">
                  {course.sections ? 'Saved course contents · ' : ''}
                  {moodleMessages[course.contentsError]}
                </p>
              )}
              {course.sections?.length
                ? course.sections.map((section) => (
                    <details open key={section.id} className="connection-panel course-section">
                      <summary>
                        <strong>{section.name}</strong>
                        <span>
                          {section.modules.length} activities
                          {section.visible === false ? ' · Hidden from learners' : ''}
                        </span>
                      </summary>
                      {section.summary && <p className="academic-description">{section.summary}</p>}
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
                            {module.available &&
                              (nativeActivityTypes.some((type) => type === module.type) ? (
                                <Button variant="outline" asChild>
                                  <Link
                                    to={`/courses/${course.id}/activity/${module.id}`}
                                    aria-label={`Open ${module.name}`}
                                  >
                                    Open
                                  </Link>
                                </Button>
                              ) : (
                                <small>
                                  {module.type === 'url'
                                    ? 'External link'
                                    : 'Native access unavailable'}
                                </small>
                              ))}
                            {module.available &&
                              module.completionTracking === 1 &&
                              account?.capabilities.includes(
                                'core_completion_update_activity_completion_status_manually',
                              ) && (
                                <CompletionButton
                                  key={account.id}
                                  account={account.id}
                                  course={course.id}
                                  module={module.id}
                                  completed={module.completed === true}
                                />
                              )}
                          </li>
                        ))}
                      </ul>
                    </details>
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
        return visible.length ? (
          <ul className="course-grid">
            {visible.map((course) => (
              <CourseCard key={course.id} course={course} />
            ))}
          </ul>
        ) : (
          <p className="notice">
            {query ? 'No courses match this search.' : 'Moodle returned no enrolled courses.'}
          </p>
        )
      }}
    </AcademicPage>
  )
}
