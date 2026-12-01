import { z } from 'zod'
import type { Account, MoodleErrorCode } from '../../../shared/accounts'
import type {
  AcademicData,
  Assignment,
  CalendarEvent,
  Course,
  GradeItem,
  Quiz,
} from '../../../shared/academic'
import { MoodleError } from './client'
import { enrollmentMethods, readEnrolledCourses } from './course-list'
import { moodleText as text } from './moodle-text'
import type { MoodleClient } from './client'
import type { SyncSettings } from '../../../shared/sync-settings'
import { decimal, flag, integer, optionalText, remoteId, timestamp } from './response-values'

const label = z.string()
const rawSections = z.array(
  z.object({
    id: remoteId,
    name: label,
    summary: optionalText,
    visible: flag,
    uservisible: flag,
    modules: z.array(
      z.object({
        id: remoteId,
        name: label,
        modname: label,
        uservisible: flag,
        description: optionalText,
        availabilityinfo: optionalText,
        completion: timestamp,
        completiondata: z.object({ state: integer }).nullish(),
      }),
    ),
  }),
)
const rawFiles = z.array(z.object({ filename: label })).nullish()
const warnings = z.array(z.object({ warningcode: optionalText })).nullish()
const rawAssignments = z.object({
  warnings,
  courses: z.array(
    z.object({
      assignments: z.array(
        z.object({
          id: remoteId,
          course: remoteId,
          cmid: remoteId,
          name: label,
          activity: optionalText,
          intro: optionalText,
          introattachments: rawFiles,
          activityattachments: rawFiles,
          nosubmissions: flag,
          allowsubmissionsfromdate: timestamp,
          duedate: timestamp,
          cutoffdate: timestamp,
          grade: decimal,
        }),
      ),
    }),
  ),
})
const rawAssignmentStatus = z.object({
  lastattempt: z
    .object({
      submission: z.object({ status: optionalText }).nullish(),
      teamsubmission: z.object({ status: optionalText }).nullish(),
      extensionduedate: timestamp,
      locked: flag,
    })
    .nullish(),
  feedback: z.object({ gradefordisplay: optionalText }).nullish(),
})
const rawQuizzes = z.object({
  warnings,
  quizzes: z.array(
    z.object({
      id: remoteId,
      course: remoteId,
      coursemodule: remoteId,
      name: label,
      intro: optionalText,
      timeopen: timestamp,
      timeclose: timestamp,
      timelimit: decimal,
      attempts: decimal,
      grade: decimal,
      navmethod: optionalText,
    }),
  ),
})
const rawQuizAttempts = z.object({
  attempts: z.array(
    z.object({ id: remoteId, attempt: integer, state: label, timefinish: timestamp }),
  ),
})
const rawEvents = z.object({
  lastid: timestamp,
  events: z.array(
    z
      .object({
        id: remoteId,
        name: label,
        timesort: timestamp,
        timestart: timestamp,
        eventtype: optionalText,
        courseid: timestamp,
        course: z.object({ id: remoteId }).nullish(),
      })
      .refine((event) => (event.timesort ?? event.timestart) !== undefined),
  ),
})
const rawGrades = z.object({
  warnings,
  usergrades: z.array(
    z.object({
      userid: remoteId,
      gradeitems: z.array(
        z.object({
          id: remoteId,
          itemname: label.nullish(),
          itemtype: label,
          gradeishidden: flag,
          gradehiddenbydate: flag,
          gradeformatted: optionalText,
          grademax: decimal,
          feedback: optionalText,
        }),
      ),
    }),
  ),
})

function positive(value: number | undefined) {
  return value && value > 0 ? value : undefined
}

export interface ReadSet<T> {
  items: T[]
  issue?: MoodleErrorCode
  method?: string
  restricted?: number
  received?: number
}

type Item<T> = { item: T; issue?: MoodleErrorCode }

function collected<T>(result: Item<T>[], sourceIssue?: MoodleErrorCode): ReadSet<T> {
  return {
    items: result.map(({ item }) => item),
    issue: sourceIssue ?? result.find(({ issue }) => issue)?.issue,
  }
}

function useSaved(issue: MoodleErrorCode | undefined) {
  return issue && !['denied', 'unavailable', 'unsupported'].includes(issue)
}

async function inBatches<T, R>(items: T[], task: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = []
  for (let index = 0; index < items.length; index += 3) {
    const batch = await Promise.allSettled(items.slice(index, index + 3).map(task))
    for (const result of batch) {
      if (result.status === 'rejected') throw result.reason
      results.push(result.value)
    }
  }
  return results
}

export class AcademicReader {
  constructor(
    private readonly account: Account,
    private readonly client: MoodleClient,
    private readonly token: string,
    private readonly signal: AbortSignal,
    private readonly settings: SyncSettings,
  ) {}

  supports(method: string) {
    return this.account.capabilities.includes(method)
  }

  private read<T>(method: string, params: Record<string, string>, schema: z.ZodType<T>) {
    return this.client.read(this.token, method, params, schema, {
      signal: this.signal,
      retries: this.settings.readRetries,
      timeoutMs: this.settings.timeoutSeconds * 1000,
    })
  }

  private async item<T>(request: Promise<T>): Promise<{ data?: T; issue?: MoodleErrorCode }> {
    try {
      return { data: await request }
    } catch (error) {
      if (!(error instanceof MoodleError) || ['expired', 'cancelled'].includes(error.code))
        throw error
      return { issue: error.code }
    }
  }

  courses(): Promise<Course[]> {
    return readEnrolledCourses(this.read.bind(this), this.account.userId, this.account.capabilities)
  }

  async contents(courses: Course[], previous: Course[]): Promise<ReadSet<Course>> {
    const saved = new Map(previous.map((course) => [course.id, course.sections]))
    return collected(
      await inBatches(courses, async (course) => {
        const { data, issue } = await this.item(
          this.read(
            'core_course_get_contents',
            {
              courseid: String(course.id),
              'options[0][name]': 'excludecontents',
              'options[0][value]': '1',
            },
            rawSections,
          ),
        )
        const sections = data
          ?.filter((section) => section.uservisible !== false)
          .map((section) => ({
            id: section.id,
            name: text(section.name),
            summary: text(section.summary),
            visible: section.visible,
            modules: section.modules.map((module) => ({
              id: module.id,
              name: text(module.name),
              type: module.modname,
              description: text(module.description),
              available: module.uservisible !== false,
              restriction: text(module.availabilityinfo),
              completionTracking: module.completion,
              completed: module.completiondata
                ? [1, 2, 3].includes(module.completiondata.state)
                : undefined,
            })),
          }))
        return {
          item: {
            ...course,
            sections: sections ?? (useSaved(issue) ? saved.get(course.id) : undefined),
            contentsError: issue,
          },
          issue,
        }
      }),
    )
  }

  async assignments(previous: Assignment[], includeDetails = true): Promise<ReadSet<Assignment>> {
    const saved = new Map(previous.map((assignment) => [assignment.id, assignment]))
    const result = await this.read('mod_assign_get_assignments', {}, rawAssignments)
    const restrictions =
      result.warnings?.filter(({ warningcode }) => warningcode === '1' || warningcode === '2')
        .length ?? 0
    const assignments = collected(
      await inBatches(
        result.courses.flatMap(({ assignments }) => assignments),
        async (assignment) => {
          const { data: detail, issue } =
            includeDetails && this.supports('mod_assign_get_submission_status')
              ? await this.item(
                  this.read(
                    'mod_assign_get_submission_status',
                    { assignid: String(assignment.id) },
                    rawAssignmentStatus,
                  ),
                )
              : { issue: includeDetails ? ('unsupported' as const) : undefined }
          const old = useSaved(issue) ? saved.get(assignment.id) : undefined
          const attempt = detail?.lastattempt
          const submitted = attempt?.teamsubmission?.status ?? attempt?.submission?.status
          const published = detail?.feedback?.gradefordisplay
          const status =
            published && text(published) !== '-'
              ? 'graded'
              : submitted === 'submitted'
                ? 'submitted'
                : attempt?.locked
                  ? 'closed'
                  : submitted === 'draft' || submitted === 'reopened'
                    ? 'draft'
                    : attempt
                      ? 'new'
                      : undefined
          return {
            issue,
            item: {
              id: assignment.id,
              courseId: assignment.course,
              moduleId: assignment.cmid,
              name: assignment.name,
              instructions: [text(assignment.intro), text(assignment.activity)]
                .filter(Boolean)
                .join('\n\n'),
              attachments: [
                ...new Set(
                  [
                    ...(assignment.introattachments ?? []),
                    ...(assignment.activityattachments ?? []),
                  ].map(({ filename }) => filename),
                ),
              ],
              opens: positive(assignment.allowsubmissionsfromdate),
              due: positive(attempt?.extensionduedate) ?? old?.due ?? positive(assignment.duedate),
              closes: positive(assignment.cutoffdate),
              maxGrade: positive(assignment.grade),
              submissionsDisabled: assignment.nosubmissions === true,
              status: status ?? old?.status,
              detailError: issue,
            },
          }
        },
      ),
      restrictions ? 'denied' : result.warnings?.length ? 'partial_response' : undefined,
    )
    return {
      ...assignments,
      restricted: restrictions || undefined,
      method: 'mod_assign_get_assignments',
    }
  }

  async quizzes(previous: Quiz[], includeDetails = true): Promise<ReadSet<Quiz>> {
    const saved = new Map(previous.map((quiz) => [quiz.id, quiz.attempts]))
    const { quizzes, warnings } = await this.read('mod_quiz_get_quizzes_by_courses', {}, rawQuizzes)
    return collected(
      await inBatches(quizzes, async (quiz) => {
        const { data: attempts, issue } =
          includeDetails && this.supports('mod_quiz_get_user_attempts')
            ? await this.item(
                this.read(
                  'mod_quiz_get_user_attempts',
                  { quizid: String(quiz.id), status: 'all' },
                  rawQuizAttempts,
                ),
              )
            : { issue: includeDetails ? ('unsupported' as const) : undefined }
        return {
          issue,
          item: {
            id: quiz.id,
            courseId: quiz.course,
            moduleId: quiz.coursemodule,
            name: quiz.name,
            description: text(quiz.intro),
            opens: positive(quiz.timeopen),
            closes: positive(quiz.timeclose),
            timeLimit: quiz.timelimit,
            attemptLimit: quiz.attempts,
            maxGrade: positive(quiz.grade),
            navigation: quiz.navmethod,
            detailError: issue,
            attempts:
              attempts?.attempts.map((attempt) => ({
                id: attempt.id,
                number: attempt.attempt,
                state: attempt.state,
                finished: positive(attempt.timefinish),
              })) ?? (useSaved(issue) ? saved.get(quiz.id) : undefined),
          },
        }
      }),
      warnings?.length ? 'partial_response' : undefined,
    )
  }

  async events(getCourses: () => Promise<Course[]>): Promise<ReadSet<CalendarEvent>> {
    const start = new Date()
    start.setMonth(start.getMonth() - 1, 1)
    start.setHours(0, 0, 0, 0)
    const end = new Date(start)
    end.setMonth(end.getMonth() + 4)
    const from = String(Math.floor(start.valueOf() / 1000))
    const to = String(Math.floor(end.valueOf() / 1000))
    const eventMap = new Map<number, CalendarEvent>()
    const append = ({ events }: z.infer<typeof rawEvents>) => {
      for (const event of events) {
        const date = event.timesort ?? event.timestart
        if (date === undefined) continue
        eventMap.set(event.id, {
          id: event.id,
          name: text(event.name),
          courseId: event.course?.id ?? positive(event.courseid),
          date,
          type: event.eventtype,
        })
      }
    }

    let firstError: MoodleError | undefined
    if (this.supports(calendarMethods[0])) {
      let after: number | undefined
      try {
        for (let page = 0; page < 500; page++) {
          const result = await this.read(
            calendarMethods[0],
            {
              timesortfrom: from,
              timesortto: to,
              searchvalue: '',
              limitnum: '100',
              ...(after ? { aftereventid: String(after) } : {}),
            },
            rawEvents,
          )
          append(result)
          if (result.events.length < 100)
            return { items: [...eventMap.values()], method: calendarMethods[0] }
          if (!result.lastid || result.lastid === after) throw new MoodleError('response_schema')
          after = result.lastid
        }
        throw new MoodleError('response_schema')
      } catch (error) {
        if (
          !(error instanceof MoodleError) ||
          ![
            'unsupported',
            'unsupported_version',
            'invalid_parameters',
            'response_schema',
            'server',
          ].includes(error.code) ||
          after
        )
          throw error
        firstError = error
      }
    }

    if (!this.supports(calendarMethods[1])) throw firstError ?? new MoodleError('unsupported')
    const courses = await getCourses()
    append(
      await this.read(
        calendarMethods[1],
        {
          'options[timestart]': from,
          'options[timeend]': to,
          'options[ignorehidden]': '1',
          ...Object.fromEntries(
            courses.map(({ id }, index) => [`events[courseids][${index}]`, String(id)]),
          ),
        },
        rawEvents,
      ),
    )
    return { items: [...eventMap.values()], method: calendarMethods[1] }
  }

  async grades(courses: Course[], previous: GradeItem[]): Promise<ReadSet<GradeItem>> {
    const batches = await inBatches(courses, async (course) => {
      const { data, issue } = await this.item(
        this.read(
          'gradereport_user_get_grade_items',
          { courseid: String(course.id), userid: String(this.account.userId) },
          rawGrades,
        ),
      )
      if (!data)
        return {
          cached: true,
          issue,
          items: useSaved(issue) ? previous.filter((item) => item.courseId === course.id) : [],
        }
      const grades = data.usergrades.filter(({ userid }) => userid === this.account.userId)
      return {
        issue: data.warnings?.length ? ('partial_response' as const) : undefined,
        items: grades.flatMap(({ gradeitems }) =>
          gradeitems
            .filter((item) => !item.gradeishidden && !item.gradehiddenbydate)
            .map((item) => ({
              id: item.id,
              courseId: course.id,
              name:
                text(item.itemname) || (item.itemtype === 'course' ? 'Course total' : 'Grade item'),
              grade: item.gradeformatted ? text(item.gradeformatted) : undefined,
              maxGrade: item.grademax == null ? undefined : String(item.grademax),
              feedback: text(item.feedback),
            })),
        ),
      }
    })
    return {
      items: batches.flatMap(({ items }) => items),
      issue: batches.find(({ issue }) => issue)?.issue,
      received: batches.reduce(
        (total, batch) => total + (batch.cached ? 0 : batch.items.length),
        0,
      ),
      method: 'gradereport_user_get_grade_items',
    }
  }
}

export const calendarMethods = [
  'core_calendar_get_action_events_by_timesort',
  'core_calendar_get_calendar_events',
] as const

export const sectionMethods = {
  courses: enrollmentMethods,
  assignments: ['mod_assign_get_assignments'],
  quizzes: ['mod_quiz_get_quizzes_by_courses'],
  events: calendarMethods,
  grades: ['gradereport_user_get_grade_items'],
} as const satisfies Record<keyof AcademicData, readonly string[]>
