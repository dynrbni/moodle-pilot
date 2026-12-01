import { load } from 'cheerio'
import { z } from 'zod'
import type { Account } from '../../../shared/accounts'
import type {
  AcademicData,
  Assignment,
  CalendarEvent,
  Course,
  GradeItem,
  Quiz,
} from '../../../shared/academic'
import { MoodleError } from './client'
import type { MoodleClient } from './client'
import type { SyncSettings } from '../../../shared/sync-settings'

const id = z.int().positive()
const time = z.int().optional()
const label = z.string()
const number = z.number().optional()
const bool = z.boolean().optional()
const rawCourse = z.object({
  id,
  fullname: label,
  shortname: label,
  summary: label.optional(),
  progress: number.nullable(),
  completed: bool,
  lastaccess: time,
})
const rawSections = z.array(
  z.object({
    id,
    name: label,
    uservisible: bool,
    modules: z.array(
      z.object({
        id,
        name: label,
        modname: label,
        uservisible: bool,
        description: label.optional(),
        availabilityinfo: label.optional(),
        completiondata: z.object({ state: z.int() }).optional(),
      }),
    ),
  }),
)
const rawFiles = z.array(z.object({ filename: label })).optional()
const rawAssignments = z.object({
  courses: z.array(
    z.object({
      assignments: z.array(
        z.object({
          id,
          course: id,
          cmid: id,
          name: label,
          activity: label.optional(),
          intro: label.optional(),
          introattachments: rawFiles,
          activityattachments: rawFiles,
          nosubmissions: z.int().optional(),
          allowsubmissionsfromdate: time,
          duedate: time,
          cutoffdate: time,
          grade: number,
        }),
      ),
    }),
  ),
})
const rawAssignmentStatus = z.object({
  lastattempt: z
    .object({
      submission: z.object({ status: label }).optional(),
      teamsubmission: z.object({ status: label }).optional(),
      extensionduedate: time,
      locked: bool,
    })
    .optional(),
  feedback: z.object({ gradefordisplay: label.optional() }).optional(),
})
const rawQuizzes = z.object({
  quizzes: z.array(
    z.object({
      id,
      course: id,
      coursemodule: id,
      name: label,
      intro: label.optional(),
      timeopen: time,
      timeclose: time,
      timelimit: number,
      attempts: number,
      grade: number,
      navmethod: label.optional(),
    }),
  ),
})
const rawQuizAttempts = z.object({
  attempts: z.array(z.object({ id, attempt: z.int(), state: label, timefinish: time })),
})
const rawEvents = z.object({
  events: z.array(
    z.object({
      id,
      name: label,
      timesort: z.int(),
      course: z.object({ id }).nullish(),
    }),
  ),
})
const rawGrades = z.object({
  usergrades: z.array(
    z.object({
      userid: id,
      gradeitems: z.array(
        z.object({
          id,
          itemname: label.nullish(),
          itemtype: label,
          gradeishidden: bool,
          graderaw: z.number().nullish(),
          gradeformatted: label.optional(),
          grademax: number,
          feedback: label.optional(),
        }),
      ),
    }),
  ),
})

function text(html?: string): string {
  if (!html) return ''
  const $ = load(html, {}, false)
  $('script, style, iframe, object, [hidden]').remove()
  $('br').replaceWith('\n')
  $('p,li,div').append('\n')
  return $.root().text().trim()
}

function positive(value: number | undefined) {
  return value && value > 0 ? value : undefined
}

function courseParams(courses: Course[]) {
  return Object.fromEntries(courses.map(({ id }, index) => [`courseids[${index}]`, String(id)]))
}

async function inBatches<T, R>(items: T[], task: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = []
  for (let index = 0; index < items.length; index += 3) {
    results.push(...(await Promise.all(items.slice(index, index + 3).map(task))))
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

  private async optional<T>(request: Promise<T>): Promise<T | undefined> {
    try {
      return await request
    } catch (error) {
      if (error instanceof MoodleError && ['denied', 'unavailable'].includes(error.code)) return
      throw error
    }
  }

  async courses(): Promise<Course[]> {
    const courses = await this.read(
      'core_enrol_get_users_courses',
      {
        userid: String(this.account.userId),
        returnusercount: '0',
      },
      z.array(rawCourse),
    )
    return inBatches(courses, async (course) => {
      const sections = this.supports('core_course_get_contents')
        ? await this.optional(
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
        : undefined
      return {
        id: course.id,
        name: course.fullname,
        shortName: course.shortname,
        summary: text(course.summary),
        progress: course.progress ?? undefined,
        completed: course.completed,
        lastAccess: positive(course.lastaccess),
        sections: sections
          ?.filter((section) => section.uservisible !== false)
          .map((section) => ({
            id: section.id,
            name: section.name,
            modules: section.modules.map((module) => ({
              id: module.id,
              name: module.name,
              type: module.modname,
              description: text(module.description),
              available: module.uservisible !== false,
              restriction: text(module.availabilityinfo),
              completed: module.completiondata
                ? [1, 2, 3].includes(module.completiondata.state)
                : undefined,
            })),
          })),
      }
    })
  }

  async assignments(courses: Course[]): Promise<Assignment[]> {
    if (!courses.length) return []
    const result = await this.read(
      'mod_assign_get_assignments',
      courseParams(courses),
      rawAssignments,
    )
    return inBatches(
      result.courses.flatMap(({ assignments }) => assignments),
      async (assignment) => {
        const detail = this.supports('mod_assign_get_submission_status')
          ? await this.optional(
              this.read(
                'mod_assign_get_submission_status',
                { assignid: String(assignment.id) },
                rawAssignmentStatus,
              ),
            )
          : undefined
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
          due: positive(attempt?.extensionduedate) ?? positive(assignment.duedate),
          closes: positive(assignment.cutoffdate),
          maxGrade: positive(assignment.grade),
          submissionsDisabled: assignment.nosubmissions === 1,
          status,
        }
      },
    )
  }

  async quizzes(courses: Course[]): Promise<Quiz[]> {
    if (!courses.length) return []
    const { quizzes } = await this.read(
      'mod_quiz_get_quizzes_by_courses',
      courseParams(courses),
      rawQuizzes,
    )
    return inBatches(quizzes, async (quiz) => {
      const attempts = this.supports('mod_quiz_get_user_attempts')
        ? await this.optional(
            this.read(
              'mod_quiz_get_user_attempts',
              { quizid: String(quiz.id), status: 'all' },
              rawQuizAttempts,
            ),
          )
        : undefined
      return {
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
        attempts: attempts?.attempts.map((attempt) => ({
          id: attempt.id,
          number: attempt.attempt,
          state: attempt.state,
          finished: positive(attempt.timefinish),
        })),
      }
    })
  }

  async events(): Promise<CalendarEvent[]> {
    const start = new Date()
    start.setMonth(start.getMonth() - 1, 1)
    start.setHours(0, 0, 0, 0)
    const end = new Date(start)
    end.setMonth(end.getMonth() + 4)
    const { events } = await this.read(
      'core_calendar_get_action_events_by_timesort',
      {
        timesortfrom: String(Math.floor(start.valueOf() / 1000)),
        timesortto: String(Math.floor(end.valueOf() / 1000)),
        limitnum: '200',
      },
      rawEvents,
    )
    return events.map((event) => ({
      id: event.id,
      name: event.name,
      courseId: event.course?.id,
      date: event.timesort,
    }))
  }

  async grades(courses: Course[]): Promise<GradeItem[]> {
    return (
      await inBatches(courses, async (course) => {
        const result = await this.optional(
          this.read(
            'gradereport_user_get_grade_items',
            {
              courseid: String(course.id),
              userid: String(this.account.userId),
            },
            rawGrades,
          ),
        )
        return (
          result?.usergrades
            .filter(({ userid }) => userid === this.account.userId)
            .flatMap(({ gradeitems }) =>
              gradeitems
                .filter((item) => !item.gradeishidden)
                .map((item) => ({
                  id: item.id,
                  courseId: course.id,
                  name:
                    item.itemname || (item.itemtype === 'course' ? 'Course total' : 'Grade item'),
                  grade: item.gradeformatted ? text(item.gradeformatted) : undefined,
                  maxGrade: item.grademax == null ? undefined : String(item.grademax),
                  feedback: text(item.feedback),
                })),
            ) ?? []
        )
      })
    ).flat()
  }
}

export const sectionMethods = {
  courses: 'core_enrol_get_users_courses',
  assignments: 'mod_assign_get_assignments',
  quizzes: 'mod_quiz_get_quizzes_by_courses',
  events: 'core_calendar_get_action_events_by_timesort',
  grades: 'gradereport_user_get_grade_items',
} satisfies Record<keyof AcademicData, string>
