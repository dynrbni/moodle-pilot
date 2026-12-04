import { z } from 'zod'

export { platformChannels } from './platform-channels'

export const loginProvider = z.enum(['google', 'github'])
export const reasoningMode = z.enum(['fast', 'balanced', 'deep'])
export const aiPreferences = z
  .object({
    provider: z.enum(['moodlepilot', '9router']),
    reasoning: reasoningMode,
  })
  .strict()
export const cloudRequest = z
  .object({
    id: z.uuid(),
    items: z.array(z.uuid()).min(1).max(10),
  })
  .strict()

export const platformStatus = z.object({
  maintenance: z.object({
    active: z.boolean(),
    title: z.string(),
    message: z.string(),
    estimatedAt: z.string().nullable(),
  }),
  enabled: z.boolean(),
  registrationOpen: z.boolean(),
  personalAi: z.boolean(),
  cloudAi: z.boolean(),
  version: z.object({
    minimum: z.string(),
    latest: z.string(),
    forceLatest: z.boolean(),
    downloadUrl: z.string(),
    notes: z.string(),
  }),
})

export const platformProfile = z.object({
  id: z.uuid(),
  role: z.string(),
  status: z.enum(['active', 'pending', 'suspended']),
  createdAt: z.string(),
  email: z.email().nullable(),
  displayName: z.string(),
  avatarUrl: z.string().nullable(),
  provider: z.string().nullable(),
  permissions: z.array(z.string()),
  usage: z.object({
    limit: z.int().nonnegative().nullable(),
    used: z.int().nonnegative(),
    remaining: z.int().nonnegative().nullable(),
    unlimited: z.boolean(),
    source: z.enum(['global', 'role', 'individual']),
    resetAt: z.string(),
  }),
  features: z.record(z.string(), z.boolean()),
  announcements: z.array(
    z.object({
      id: z.uuid(),
      title: z.string(),
      message: z.string(),
      severity: z.enum(['info', 'warning', 'critical']),
      dismissible: z.boolean(),
    }),
  ),
})

export const cloudCatalog = z.object({
  status: z.string(),
  model: z.literal('moodle-ai').optional(),
  modes: z.array(reasoningMode).optional(),
  maxQuestions: z.int().positive().optional(),
  maxOutputTokens: z.int().positive().optional(),
  timeoutSeconds: z.int().positive().optional(),
  concurrency: z.int().positive().optional(),
  vision: z.boolean().optional(),
  items: z
    .array(
      z.object({
        id: z.uuid(),
        title: z.string(),
        question: z.string(),
        hasImage: z.boolean(),
        imageDigest: z
          .string()
          .regex(/^[a-f0-9]{64}$/)
          .nullish(),
        choices: z.array(z.string()).nullable().optional(),
      }),
    )
    .optional(),
})
export const cloudAnswer = z.object({
  id: z.uuid(),
  explanation: z.string(),
  error: z.string().optional(),
})

export type LoginProvider = z.infer<typeof loginProvider>
export type AiPreferences = z.infer<typeof aiPreferences>
export type CloudRequest = z.infer<typeof cloudRequest>
export type CloudCatalog = z.infer<typeof cloudCatalog>
export type CloudAnswer = z.infer<typeof cloudAnswer>
export type PlatformStatus = z.infer<typeof platformStatus>
export type PlatformProfile = z.infer<typeof platformProfile>
export type AccessSnapshot =
  | {
      state:
        'INITIALIZING' | 'CHECKING_CONNECTION' | 'OFFLINE' | 'ACCOUNT_PENDING' | 'ACCOUNT_SUSPENDED'
      signedIn?: boolean
    }
  | {
      state: 'BACKEND_UNAVAILABLE' | 'UNAUTHENTICATED' | 'AUTHENTICATING' | 'REGISTRATION_CLOSED'
      message?: string
      signedIn?: boolean
    }
  | { state: 'MAINTENANCE'; maintenance: PlatformStatus['maintenance']; signedIn?: boolean }
  | { state: 'UPDATE_REQUIRED'; installed: string; required: string; signedIn?: boolean }
  | {
      state: 'READY'
      profile: PlatformProfile
      personalAi: boolean
      cloudAi: boolean
      legacyAvailable: boolean
    }
