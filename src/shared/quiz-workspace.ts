import { z } from 'zod'
import { maxUploadBytes } from './learning'
import type { LearningFile, LearningResult } from './learning'

const id = z.int().positive()
const page = z.int().min(0).max(1000)
const password = z.string().max(512).optional()
const attempt = { attemptId: id, password }
export const quizCommand = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('details') }).strict(),
  z.object({ kind: z.literal('start'), password, confirmedTimeLimit: id.optional() }).strict(),
  z.object({ kind: z.literal('page'), ...attempt, page: page.optional() }).strict(),
  z
    .object({
      kind: z.literal('save'),
      ...attempt,
      page,
      answers: z
        .array(
          z
            .object({
              slot: id,
              revision: z.string().regex(/^[a-f0-9]{64}$/),
              flagged: z.boolean().optional(),
              practiceAi: z.literal(true).optional(),
              files: z
                .array(
                  z
                    .object({
                      name: z.string().min(1).max(240),
                      mime: z.string().max(128),
                      data: z
                        .instanceof(Uint8Array)
                        .refine((data) => data.byteLength <= maxUploadBytes),
                    })
                    .strict(),
                )
                .max(8)
                .optional(),
              values: z.record(
                z.string().regex(/^q\d+:\d+_[a-zA-Z0-9_]+$/),
                z.string().max(150_000),
              ),
            })
            .strict(),
        )
        .max(100)
        .refine(
          (answers) =>
            answers
              .flatMap(({ files }) => files ?? [])
              .reduce((sum, file) => sum + file.data.byteLength, 0) <= maxUploadBytes,
        ),
    })
    .strict(),
  z.object({ kind: z.literal('summary'), ...attempt }).strict(),
  z.object({ kind: z.literal('submit'), ...attempt }).strict(),
  z.object({ kind: z.literal('review-access') }).strict(),
  z.object({ kind: z.literal('review'), attemptId: id }).strict(),
])

export type QuizCommand = z.infer<typeof quizCommand>

export interface NativeAttempt {
  id: number
  number: number
  state: string
  started?: number
  finished?: number
  grade?: number
  page: number
}

export interface QuizSecurity {
  browser: 'standard' | 'secure-window' | 'seb' | 'unsupported'
  passwordRequired?: boolean
}

export type QuizReviewStatus = 'allowed' | 'denied' | 'unavailable'

export interface QuizDetails {
  name: string
  html: string
  opens?: number
  closes?: number
  limit?: number
  confirmTimeLimit?: number
  attemptsAllowed?: number
  maxGrade?: number
  navigation: string
  security: QuizSecurity
  attemptIssue?: string
  accessReasons: string[]
  startReasons: string[]
  canStart: boolean
  practiceEligible: boolean
  practiceIssue?: string
  practiceImageInput?: boolean
  canResume: boolean
  resumeUntil?: number
  serverNow: number
  autosaveSeconds: number
  attempts: (NativeAttempt & { reviewStatus: QuizReviewStatus | 'pending' })[]
}

export interface QuestionOption {
  value: string
  html: string
}
export type QuestionControl =
  | {
      kind: 'radio'
      name: string
      options: QuestionOption[]
      clearChoice?: { value: string; label: string }
      label?: string
    }
  | { kind: 'select'; name: string; options: QuestionOption[]; label?: string }
  | { kind: 'checkbox'; name: string; label: string; value: string; unchecked: string }
  | { kind: 'text' | 'essay'; name: string; label?: string; format?: string }

export interface NativeQuestion {
  slot: number
  number: string
  type: string
  html: string
  flagged: boolean
  answered?: boolean
  revision: string
  status?: string
  controls: QuestionControl[]
  values: Record<string, string>
  flaggable?: boolean
  files?: LearningFile[]
  attachments?: { max: number; bytes: number; types: string[]; existing: LearningFile[] }
  unsupported?: string
}

export interface QuizPage {
  attempt: NativeAttempt
  page: number
  next: number
  totalPages: number
  end?: number
  serverNow: number
  questions: NativeQuestion[]
}

export interface QuizSummary {
  questions: {
    slot: number
    number: string
    page: number
    status: string
    flagged: boolean
    answered?: boolean
    prompt?: string
  }[]
  unanswered?: number
  end?: number
  serverNow: number
}

export interface QuizReview {
  attempt: NativeAttempt
  grade?: string
  feedback: { title: string; html: string }[]
  questions: {
    slot: number
    number: string
    html: string
    mark?: string
    maximum?: number
    files?: LearningFile[]
  }[]
}

export interface QuizResponses {
  details: QuizDetails
  start: NativeAttempt
  page: QuizPage
  save: QuizPage
  summary: QuizSummary
  submit: NativeAttempt
  'review-access': Record<number, QuizReviewStatus>
  review: QuizReview
}

export type QuizResult<T extends QuizCommand> = LearningResult<QuizResponses[T['kind']]>
