import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

const profiles: Record<string, { id: number; name: string }> = {
  'fixture-learner': { id: 17, name: 'Fixture Learner' },
  'fixture-partner': { id: 28, name: 'Fixture Partner' },
}

export async function startMoodleFixture(options: { variant?: boolean } = {}) {
  let offline = false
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
      if (body.get('wsfunction') === 'core_webservice_get_site_info') {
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
            'mod_assign_get_assignments',
            'mod_assign_get_submission_status',
            'mod_quiz_get_quizzes_by_courses',
            'mod_quiz_get_user_attempts',
            'core_calendar_get_action_events_by_timesort',
            'gradereport_user_get_grade_items',
          ].map((name) => ({ name })),
        })
        return
      }
      const now = Math.floor(Date.now() / 1000)
      const courseName = username === 'fixture-learner' ? 'Fixture Biology' : 'Fixture Physics'
      switch (body.get('wsfunction')) {
        case 'core_enrol_get_users_courses':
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
              : [{ id: 7, shortname: 'SCI', fullname: courseName, progress: 30, lastaccess: now }],
          )
          return
        case 'core_course_get_contents':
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
                  uservisible: false,
                  availabilityinfo: '<p>Opens next week</p>',
                },
              ],
            },
          ])
          return
        case 'mod_assign_get_assignments':
          send({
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
          send({
            events: [{ id: 41, name: 'Field notes due', timesort: now + 3600, course: { id: 7 } }],
          })
          return
        case 'gradereport_user_get_grade_items':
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
