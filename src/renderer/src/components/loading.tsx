import type { ReactNode } from 'react'
import { LoaderCircle } from 'lucide-react'
import { fileSize } from '../features/learning/files'

export function Spinner() {
  return <LoaderCircle className="loading-spinner" size={14} aria-hidden />
}

export function LoadingStatus({ children }: { children: ReactNode }) {
  return (
    <span className="inline-loading" role="status">
      <Spinner />
      {children}
    </span>
  )
}

export function LoadingProgress({
  label,
  value,
  total,
}: {
  label: string
  value?: number
  total?: number
}) {
  const measured = total !== undefined && total > 0 && value !== undefined
  return (
    <div className="loading-progress">
      <span role="status">
        {label}
        {value !== undefined && ` · ${fileSize(value)}`}
        {measured && ` of ${fileSize(total)}`}
      </span>
      <progress
        aria-label={label}
        value={measured ? value : undefined}
        max={measured ? total : undefined}
      />
    </div>
  )
}

export function Skeleton({
  width,
  size,
}: {
  width?: string
  size?: 'title' | 'area' | 'control' | 'circle' | 'tile'
}) {
  return <span className="skeleton" data-size={size} style={{ inlineSize: width }} />
}

export function LoadingRegion({
  label,
  children,
  className,
}: {
  label: string
  children: ReactNode
  className?: string
}) {
  return (
    <div className={className ? `loading-region ${className}` : 'loading-region'}>
      <span className="sr-only" role="status">
        {label}
      </span>
      <div className="skeleton-layout" aria-hidden="true" aria-busy="true">
        {children}
      </div>
    </div>
  )
}

function Facts({ count = 4 }: { count?: number }) {
  return (
    <div className="details-grid">
      {Array.from({ length: count }, (_, index) => (
        <div className="skeleton-lines" key={index}>
          <Skeleton width="6ch" />
          <Skeleton width="11ch" />
        </div>
      ))}
    </div>
  )
}

function Rows({
  kind = 'activity',
  count = 4,
}: {
  kind?: 'activity' | 'grade' | 'account'
  count?: number
}) {
  return (
    <ul className="group-list skeleton-rows" data-kind={kind}>
      {Array.from({ length: count }, (_, index) => (
        <li key={index}>
          {kind !== 'grade' && <Skeleton size="circle" />}
          <div className="skeleton-lines">
            <Skeleton width={index % 2 ? '52%' : '74%'} />
            <Skeleton width="36%" />
            {kind === 'grade' && <Skeleton width="60%" />}
          </div>
          <Skeleton width="9ch" />
        </li>
      ))}
    </ul>
  )
}

function CourseCards({ overview = false }: { overview?: boolean }) {
  return (
    <ul className={`course-grid${overview ? ' overview-course-grid' : ''}`}>
      {Array.from({ length: 4 }, (_, index) => (
        <li className="course-card skeleton-course" key={index}>
          <Skeleton width="8ch" />
          <Skeleton size="title" width={index % 2 ? '75%' : '85%'} />
          <Skeleton width="46%" />
          <Skeleton width="100%" />
        </li>
      ))}
    </ul>
  )
}

export type LoadingPage =
  | 'overview'
  | 'courses'
  | 'course'
  | 'assignments'
  | 'quizzes'
  | 'events'
  | 'grades'
  | 'accounts'
  | 'settings'
  | 'activity'
  | 'assignment'
  | 'quiz'

export function PageSkeleton({
  kind,
  label = 'Loading workspace…',
}: {
  kind: LoadingPage
  label?: string
}) {
  return (
    <LoadingRegion label={label}>
      {kind === 'overview' && (
        <>
          <ul className="overview-metrics skeleton-metrics">
            {Array.from({ length: 4 }, (_, index) => (
              <li className="skeleton-lines" key={index}>
                <Skeleton size="title" width="4ch" />
                <Skeleton width="12ch" />
              </li>
            ))}
          </ul>
          <section className="content-group">
            <div className="group-heading">
              <Skeleton width="14ch" size="title" />
            </div>
            <Rows count={2} />
          </section>
          <section className="content-group">
            <div className="group-heading">
              <Skeleton width="10ch" size="title" />
            </div>
            <CourseCards overview />
          </section>
        </>
      )}
      {kind === 'courses' && <CourseCards />}
      {kind === 'course' && (
        <>
          <div className="group-list skeleton-panel">
            <Skeleton width="9ch" />
            <Skeleton width="46%" size="title" />
            <Facts count={2} />
          </div>
          <section className="content-group">
            <div className="group-heading">
              <Skeleton width="20ch" size="title" />
            </div>
            <Rows />
          </section>
        </>
      )}
      {(kind === 'assignments' || kind === 'quizzes' || kind === 'events') && (
        <>
          <div className="section-toolbar skeleton-toolbar">
            <Skeleton width="24ch" size="control" />
            <Skeleton width="11ch" size="control" />
          </div>
          {Array.from({ length: 2 }, (_, index) => (
            <section className="content-group" key={index}>
              <div className="group-heading">
                <Skeleton width={kind === 'events' ? '14ch' : '21ch'} size="title" />
              </div>
              <Rows count={index === 0 ? 3 : 2} />
            </section>
          ))}
        </>
      )}
      {kind === 'grades' && (
        <section className="content-group">
          <div className="group-heading">
            <Skeleton width="22ch" size="title" />
            <Skeleton width="7ch" />
          </div>
          <Rows kind="grade" />
        </section>
      )}
      {kind === 'accounts' && (
        <section>
          <div className="group-heading">
            <Skeleton width="18ch" size="title" />
            <Skeleton width="15ch" size="control" />
          </div>
          <Rows kind="account" count={2} />
        </section>
      )}
      {kind === 'settings' && (
        <div className="settings-section">
          {Array.from({ length: 4 }, (_, index) => (
            <div className="setting-row" key={index}>
              <Skeleton width="19ch" />
              <Skeleton width="5ch" size="control" />
            </div>
          ))}
        </div>
      )}
      {(kind === 'activity' || kind === 'assignment' || kind === 'quiz') && (
        <>
          {kind === 'activity' && (
            <div className="group-list skeleton-panel">
              <Skeleton size="title" width="42%" />
              <Skeleton width="25%" />
            </div>
          )}
          <div className="group-list skeleton-panel">
            <Facts count={kind === 'quiz' ? 6 : 4} />
          </div>
          <div className="group-list skeleton-panel">
            <Skeleton size="title" width="16ch" />
            <Skeleton width="91%" />
            <Skeleton width="66%" />
            {kind === 'assignment' && <Skeleton size="area" />}
          </div>
          {kind === 'quiz' && <Rows count={2} />}
        </>
      )}
    </LoadingRegion>
  )
}

export function QuizQuestionSkeleton({ summary = false }: { summary?: boolean }) {
  return (
    <LoadingRegion label={summary ? 'Loading submission summary…' : 'Loading quiz questions…'}>
      <div className="quiz-layout quiz-loading">
        <div className="quiz-main">
          <section className="quiz-question group-list">
            <div className="quiz-question-heading">
              <Skeleton width="12ch" size="title" />
              <Skeleton width="8ch" />
            </div>
            <div className="quiz-question-body skeleton-lines">
              <Skeleton width="94%" />
              <Skeleton width="68%" />
              {Array.from({ length: 4 }, (_, index) => (
                <div className="skeleton-answer" key={index}>
                  <Skeleton size="circle" />
                  <Skeleton width={index % 2 ? '62%' : '76%'} />
                </div>
              ))}
            </div>
          </section>
          <div className="learning-toolbar quiz-page-actions">
            <Skeleton width="12ch" size="control" />
          </div>
        </div>
        <aside className="quiz-side">
          <section className="quiz-navigation group-list skeleton-panel">
            <Skeleton width="12ch" size="title" />
            <div>
              {Array.from({ length: 10 }, (_, index) => (
                <Skeleton size="tile" key={index} />
              ))}
            </div>
            <Skeleton width="80%" />
          </section>
        </aside>
      </div>
    </LoadingRegion>
  )
}

export function DocumentSkeleton({
  kind = 'document',
}: {
  kind?: 'document' | 'pdf' | 'sheet' | 'slides' | 'image'
}) {
  return (
    <LoadingRegion
      label={kind === 'pdf' ? 'Rendering PDF page…' : 'Preparing preview…'}
      className="document-loading"
    >
      <div className="skeleton-document" data-kind={kind}>
        {kind === 'sheet' ? (
          <Rows kind="grade" count={6} />
        ) : (
          <>
            <Skeleton size="title" width="61%" />
            <Skeleton width="90%" />
            <Skeleton width="78%" />
            <Skeleton size="area" />
            <Skeleton width="86%" />
          </>
        )}
      </div>
    </LoadingRegion>
  )
}
