import {
  BookOpen,
  ChevronRight,
  ClipboardList,
  File,
  FileQuestion,
  FileText,
  Folder,
  Link2,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { CourseDot } from '../academic/records'

export const activityTypes = {
  assign: { label: 'Assignment', icon: ClipboardList },
  quiz: { label: 'Quiz', icon: FileQuestion },
  resource: { label: 'File', icon: File },
  url: { label: 'Link', icon: Link2 },
  page: { label: 'Page', icon: FileText },
  book: { label: 'Book', icon: BookOpen },
  label: { label: 'Text and media', icon: FileText },
  folder: { label: 'Files', icon: Folder },
}

export function activityType(type: string) {
  return activityTypes[type as keyof typeof activityTypes] ?? { label: type, icon: File }
}

export function ActivityBreadcrumbs({
  courseId,
  course,
  section,
  type,
}: {
  courseId: number
  course?: string
  section?: string
  type?: string
}) {
  return (
    <nav className="learning-breadcrumbs" aria-label="Course location">
      <Link to={course ? `/courses/${courseId}` : '/courses'} className="course-chip">
        {course && <CourseDot id={courseId} />}
        {course ?? 'Courses'}
      </Link>
      {[section, type && activityType(type).label].filter(Boolean).map((part, index) => (
        <span key={index}>
          <ChevronRight size={13} aria-hidden />
          {part}
        </span>
      ))}
    </nav>
  )
}

export function DetailFacts({
  items,
  className = '',
}: {
  items: [label: string, value: ReactNode][]
  className?: string
}) {
  return (
    <dl className={`learning-facts ${className}`}>
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  )
}
