import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

const profiles: Record<string, { id: number; name: string }> = {
  'fixture-learner': { id: 17, name: 'Fixture Learner' },
  'fixture-partner': { id: 28, name: 'Fixture Partner' },
}

export async function startMoodleFixture() {
  const savedTokens = new Map<string, string>()
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(Buffer.from(chunk))
    const body = new URLSearchParams(Buffer.concat(chunks).toString())
    const send = (value: object) => {
      response.setHeader('content-type', 'application/json')
      response.end(JSON.stringify(value))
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
          functions: [{ name: 'core_webservice_get_site_info' }],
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
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  }
}
