import { z } from 'zod'
import { moodleErrorCodes } from '../../../shared/accounts'
import { diagnosticCapabilities, diagnosticServices } from '../../../shared/diagnostics'

const metric = z.int().nonnegative().optional()
const knownMethods = Object.values(diagnosticCapabilities).flat()

export const diagnosticReportSchema = z.object({
  server: z.url(),
  version: z
    .string()
    .regex(/^\d{4,14}(?:\.\d{1,6})?$/)
    .optional(),
  release: z
    .string()
    .regex(/^\d+(?:\.\d+){1,2}$/)
    .optional(),
  session: z.enum(['saved', 'temporary', 'signed_out', 'unavailable']),
  connection: z.enum(['reachable', 'unreachable', 'not_tested']),
  authentication: z.enum(['verified', 'failed', 'not_tested']),
  capabilityCount: z.int().nonnegative(),
  capabilities: z.record(
    z.string().refine((method) => knownMethods.some((known) => known === method)),
    z.boolean(),
  ),
  syncStatus: z.enum([
    'idle',
    'syncing',
    'synced',
    'partial',
    'offline',
    'reauthenticate',
    'error',
  ]),
  lastAttempt: metric,
  lastSuccessfulSync: metric,
  services: z.partialRecord(
    z.enum(diagnosticServices),
    z.object({
      state: z.enum([
        'operational',
        'partial',
        'restricted',
        'unsupported',
        'failed',
        'not_tested',
      ]),
      durationMs: metric,
      validation: z.enum(['passed', 'failed', 'not_received']).optional(),
      error: z.enum(moodleErrorCodes).optional(),
      returned: metric,
      persisted: metric,
      at: metric,
      method: z
        .string()
        .refine((method) => knownMethods.some((known) => known === method))
        .optional(),
      restricted: metric,
    }),
  ),
  displayed: z.partialRecord(z.enum(diagnosticServices), z.int().nonnegative()),
})
