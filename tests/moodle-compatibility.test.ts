import { describe, expect, it } from 'vitest'
import type { Account } from '../src/shared/accounts'
import { defaultSyncSettings } from '../src/shared/sync-settings'
import { AcademicReader } from '../src/main/services/moodle/academic'
import { MoodleClient } from '../src/main/services/moodle/client'
import { startMoodleFixture } from './fixtures/moodle'

async function reader(fixture: Awaited<ReturnType<typeof startMoodleFixture>>) {
  const client = new MoodleClient(fixture.url, true)
  const { token, site } = await client.signIn({
    username: 'fixture-learner',
    password: 'synthetic classroom pass',
  })
  const account: Account = {
    id: 'fixture-account',
    server: fixture.url,
    username: site.username,
    institution: site.sitename,
    displayName: site.fullname ?? site.username,
    capabilities: site.functions.map(({ name }) => name),
    userId: site.userid,
  }
  return new AcademicReader(
    account,
    client,
    token,
    new AbortController().signal,
    defaultSyncSettings,
  )
}

describe('Moodle academic compatibility', () => {
  it('accepts nullable and omitted fields, keeps resource IDs typed, and uses the remote user ID', async () => {
    const fixture = await startMoodleFixture({ variant: true })
    try {
      const academic = await reader(fixture)
      const courses = await academic.courses()
      expect(courses).toMatchObject([{ id: 7, name: 'Fixture Biology', completed: false }])
      expect(courses[0]?.lastAccess).toBeUndefined()
      const grades = await academic.grades(courses, [])
      expect(grades.items.map(({ grade }) => grade)).toEqual(['18'])
    } finally {
      await fixture.close()
    }
  })

  it('follows the timeline cursor through a filtered empty page and deduplicates classifications', async () => {
    const fixture = await startMoodleFixture({ timeline: true })
    try {
      const courses = await (await reader(fixture)).courses()
      expect(courses.map(({ id, timeline }) => [id, timeline])).toEqual([
        [7, 'inprogress'],
        [9, 'future'],
        [8, 'past'],
      ])
      expect(fixture.calls('core_enrol_get_users_courses')).toBe(0)
    } finally {
      await fixture.close()
    }
  })

  it('classifies HTTP 200 permission exceptions without trying a different course listing', async () => {
    const fixture = await startMoodleFixture({ denyCourses: true })
    try {
      const academic = await reader(fixture)
      await expect(academic.courses()).rejects.toMatchObject({ code: 'denied' })
      expect(fixture.calls('core_course_get_enrolled_courses_by_timeline_classification')).toBe(0)
      expect((await academic.assignments([])).items).toHaveLength(1)
      expect((await academic.quizzes([])).items).toHaveLength(1)
    } finally {
      await fixture.close()
    }
  })

  it('isolates a course contents schema failure and uses the authorized calendar fallback', async () => {
    const fixture = await startMoodleFixture({ detailFailure: true, calendarFallback: true })
    try {
      const academic = await reader(fixture)
      const courses = await academic.courses()
      const details = await academic.contents(courses, [])
      expect(details).toMatchObject({
        items: [{ id: 7, contentsError: 'response_schema' }],
        issue: 'response_schema',
      })
      expect(await academic.events(async () => courses)).toMatchObject({
        items: [{ id: 42, courseId: 7 }],
        method: 'core_calendar_get_calendar_events',
      })
    } finally {
      await fixture.close()
    }
  })
})
