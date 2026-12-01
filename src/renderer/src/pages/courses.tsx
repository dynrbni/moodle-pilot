import '../styles/learning.css'
import { ArrowLeft, ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CourseCard, CourseDot, Progress } from '../features/academic/records'
import { AcademicPage } from '../features/academic/components'
import { CompletionButton, CourseExtras } from '../features/learning/course-extras'
import { activityType } from '../features/learning/detail'
import { dateTime } from '../features/academic/status'
import { nativeActivityTypes } from '../../../shared/learning'
import { moodleMessages } from '../features/accounts/accounts'
import { Button } from '../components/ui/button'

export default function Courses() {
  const { courseId } = useParams()
  const [search, setSearch] = useState('')
  return (
    <AcademicPage
      title={courseId ? 'Course details' : 'Courses'}
      section="courses"
      leading={
        courseId && (
          <Button asChild variant="outline" size="icon">
            <Link to="/courses" aria-label="Back to courses">
              <ArrowLeft size={15} aria-hidden />
            </Link>
          </Button>
        )
      }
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
              <header className="course-hero">
                <span className="course-chip">
                  <CourseDot id={course.id} />
                  {course.shortName}
                </span>
                <h2>{course.name}</h2>
                <div className="course-hero-meta">
                  {course.sections && <span>{course.sections.length} sections</span>}
                  {course.sections && (
                    <span>
                      {course.sections.reduce(
                        (count, section) => count + section.modules.length,
                        0,
                      )}{' '}
                      activities
                    </span>
                  )}
                  {course.completed === true && <span>Course complete</span>}
                </div>
                {course.summary && <p className="academic-description">{course.summary}</p>}
                {course.progress !== undefined && (
                  <div className="course-detail-progress">
                    <Progress value={course.progress} label="Course completion" />
                    <span>{Math.round(course.progress)}% complete</span>
                  </div>
                )}
              </header>
              {account?.capabilities.includes('core_enrol_get_users_courses') && (
                <CourseExtras
                  key={account.id + ':' + course.id}
                  account={account.id}
                  course={course.id}
                />
              )}
              {deadlineList.length > 0 && (
                <details className="course-section">
                  <summary>
                    <ChevronDown size={15} aria-hidden />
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
                    <details open key={section.id} className="course-section">
                      <summary>
                        <ChevronDown size={15} aria-hidden />
                        <strong>{section.name}</strong>
                        <span>
                          {section.modules.length} activities
                          {section.visible === false ? ' · Hidden from learners' : ''}
                        </span>
                      </summary>
                      {section.summary && (
                        <p className="course-section-description">{section.summary}</p>
                      )}
                      {!section.modules.length && (
                        <p className="course-section-description">No activities in this section.</p>
                      )}
                      <ul className="record-list">
                        {section.modules.map((module) => {
                          const { label, icon: Icon } = activityType(module.type)
                          const path =
                            module.available &&
                            nativeActivityTypes.some((type) => type === module.type)
                              ? `/courses/${course.id}/activity/${module.id}`
                              : undefined
                          return (
                            <li
                              key={module.id}
                              className={path ? 'course-activity-row' : undefined}
                            >
                              <div className="learning-file-label">
                                <span className="activity-icon">
                                  <Icon size={16} aria-hidden />
                                </span>
                                <div>
                                  {path ? (
                                    <Link
                                      className="course-activity-link"
                                      to={path}
                                      aria-label={`Open ${module.name}`}
                                    >
                                      <strong>{module.name}</strong>
                                    </Link>
                                  ) : (
                                    <strong>{module.name}</strong>
                                  )}
                                  <p>
                                    {label}
                                    {module.completed ? ' · Complete' : ''}
                                  </p>
                                  {!module.available && (
                                    <p>{module.restriction || 'Restricted in Moodle'}</p>
                                  )}
                                </div>
                              </div>
                              {module.available && !path && (
                                <small>
                                  {module.type === 'url'
                                    ? 'External link'
                                    : 'Native access unavailable'}
                                </small>
                              )}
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
                          )
                        })}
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
