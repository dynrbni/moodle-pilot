import { z } from 'zod'

export const aiSettingsSchema = z
  .object({
    provider: z.literal('9router'),
    baseUrl: z.string().trim().min(1).max(2048),
    model: z.string().max(256),
    reasoning: z.enum(['fast', 'balanced', 'deep']),
    timeoutSeconds: z.int().min(5).max(180),
    concurrency: z.int().min(1).max(5),
    questionLimit: z.int().min(1).max(100).default(50),
    outputTokens: z.int().min(64).max(4096).optional(),
  })
  .strict()

export const aiSettingsInput = aiSettingsSchema.extend({
  key: z
    .string()
    .trim()
    .min(1)
    .max(4096)
    .regex(/^[!-~]+$/)
    .nullable()
    .optional(),
})

export type AiSettings = z.infer<typeof aiSettingsSchema>
export type AiSettingsInput = z.infer<typeof aiSettingsInput>
export type AiConfiguration = AiSettings & { hasKey: boolean; savedAt?: number }
export const defaultAiSettings: AiSettings = {
  provider: '9router',
  baseUrl: 'http://localhost:20128/v1',
  model: '',
  reasoning: 'balanced',
  timeoutSeconds: 30,
  concurrency: 2,
  questionLimit: 50,
}

export function isAiConfigured(configuration?: AiConfiguration) {
  return Boolean(configuration?.hasKey && configuration.model.trim())
}

export const practiceRequestSchema = z
  .object({
    id: z.uuid(),
    attemptId: z.int().positive(),
    target: z
      .object({ page: z.int().min(0).max(1000), slot: z.int().positive() })
      .strict()
      .optional(),
    skipSlots: z.array(z.int().positive()).max(1000),
  })
  .strict()

export type PracticeRequest = z.infer<typeof practiceRequestSchema>
export type AiModel = {
  id: string
  name: string
  provider?: string
  reasoning: boolean
  vision: boolean
}
export type AiCatalog = {
  models: AiModel[]
  verifiedModel?: string
  fetchedAt: number
  cached: boolean
}
export type PracticeAnswer = {
  page: number
  slot: number
  revision: string
  values: Record<string, string>
  tokens?: number
}
export type PracticeOutcome =
  | { slot: number; status: 'answered'; answer: PracticeAnswer }
  | { slot: number; status: 'skipped' | 'failed' | 'cancelled'; message?: string }

export interface PracticeProgress {
  id: string
  total: number
  outcome?: PracticeOutcome
}

export interface PracticeRunResult {
  total: number
  outcomes: PracticeOutcome[]
}

export type AiResult<T> = { ok: true; data: T } | { ok: false; message: string }
