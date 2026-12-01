import { z } from 'zod'

export const accountIdSchema = z.string().regex(/^[a-f0-9]{64}$/)

export const signInSchema = z.object({
  server: z.string().trim().min(1).max(2048),
  username: z.string().trim().min(1).max(255),
  password: z.string().min(1).max(4096),
  allowLocalHttp: z.boolean(),
  reauthenticateId: accountIdSchema.optional(),
})

export const accountSchema = z.object({
  id: accountIdSchema,
  server: z.url(),
  userId: z.int().positive(),
  username: z.string().min(1),
  displayName: z.string().min(1),
  institution: z.string().min(1),
  capabilities: z.array(z.string()),
  uploadFiles: z.boolean().optional(),
  downloadFiles: z.boolean().optional(),
  maxUploadBytes: z.int().nonnegative().optional(),
  moodleVersion: z.string().optional(),
  moodleRelease: z.string().optional(),
})
