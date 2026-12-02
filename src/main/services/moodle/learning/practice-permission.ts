import { z } from 'zod'
import { practiceQuizPrefix } from '../../../../shared/ai'
import type { ActivityLocation } from '../../../../shared/learning'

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
  quiz: { id: number; name: string },
  signal: AbortSignal,
) {
  const site = new URL(server)
  if (['localhost', '127.0.0.1', '[::1]'].includes(site.hostname))
    return quiz.name.startsWith(practiceQuizPrefix)
  if (site.protocol !== 'https:') return false

  try {
    const response = await fetch(new URL('/.well-known/moodlepilot-ai-practice.json', site), {
      signal: AbortSignal.any([signal, AbortSignal.timeout(2500)]),
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
    })
    if (!response.ok || !response.headers.get('content-type')?.startsWith('application/json')) {
      await response.body?.cancel()
      return false
    }
    if (!response.body) return false
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
    let raw = ''
    try {
      for (;;) {
        const chunk = await reader.read()
        if (chunk.done) break
        raw += chunk.value
        if (raw.length > 65_536) {
          await reader.cancel()
          return false
        }
      }
    } finally {
      reader.releaseLock()
    }
    const parsed = practicePolicy.safeParse(JSON.parse(raw))
    if (!parsed.success) return false
    const grants = parsed.data.sites.filter(({ moodle }) => moodle === server)
    return (
      grants.length === 1 &&
      grants[0]!.activities.some(
        ({ courseId, moduleId, quizId }) =>
          courseId === location.courseId && moduleId === location.moduleId && quizId === quiz.id,
      )
    )
  } catch {
    return false
  }
}
