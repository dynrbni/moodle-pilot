import { Check, ChevronDown } from 'lucide-react'
import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { Course } from '../../../../shared/academic'
import { notify } from '../../notifications'

const courseColors = ['#5b7fd6', '#3f9a8a', '#c07848', '#a4629b', '#b18a27', '#6a8f5a']

export function CourseDot({ id }: { id: number }) {
  return (
    <span
      className="course-dot"
      style={
        { '--course-color': courseColors[Math.abs(id) % courseColors.length] } as CSSProperties
      }
      aria-hidden
    />
  )
}

export function Progress({ value, label }: { value: number; label: string }) {
  return <progress className="progress-track" aria-label={label} value={value} max={100} />
}

export function CourseCard({
  course,
  assignmentCount,
  quizCount,
}: {
  course: Course
  assignmentCount?: number
  quizCount?: number
}) {
  const progress = course.progress === undefined ? undefined : Math.round(course.progress)
  const counts = [
    assignmentCount !== undefined &&
      `${assignmentCount} assignment${assignmentCount === 1 ? '' : 's'}`,
    quizCount !== undefined && `${quizCount} quiz${quizCount === 1 ? '' : 'zes'}`,
  ].filter(Boolean)

  return (
    <li>
      <Link className="course-card" to={`/courses/${course.id}`} aria-label={course.name}>
        <span className="course-code">
          <CourseDot id={course.id} />
          {course.shortName}
        </span>
        <h3>{course.name}</h3>
        {course.summary && <p className="course-summary">{course.summary}</p>}
        <div className="course-card-footer">
          {progress !== undefined && (
            <Progress label={`${course.name} completion`} value={progress} />
          )}
          <div className="course-card-meta">
            <span>{progress === undefined ? 'Progress unavailable' : `${progress}% complete`}</span>
            {counts.length > 0 && <span>{counts.join(' · ')} open</span>}
          </div>
        </div>
      </Link>
    </li>
  )
}

const dayFormat = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
})
const timeFormat = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
const dayRelative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })

export function activityDay(seconds: number, now: number) {
  const date = new Date(seconds * 1000)
  const current = new Date(now * 1000)
  const day = (value: Date) =>
    Date.UTC(value.getFullYear(), value.getMonth(), value.getDate()) / 86_400_000
  const offset = day(date) - day(current)
  if (Math.abs(offset) > 1) return dayFormat.format(date)
  const relative = dayRelative.format(offset, 'day')
  return relative.charAt(0).toLocaleUpperCase() + relative.slice(1)
}

type ActivityProps = {
  name: string
  course?: { id: number; name: string }
  status?: string
  tone?: 'success' | 'danger' | 'warning'
  date?: number
  now: number
  expandable?: boolean
}

export function ActivityRow({ name, course, status, tone, date, now, expandable }: ActivityProps) {
  return (
    <>
      <span className="activity-marker" data-complete={tone === 'success'} aria-hidden>
        {tone === 'success' && <Check size={11} strokeWidth={3} />}
      </span>
      <span className="activity-name">
        <strong>{name}</strong>
        {course && (
          <small>
            <CourseDot id={course.id} />
            {course.name}
          </small>
        )}
      </span>
      {status && (
        <span className="activity-status" data-tone={tone}>
          {status}
        </span>
      )}
      {date !== undefined && (
        <time className="activity-date" dateTime={new Date(date * 1000).toISOString()}>
          <span>{activityDay(date, now)}</span>
          <small>{timeFormat.format(date * 1000)}</small>
        </time>
      )}
      {expandable && <ChevronDown className="activity-chevron" size={14} aria-hidden />}
    </>
  )
}

export function ActivityDetails({
  children,
  errorMessage,
  ...row
}: ActivityProps & { children: ReactNode; errorMessage?: string }) {
  return (
    <details
      className="activity-details"
      onToggle={(event) => {
        if (event.currentTarget.open && errorMessage) notify('error', errorMessage)
      }}
    >
      <summary className="activity-row">
        <ActivityRow {...row} expandable />
      </summary>
      <div className="activity-body">{children}</div>
    </details>
  )
}

export function SegmentedFilter<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: readonly T[]
  value: T | undefined
  onChange: (value: T) => void
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={value === option}
          onClick={() => onChange(option)}
        >
          {option}
        </button>
      ))}
    </div>
  )
}
