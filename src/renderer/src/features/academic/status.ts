import type { AcademicSnapshot, Assignment, Dataset, Quiz } from '../../../../shared/academic'

export function assignmentStatus(item: Assignment, now = Date.now() / 1000): string {
  if (item.status === 'graded') return 'Graded'
  if (item.status === 'submitted') return 'Submitted'
  if (item.opens && item.opens > now) return 'Upcoming'
  if (item.status === 'closed' || (item.closes && item.closes < now)) return 'Closed'
  if (item.submissionsDisabled) return 'No online submission'
  if (item.status === undefined) return 'Submission status unavailable'
  if (item.due && item.due < now) return 'Overdue'
  if (item.status === 'draft') return 'In progress'
  return 'Available'
}

export function quizStatus(item: Quiz, now = Date.now() / 1000): string {
  if (item.attempts?.some(({ state }) => ['inprogress', 'overdue'].includes(state)))
    return 'Attempt in progress'
  if (item.opens && item.opens > now) return 'Upcoming'
  const finished = item.attempts?.filter(({ state }) => state === 'finished').length ?? 0
  if (
    finished &&
    ((item.closes && item.closes < now) || (item.attemptLimit && finished >= item.attemptLimit))
  )
    return 'Completed'
  if (item.closes && item.closes < now) return 'Closed'
  if (item.timeLimit === undefined) return 'Access details unavailable'
  if (finished) return 'Attempt completed'
  if (item.attempts === undefined) return 'Attempt status unavailable'
  return 'Available'
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
export const dateTime = (seconds: number | undefined) =>
  seconds ? dateFormat.format(seconds * 1000) : '—'

export function hasAcademicData(dataset: Dataset<unknown[]> | undefined) {
  return (
    dataset?.state === 'ready' ||
    dataset?.state === 'partial' ||
    (dataset?.state === 'error' && dataset.updatedAt !== undefined)
  )
}

export function academicCounts(snapshot: AcademicSnapshot | undefined, now: number) {
  const assignments = snapshot?.assignments
  const quizzes = snapshot?.quizzes

  return {
    assignments:
      hasAcademicData(assignments) &&
      assignments?.state !== 'partial' &&
      assignments?.items.every(({ status }) => status !== undefined)
        ? assignments.items.filter((item) =>
            ['Available', 'In progress', 'Overdue'].includes(assignmentStatus(item, now)),
          ).length
        : undefined,
    quizzes:
      hasAcademicData(quizzes) &&
      quizzes?.state !== 'partial' &&
      quizzes?.items.every(({ attempts }) => attempts !== undefined)
        ? quizzes.items.filter((item) => quizStatus(item, now) === 'Available').length
        : undefined,
  }
}
