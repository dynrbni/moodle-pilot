import { expect, it } from 'vitest'
import { readPracticeGrant } from '../src/main/services/moodle/learning/practice-permission'

const target = { courseId: 2, moduleId: 3 }
const signal = new AbortController().signal

it.each([
  { server: 'https://moodle.example.test/campus', grade: 0, secure: false },
  { server: 'https://moodle.example.test/campus', grade: 100, secure: false },
  { server: 'http://[::1]:9180/moodle', grade: 0, secure: true },
  { server: 'http://[::1]:9180/moodle', grade: 100, secure: true },
])('allows every quiz on $server (grade $grade, secure $secure)', async (entry) => {
  await expect(
    readPracticeGrant(entry.server, target, { id: 4, grade: entry.grade }, signal, entry.secure),
  ).resolves.toEqual({ allowed: true, imageInput: true })
})
