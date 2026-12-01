import { describe, expect, it } from 'vitest'
import { MoodleClient, normalizeMoodleUrl } from '../src/main/services/moodle/client'
import { startMoodleFixture } from './fixtures/moodle'

describe('Moodle server URLs', () => {
  it('preserves the Moodle root path and normalizes case and trailing slashes', () => {
    expect(normalizeMoodleUrl(' https://Moodle.Example.edu/lms/// ')).toBe(
      'https://moodle.example.edu/lms',
    )
  })

  it.each([
    'http://localhost:8000',
    'http://moodle.example.edu',
    'https://name:secret@moodle.example.edu',
    'https://moodle.example.edu/?token=fixture',
    'https://moodle.example.edu/#overview',
    'file:///tmp/moodle',
  ])('rejects disallowed URL %s', (url) => {
    expect(() => normalizeMoodleUrl(url)).toThrow('invalid_url')
  })

  it('accepts explicitly enabled loopback HTTP and rejects a remote HTTP server', () => {
    expect(normalizeMoodleUrl('http://localhost:8000/', true)).toBe('http://localhost:8000')
    expect(() => normalizeMoodleUrl('http://example.edu', true)).toThrow('invalid_url')
  })
})

describe('Moodle REST integration against an isolated fixture', () => {
  it('uses the Mobile service and reads the site profile and capabilities', async () => {
    const fixture = await startMoodleFixture()
    try {
      const client = new MoodleClient(fixture.url, true)
      const { site, token } = await client.signIn({
        username: 'fixture-learner',
        password: 'synthetic classroom pass',
      })
      expect(site).toMatchObject({
        fullname: 'Fixture Learner',
        sitename: 'Fixture College',
      })
      expect(site.functions).toContainEqual({ name: 'core_webservice_get_site_info' })
      fixture.expireTokens()
      await expect(client.getSiteInfo(token)).rejects.toThrow('expired')
    } finally {
      await fixture.close()
    }
  })

  it('reports invalid credentials and refuses to forward sign-in across redirects', async () => {
    const fixture = await startMoodleFixture()
    try {
      const credentials = { username: 'fixture-learner', password: 'incorrect fixture password' }
      await expect(new MoodleClient(fixture.url, true).signIn(credentials)).rejects.toThrow(
        'credentials',
      )
      await expect(
        new MoodleClient(fixture.url + '/redirect', true).signIn(credentials),
      ).rejects.toThrow('redirect')
    } finally {
      await fixture.close()
    }
  })
})

it.skipIf(!process.env.MOODLE_TEST_USERNAME || !process.env.MOODLE_TEST_PASSWORD)(
  'authenticates a dedicated test account against the configured Moodle server',
  async () => {
    const url = process.env.MOODLE_TEST_URL ?? 'http://localhost:8000'
    const { site } = await new MoodleClient(url, true).signIn({
      username: process.env.MOODLE_TEST_USERNAME ?? '',
      password: process.env.MOODLE_TEST_PASSWORD ?? '',
    })
    expect(
      site.userid > 0 &&
        site.functions.some(({ name }) => name === 'core_webservice_get_site_info'),
    ).toBe(true)
  },
)
