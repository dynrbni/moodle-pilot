import { createServer } from 'node:http'
import { syntheticPdf } from './synthetic-pdf'
import type { AddressInfo } from 'node:net'

const profiles: Record<string, { id: number; name: string }> = {
  'fixture-learner': { id: 17, name: 'Fixture Learner' },
  'fixture-partner': { id: 28, name: 'Fixture Partner' },
}

export async function startMoodleFixture(
  options: {
    variant?: boolean
    timeline?: boolean
    denyCourses?: boolean
    detailFailure?: boolean
    assignmentRestrictions?: boolean
    scopedAssignments?: boolean
    calendarFallback?: boolean
    courseName?: string
    extraCourses?: number
    protectedPdf?: { pages: number; pagePadding?: number }
  } = {},
) {
  let offline = false
  const calls = new Map<string, number>()
  let blocked: { method: string; started: () => void; released: Promise<void> } | undefined
  const document = options.protectedPdf
    ? syntheticPdf(options.protectedPdf.pages, options.protectedPdf.pagePadding)
    : undefined
  const savedTokens = new Map<string, string>()
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(Buffer.from(chunk))
    const body = new URLSearchParams(Buffer.concat(chunks).toString())
    const send = (value: object) => {
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify(value))
    }

    if (offline) {
      response.writeHead(503).end()
      return
    }

    const url = new URL(request.url ?? '/', 'http://localhost')
    if (
      request.method === 'GET' &&
      url.pathname === '/webservice/pluginfile.php/777/mod_resource/content/1/reference.pdf'
    ) {
      if (!document || savedTokens.get(url.searchParams.get('token') ?? '') !== 'fixture-learner') {
        response.writeHead(403).end()
        return
      }
      response
        .writeHead(200, { 'content-type': 'application/pdf', 'content-length': document.length })
        .end(document)
      return
    }

    if (request.method !== 'POST') {
      response.writeHead(405).end()
      return
    }

    if (request.url === '/redirect/login/token.php') {
      response.writeHead(307, { location: '/login/token.php' }).end()
      return
    }
    if (request.url === '/login/token.php' && body.get('service') === 'moodle_mobile_app') {
      const username = body.get('username') ?? ''
      if (
        !Object.hasOwn(profiles, username) ||
        body.get('password') !== 'synthetic classroom pass'
      ) {
        send({ errorcode: 'invalidlogin', message: 'Untrusted server-side error details' })
        return
      }
      const token = `synthetic-moodle-value-${username}`
      savedTokens.set(token, username)
      send({ token })
      return
    }

    if (request.url === '/webservice/rest/server.php') {
      const username = savedTokens.get(body.get('wstoken') ?? '')
      const profile = username ? profiles[username] : undefined
      if (!profile) {
        send({ errorcode: 'invalidtoken' })
        return
      }
      const method = body.get('wsfunction') ?? ''
      calls.set(method, (calls.get(method) ?? 0) + 1)
      if (blocked?.method === method) {
        blocked.started()
        await blocked.released
      }
      if (method === 'core_webservice_get_site_info') {
        send({
          userid: profile.id,
          username,
          fullname: profile.name,
          sitename: 'Fixture College',
          version: options.variant ? 2022041900 : '2024100700',
          release: options.variant ? '4.0.11' : '4.5',
          functions: [
            'core_webservice_get_site_info',
            'core_enrol_get_users_courses',
            'core_course_get_contents',
            'core_course_get_enrolled_courses_by_timeline_classification',
            'mod_assign_get_assignments',
            'mod_assign_get_submission_status',
            'mod_quiz_get_quizzes_by_courses',
            'mod_quiz_get_user_attempts',
            'core_calendar_get_action_events_by_timesort',
            'core_calendar_get_calendar_events',
            'gradereport_user_get_grade_items',
          ]
            .filter((name) => !(options.timeline && name === 'core_enrol_get_users_courses'))
            .map((name) => ({ name })),
        })
        return
      }
      const now = Math.floor(Date.now() / 1000)
      const courseName =
        options.courseName ??
        (username === 'fixture-learner' ? 'Fixture Biology' : 'Fixture Physics')
      switch (body.get('wsfunction')) {
        case 'core_enrol_get_users_courses':
          if (options.denyCourses) {
            send({
              exception: 'required_capability_exception',
              errorcode: 'nopermissions',
              message: 'Private error imprint',
            })
            return
          }
          if (body.get('userid') !== String(profile.id)) {
            send({ errorcode: 'invalidparameter', message: 'Incorrect fixture account context' })
            return
          }
          send(
            options.variant
              ? [
                  {
                    id: '7',
                    fullname: courseName,
                    lastaccess: null,
                    completed: '0',
                    unknownfield: 'ignored',
                  },
                ]
              : [
                  { id: 7, shortname: 'SCI', fullname: courseName, progress: 30, lastaccess: now },
                  ...Array.from({ length: options.extraCourses ?? 0 }, (_, index) => ({
                    id: 8 + index,
                    shortname: `LAB ${index + 1}`,
                    fullname: `Fixture Lab ${index + 1}`,
                    progress: 20,
                    lastaccess: now - index - 1,
                  })),
                ],
          )
          return
        case 'core_course_get_enrolled_courses_by_timeline_classification': {
          const offset = Number(body.get('offset'))
          const classification = body.get('classification')
          if (classification === 'allincludinghidden') {
            send({ errorcode: 'invalidparameter' })
          } else if (classification === 'inprogress' && offset === 0) {
            send({ courses: [], nextoffset: 16 })
          } else if (classification === 'inprogress' && offset === 16) {
            send({
              courses: [{ id: 7, shortname: 'BIO', displayname: courseName, lastaccess: null }],
              nextoffset: 31,
            })
          } else if (classification === 'past' && offset === 0) {
            send({ courses: [{ id: 8, fullname: 'Fixture past course' }], nextoffset: 1 })
          } else if (classification === 'future' && offset === 0) {
            send({
              courses: [
                { id: 7, fullname: courseName },
                { id: 9, fullname: 'Fixture future course' },
              ],
              nextoffset: 2,
            })
          } else {
            send({ courses: [], nextoffset: offset })
          }
          return
        }
        case 'core_course_get_contents':
          if (options.detailFailure) {
            send([
              {
                id: 1,
                name: 'Malformed fixture section',
                modules: [{ name: 'Missing required ID' }],
              },
            ])
            return
          }
          send([
            {
              id: 8,
              name: 'Week one',
              modules: [
                { id: 19, modname: 'assign', name: 'Field notes', completiondata: { state: 0 } },
                { id: 29, modname: 'quiz', name: 'Recall quiz', completiondata: { state: 1 } },
                {
                  id: 39,
                  modname: 'resource',
                  name: 'Reference handout',
                  uservisible: Boolean(document && username === 'fixture-learner'),
                  availabilityinfo: '<p>Opens next week</p>',
                  contents:
                    document && username === 'fixture-learner'
                      ? [
                          {
                            type: 'file',
                            filename: 'reference.pdf',
                            filepath: '/',
                            filesize: document.length,
                            mimetype: 'application/pdf',
                            timemodified: 1700000000,
                            fileurl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/webservice/pluginfile.php/777/mod_resource/content/1/reference.pdf`,
                          },
                        ]
                      : undefined,
                },
              ],
            },
          ])
          return
        case 'mod_assign_get_assignments':
          if (options.scopedAssignments && !body.has('courseids[0]')) {
            send({
              warnings: [
                { item: 'module', itemid: 19, warningcode: '1' },
                { item: 'module', itemid: 20, warningcode: '1' },
                { item: 'course', itemid: 100, warningcode: '2' },
              ],
              courses: [],
            })
            return
          }
          send({
            warnings: options.assignmentRestrictions ? [{ warningcode: '1' }] : undefined,
            courses: [
              {
                assignments: [
                  {
                    id: 21,
                    cmid: 19,
                    course: 7,
                    name: 'Field notes',
                    duedate: now + 3600,
                    intro: '<p>Write about field observations.</p><script>throw 42</script>',
                    grade: 20,
                    introattachments: [{ filename: 'Guidelines.txt' }],
                  },
                ],
              },
            ],
          })
          return
        case 'mod_assign_get_submission_status':
          send({ lastattempt: { submission: { status: 'draft' }, locked: false } })
          return
        case 'mod_quiz_get_quizzes_by_courses':
          send({
            quizzes: [
              {
                id: 31,
                course: 7,
                coursemodule: 29,
                name: 'Recall quiz',
                timelimit: 600,
                attempts: 2,
              },
            ],
          })
          return
        case 'mod_quiz_get_user_attempts':
          send({ attempts: [{ id: 1, attempt: 1, state: 'finished', timefinish: now }] })
          return
        case 'core_calendar_get_action_events_by_timesort':
          if (options.calendarFallback) {
            send({
              exception: 'Error',
              errorcode: 'generalexceptionmessage',
              message: 'Private calendar failure',
            })
            return
          }
          send({
            events: [
              {
                id: 41,
                name: 'Field notes due',
                timesort: now + 3600,
                course: { id: 7 },
                modulename: 'assign',
                instance: 19,
              },
              {
                id: 43,
                name: 'Recall quiz closes',
                timesort: now + 7200,
                course: { id: 7 },
                modulename: 'quiz',
                instance: 29,
              },
            ],
          })
          return
        case 'core_calendar_get_calendar_events':
          send({
            events: [
              {
                id: 42,
                name: 'Fixture exam schedule',
                timestart: now + 3600,
                courseid: 7,
                eventtype: 'close',
              },
            ],
          })
          return
        case 'gradereport_user_get_grade_items':
          if (body.get('userid') !== String(profile.id)) {
            send({ errorcode: 'invalidparameter' })
            return
          }
          send({
            usergrades: [
              {
                userid: profile.id,
                gradeitems: [
                  {
                    id: 51,
                    itemname: 'Orientation',
                    itemtype: 'mod',
                    gradeformatted: '18',
                    grademax: 20,
                    feedback: '<b>Well organized</b>',
                  },
                  {
                    id: 52,
                    itemname: 'Hidden fixture grade',
                    itemtype: 'mod',
                    gradeformatted: '20',
                    gradeishidden: true,
                  },
                ],
              },
            ],
          })
          return
      }
    }
    response.writeHead(404).end()
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    calls: (method: string) => calls.get(method) ?? 0,
    pause(method: string) {
      let started = () => {}
      let release = () => {}
      const observed = new Promise<void>((resolve) => {
        started = resolve
      })
      const released = new Promise<void>((resolve) => {
        release = resolve
      })
      blocked = { method, started, released }
      return {
        observed,
        release: () => {
          blocked = undefined
          release()
        },
      }
    },
    expireTokens: () => savedTokens.clear(),
    offline: () => {
      offline = true
    },
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  }
}
