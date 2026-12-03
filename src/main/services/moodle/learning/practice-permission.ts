import { z } from 'zod'
import type { ActivityLocation } from '../../../../shared/learning'

export class PracticePermissionError extends Error {}

const practicePolicy = z.object({
  version: z.literal(1),
  sites: z
    .array(
      z.object({
        moodle: z.string(),
        activities: z
          .array(
            z.object({
              courseId: z.int().positive(),
              moduleId: z.int().positive(),
              quizId: z.int().positive(),
              allowAiAutomation: z.literal(true),
              allowSecureWindow: z.literal(true).optional(),
              allowImageInput: z.literal(true).optional(),
            }),
          )
          .max(500),
      }),
    )
    .max(32),
})

export async function permitsPractice(
  server: string,
  location: ActivityLocation,
  quiz: { id: number; grade?: number },
  signal: AbortSignal,
  secureWindow = false,
) {
  const site = new URL(server)
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(site.hostname)
  if (!secureWindow && local) return { imageInput: true }
  if ((!local && site.protocol !== 'https:') || quiz.grade !== 0) return

  try {
    const response = await fetch(new URL('/.well-known/moodlepilot-ai-practice.json', site), {
      signal: AbortSignal.any([signal, AbortSignal.timeout(2500)]),
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
    })
    if (!response.ok || !response.headers.get('content-type')?.startsWith('application/json')) {
      await response.body?.cancel()
      return
    }
    if (!response.body) return
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
    let raw = ''
    try {
      for (;;) {
        const chunk = await reader.read()
        if (chunk.done) break
        raw += chunk.value
        if (raw.length > 65_536) {
          await reader.cancel()
          return
        }
      }
    } finally {
      reader.releaseLock()
    }
    const parsed = practicePolicy.safeParse(JSON.parse(raw))
    if (!parsed.success) return
    const grants = parsed.data.sites.filter(({ moodle }) => moodle === server)
    if (grants.length !== 1) return
    const grant = grants[0]?.activities.find(
      ({ courseId, moduleId, quizId, allowSecureWindow }) =>
        courseId === location.courseId &&
        moduleId === location.moduleId &&
        quizId === quiz.id &&
        (!secureWindow || allowSecureWindow),
    )
    if (grant) return { imageInput: grant.allowImageInput === true }
  } catch {
    return
  }
}
