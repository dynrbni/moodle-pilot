import type { z } from 'zod'
import type { accountSchema, signInSchema } from './account-schemas'

export type Account = z.infer<typeof accountSchema>
export type SignInInput = z.infer<typeof signInSchema>

export interface Accounts {
  activeId: string | null
  entries: (Account & { session: 'saved' | 'temporary' | 'signed_out' | 'unavailable' })[]
}

export const moodleErrorCodes = [
  'invalid_input',
  'invalid_url',
  'credentials',
  'expired',
  'unavailable',
  'denied',
  'network',
  'timeout',
  'rate_limit',
  'redirect',
  'server',
  'unsupported',
  'unsupported_version',
  'invalid_parameters',
  'invalid_response',
  'response_schema',
  'course_dependency',
  'partial_response',
  'cancelled',
  'not_found',
  'storage',
  'file_size',
  'quiz_password',
  'quiz_confirmation',
  'quiz_preflight',
  'quiz_fullscreen',
  'quiz_seb_required',
  'conflict',
] as const

export type MoodleErrorCode = (typeof moodleErrorCodes)[number]

export type AccountResult = { ok: true; data: Accounts } | { ok: false; error: MoodleErrorCode }

export const accountChannels = {
  list: 'accounts:list',
  signIn: 'accounts:sign-in',
  select: 'accounts:select',
  check: 'accounts:check',
  signOut: 'accounts:sign-out',
  remove: 'accounts:remove',
} as const
