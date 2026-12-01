import { z } from 'zod'
import type { Course } from '../../../shared/academic'
import { MoodleError } from './client'
import { decimal, flag, integer, optionalText, remoteId, timestamp } from './response-values'
import { moodleText } from './moodle-text'

export const enrollmentMethods = [
  'core_enrol_get_users_courses',
  'core_course_get_enrolled_courses_by_timeline_classification',
] as const

const rawCourse = z
  .object({
    id: remoteId,
    fullname: optionalText,
    displayname: optionalText,
    shortname: optionalText,
    summary: optionalText,
    progress: decimal,
    completed: flag,
    lastaccess: timestamp,
  })
  .refine(
    ({ fullname, displayname, shortname }) =>
      Boolean(fullname?.trim() || displayname?.trim() || shortname?.trim()),
    {
      path: ['fullname'],
      message: 'Expected a course name.',
    },
  )

const listResponse = z.array(rawCourse)
const timelineResponse = z.object({ courses: listResponse, nextoffset: integer })
const pageSize = 100

type Read = <T>(method: string, params: Record<string, string>, schema: z.ZodType<T>) => Promise<T>
type Timeline = 'allincludinghidden' | 'inprogress' | 'future' | 'past' | 'hidden'

function normalize(course: z.infer<typeof rawCourse>, timeline?: Course['timeline']): Course {
  return {
    id: course.id,
    name:
      moodleText(course.fullname) || moodleText(course.displayname) || moodleText(course.shortname),
    shortName: moodleText(course.shortname),
    summary: moodleText(course.summary),
    progress:
      course.progress !== undefined && course.progress >= 0 && course.progress <= 100
        ? course.progress
        : undefined,
    completed: course.completed,
    lastAccess: course.lastaccess && course.lastaccess > 0 ? course.lastaccess : undefined,
    timeline,
  }
}

async function timelineCourses(read: Read, classification: Timeline) {
  const courses: Course[] = []
  let offset = 0
  // Moodle counts scanned enrollments in nextoffset, including those filtered out of this page.
  for (let page = 0; page < 1000; page++) {
    const result = await read(
      enrollmentMethods[1],
      {
        classification,
        limit: String(pageSize),
        offset: String(offset),
      },
      timelineResponse,
    )
    courses.push(
      ...result.courses.map((course) =>
        normalize(course, classification === 'allincludinghidden' ? undefined : classification),
      ),
    )
    if (result.nextoffset === offset || result.nextoffset === 0) return courses
    if (result.nextoffset < offset) throw new MoodleError('response_schema')
    offset = result.nextoffset
  }
  throw new MoodleError('response_schema')
}

export async function readEnrolledCourses(
  read: Read,
  userId: number,
  capabilities: string[],
): Promise<Course[]> {
  if (capabilities.includes(enrollmentMethods[0])) {
    try {
      return (
        await read(
          enrollmentMethods[0],
          { userid: String(userId), returnusercount: '0' },
          listResponse,
        )
      ).map((course) => normalize(course))
    } catch (error) {
      if (
        !(error instanceof MoodleError) ||
        !['unsupported', 'unsupported_version'].includes(error.code)
      )
        throw error
    }
  }
  if (!capabilities.includes(enrollmentMethods[1])) throw new MoodleError('unsupported')

  try {
    return await timelineCourses(read, 'allincludinghidden')
  } catch (error) {
    if (!(error instanceof MoodleError) || error.code !== 'invalid_parameters') throw error
  }

  const courses = new Map<number, Course>()
  for (const classification of ['inprogress', 'future', 'past', 'hidden'] as const) {
    try {
      for (const course of await timelineCourses(read, classification)) {
        if (!courses.has(course.id)) courses.set(course.id, course)
      }
    } catch (error) {
      if (
        classification !== 'hidden' ||
        !(error instanceof MoodleError) ||
        error.code !== 'invalid_parameters'
      )
        throw error
    }
  }
  return [...courses.values()]
}
