import { z } from 'zod'
import type { LearningFile, LearningResult } from './learning'

import { maxUploadBytes } from './learning'
const draft = z
  .object({
    text: z.string().max(200_000),
    format: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(4)]),
    revision: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict()
export const assignmentCommand = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('details') }).strict(),
  z.object({ kind: z.literal('read-draft') }).strict(),
  z.object({ kind: z.literal('write-draft'), draft: draft.nullable() }).strict(),
  z
    .object({
      kind: z.literal('save'),
      draft: draft.optional(),
      accepted: z.boolean(),
      revision: z.string().regex(/^[a-f0-9]{64}$/),
      requestId: z.uuid(),
      files: z
        .array(
          z
            .object({
              name: z.string().min(1).max(240),
              mime: z.string().max(128),
              data: z.instanceof(Uint8Array).refine((data) => data.byteLength <= maxUploadBytes),
            })
            .strict(),
        )
        .max(20)
        .refine(
          (files) => files.reduce((sum, file) => sum + file.data.byteLength, 0) <= maxUploadBytes,
        ),
    })
    .strict(),
  z
    .object({
      kind: z.literal('submit'),
      accepted: z.boolean(),
      revision: z.string().regex(/^[a-f0-9]{64}$/),
    })
    .strict(),
])

export type AssignmentDraft = z.infer<typeof draft>
export type AssignmentCommand = z.infer<typeof assignmentCommand>
export { draft as assignmentDraftSchema }

export interface AssignmentWorkspace {
  html: string
  statement?: string
  statementRequired: boolean
  opens?: number
  due?: number
  cutoff?: number
  extension?: number
  status: string
  grading?: string
  grade?: string
  feedback: string[]
  teacherFiles: LearningFile[]
  submissionFiles: LearningFile[]
  feedbackFiles: LearningFile[]
  submission?: { text: string; format: AssignmentDraft['format'] }
  revision: string
  canSave: boolean
  canSubmit: boolean
  draftWorkflow: boolean
  onlineText: boolean
  wordLimit?: number
  upload?: { count: number; bytes: number; types: string[] }
  restriction?: string
}

export interface AssignmentResponses {
  details: AssignmentWorkspace
  'read-draft': AssignmentDraft | null
  'write-draft': boolean
  save: AssignmentWorkspace
  submit: AssignmentWorkspace
}

export type AssignmentResult<T extends AssignmentCommand> = LearningResult<
  AssignmentResponses[T['kind']]
>
