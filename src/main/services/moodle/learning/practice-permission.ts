import { z } from 'zod'
import type { ActivityLocation } from '../../../../shared/learning'

export class PracticePermissionError extends Error {}

const practiceSite = z.object({
  moodle: z.string(),
  activities: z
    .array(
      z.object({
        courseId: z.int().positive(),
        moduleId: z.int().positive(),
        quizId: z.int().positive(),
        allowAiAutomation: z.boolean(),
        allowSecureWindow: z.boolean().optional(),
        allowImageInput: z.boolean().optional(),
      }),
    )
    .max(500),
})

const version = z.object({ version: z.literal(1) })
const practicePolicy = z.union([
  version.extend({ sites: z.array(practiceSite).max(32) }),
  version.extend(practiceSite.shape),
])

export type PracticeAccess =
  { allowed: true; imageInput: boolean } | { allowed: false; issue: string }

export async function readPracticeGrant(
  server: string,
  location: ActivityLocation,
  quiz: { id: number; grade?: number },
  signal: AbortSignal,
  secureWindow: boolean,
): Promise<PracticeAccess> {
  const site = new URL(server)
  const denied = (issue: string) => ({ allowed: false as const, issue })
  if (quiz.grade !== 0)
    return denied(
      quiz.grade === undefined
        ? 'Moodle did not confirm that this quiz is ungraded.'
        : 'AI Answer requires an ungraded practice quiz.',
    )
  const missing = 'The Moodle administrator has not published an AI practice policy.'
  const unreadable = 'Could not read the Moodle administrator’s AI practice policy.'
  const invalid = 'The Moodle administrator’s AI practice policy is invalid.'

  try {
    const response = await fetch(new URL('/.well-known/moodlepilot-ai-practice.json', site), {
      signal: AbortSignal.any([signal, AbortSignal.timeout(2500)]),
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
    })
    if (!response.ok || !response.headers.get('content-type')?.startsWith('application/json')) {
      await response.body?.cancel()
      return denied(response.status === 404 ? missing : response.ok ? invalid : unreadable)
    }
    if (!response.body) return denied(invalid)
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
    let raw = ''
    try {
      for (;;) {
        const chunk = await reader.read()
        if (chunk.done) break
        raw += chunk.value
        if (raw.length > 65_536) {
          await reader.cancel()
          return denied(invalid)
        }
      }
    } finally {
      reader.releaseLock()
    }
    const parsed = practicePolicy.safeParse(parsePolicy(raw))
    if (!parsed.success) return denied(invalid)
    const sites = 'sites' in parsed.data ? parsed.data.sites : [parsed.data]
    const grants = sites.filter(({ moodle }) => moodle === server)
    if (grants.length !== 1)
      return denied('The AI practice policy does not identify this Moodle site.')
    const activities = grants[0]?.activities.filter(
      ({ courseId, moduleId, quizId }) =>
        courseId === location.courseId && moduleId === location.moduleId && quizId === quiz.id,
    )
    const grant = activities?.length === 1 ? activities[0] : undefined
    if (!grant?.allowAiAutomation)
      return denied('The Moodle administrator has not approved AI Answer for this practice quiz.')
    if (secureWindow && !grant.allowSecureWindow)
      return denied(
        'Secure Window AI Answer must be explicitly approved by its Moodle administrator.',
      )
    return { allowed: true, imageInput: grant.allowImageInput === true }
  } catch {
    signal.throwIfAborted()
    return denied(unreadable)
  }
}

function parsePolicy(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}
