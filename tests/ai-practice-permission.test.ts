import { afterEach, expect, it, vi } from 'vitest'
import { readPracticeGrant } from '../src/main/services/moodle/learning/practice-permission'

afterEach(() => vi.unstubAllGlobals())

const target = { courseId: 2, moduleId: 3 }
const quiz = { id: 4, grade: 0 }
const remote = 'https://moodle.example.test/campus'
const local = 'http://[::1]:9180/moodle'
const signal = new AbortController().signal
const entry = { ...target, quizId: quiz.id, allowAiAutomation: true }

it.each([local, remote])('uses the same administrator policy for %s', async (server) => {
  const fetcher = vi
    .fn()
    .mockImplementationOnce(() => new Response(null, { status: 404 }))
    .mockImplementationOnce(() =>
      Response.json({ version: 1, moodle: server, activities: [entry] }),
    )
  vi.stubGlobal('fetch', fetcher)
  await expect(readPracticeGrant(server, target, quiz, signal, false)).resolves.toMatchObject({
    allowed: false,
    issue: expect.stringContaining('has not published'),
  })
  await expect(readPracticeGrant(server, target, quiz, signal, false)).resolves.toEqual({
    allowed: true,
    imageInput: false,
  })
  const [url, options] = fetcher.mock.calls[0]!
  expect(String(url)).toBe(new URL('/.well-known/moodlepilot-ai-practice.json', server).href)
  expect(options).toMatchObject({ redirect: 'error', credentials: 'omit', cache: 'no-store' })
  expect(options).not.toHaveProperty('headers')
  await expect(
    readPracticeGrant(server, target, { id: 4, grade: 100 }, signal, false),
  ).resolves.toMatchObject({
    allowed: false,
    issue: expect.stringContaining('ungraded'),
  })
  expect(fetcher).toHaveBeenCalledTimes(2)
})

it('matches exact Moodle base URLs and rejects unapproved or ambiguous activity grants', async () => {
  const site = { moodle: remote, activities: [entry] }
  const policy = (sites: unknown[]) => Response.json({ version: 1, sites })
  const fetcher = vi
    .fn()
    .mockImplementationOnce(() => policy([{ ...site, moodle: remote + '-other' }]))
    .mockImplementationOnce(() => policy([site]))
    .mockImplementationOnce(() => policy([{ ...site, activities: [entry, entry] }]))
    .mockImplementationOnce(
      () => new Response('{malformed', { headers: { 'content-type': 'application/json' } }),
    )
  vi.stubGlobal('fetch', fetcher)
  await expect(readPracticeGrant(remote, target, quiz, signal, false)).resolves.toMatchObject({
    allowed: false,
    issue: expect.stringContaining('does not identify'),
  })
  await expect(
    readPracticeGrant(remote, { ...target, moduleId: 9 }, quiz, signal, false),
  ).resolves.toMatchObject({
    allowed: false,
    issue: expect.stringContaining('has not approved'),
  })
  await expect(readPracticeGrant(remote, target, quiz, signal, false)).resolves.toMatchObject({
    allowed: false,
    issue: expect.stringContaining('has not approved'),
  })
  await expect(readPracticeGrant(remote, target, quiz, signal, false)).resolves.toMatchObject({
    allowed: false,
    issue: expect.stringContaining('is invalid'),
  })
})

it('requires explicit Secure Window authorization and checks image input independently', async () => {
  const policy = (moodle: string, flags: object) =>
    Response.json({ version: 1, sites: [{ moodle, activities: [{ ...entry, ...flags }] }] })
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockImplementationOnce(() => policy(local, { allowSecureWindow: false }))
      .mockImplementationOnce(() =>
        policy(local, { allowSecureWindow: true, allowImageInput: false }),
      )
      .mockImplementationOnce(() =>
        policy(remote, { allowSecureWindow: true, allowImageInput: true }),
      ),
  )
  await expect(readPracticeGrant(local, target, quiz, signal, true)).resolves.toMatchObject({
    allowed: false,
    issue: expect.stringContaining('Secure Window'),
  })
  await expect(readPracticeGrant(local, target, quiz, signal, true)).resolves.toEqual({
    allowed: true,
    imageInput: false,
  })
  await expect(readPracticeGrant(remote, target, quiz, signal, true)).resolves.toEqual({
    allowed: true,
    imageInput: true,
  })
})
