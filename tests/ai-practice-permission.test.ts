import { afterEach, expect, it, vi } from 'vitest'
import { permitsPractice } from '../src/main/services/moodle/learning/practice-permission'

afterEach(() => vi.unstubAllGlobals())

const target = { courseId: 2, moduleId: 3 }
const quiz = { id: 4, grade: 0 }
const remote = 'https://moodle.example.test/campus'
const signal = new AbortController().signal

it('allows local lab quizzes without a name or grade requirement', async () => {
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  await expect(permitsPractice('http://[::1]:9180/moodle', target, quiz, signal)).resolves.toEqual({
    imageInput: true,
  })
  await expect(
    permitsPractice('http://localhost:3000', target, { ...quiz, grade: 100 }, signal),
  ).resolves.toEqual({ imageInput: true })
  await expect(
    permitsPractice('http://moodle.example.test', target, quiz, signal),
  ).resolves.toBeUndefined()
  await expect(
    permitsPractice(remote, target, { ...quiz, grade: 100 }, signal),
  ).resolves.toBeUndefined()
  expect(fetcher).not.toHaveBeenCalled()
})

it('requires an explicit administrator policy matching the exact remote site and activity', async () => {
  const grant = { ...target, quizId: quiz.id, allowAiAutomation: true }
  const site = { moodle: remote, activities: [grant] }
  const policy = { version: 1, sites: [site] }
  const fetcher = vi
    .fn()
    .mockImplementationOnce(() => Response.json(policy))
    .mockImplementationOnce(() =>
      Response.json({ ...policy, sites: [{ ...site, moodle: remote + '-other' }] }),
    )
    .mockImplementationOnce(() => Response.json(policy))
    .mockImplementationOnce(() =>
      Response.json({ ...policy, sites: [{ ...site, activities: [] }] }),
    )
    .mockImplementationOnce(() => new Response(null, { status: 404 }))
  vi.stubGlobal('fetch', fetcher)
  await expect(permitsPractice(remote, target, quiz, signal)).resolves.toEqual({
    imageInput: false,
  })
  await expect(permitsPractice(remote, target, quiz, signal)).resolves.toBeUndefined()
  await expect(
    permitsPractice(remote, { ...target, moduleId: 9 }, quiz, signal),
  ).resolves.toBeUndefined()
  await expect(permitsPractice(remote, target, quiz, signal)).resolves.toBeUndefined()
  await expect(permitsPractice(remote, target, quiz, signal)).resolves.toBeUndefined()
  const [url, options] = fetcher.mock.calls[0]!
  expect(String(url)).toBe('https://moodle.example.test/.well-known/moodlepilot-ai-practice.json')
  expect(options).toMatchObject({ redirect: 'error', credentials: 'omit', cache: 'no-store' })
  expect(options).not.toHaveProperty('headers')
})

it('requires the secure-window grant even on loopback and authorizes images separately', async () => {
  const local = 'http://localhost:8000'
  const entry = { ...target, quizId: quiz.id, allowAiAutomation: true }
  const policy = (site: string, flags: object = {}) =>
    Response.json({
      version: 1,
      sites: [{ moodle: site, activities: [{ ...entry, ...flags }] }],
    })
  const fetcher = vi
    .fn()
    .mockImplementationOnce(() => policy(local))
    .mockImplementationOnce(() => policy(local, { allowSecureWindow: true }))
    .mockImplementationOnce(() =>
      policy(remote, { allowSecureWindow: true, allowImageInput: true }),
    )
  vi.stubGlobal('fetch', fetcher)
  await expect(permitsPractice(local, target, quiz, signal, true)).resolves.toBeUndefined()
  await expect(permitsPractice(local, target, quiz, signal, true)).resolves.toEqual({
    imageInput: false,
  })
  await expect(permitsPractice(remote, target, quiz, signal, true)).resolves.toEqual({
    imageInput: true,
  })
  await expect(
    permitsPractice(local, target, { ...quiz, grade: 100 }, signal, true),
  ).resolves.toBeUndefined()
  expect(fetcher).toHaveBeenCalledTimes(3)
})
