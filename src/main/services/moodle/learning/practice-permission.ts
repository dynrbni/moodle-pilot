import type { ActivityLocation } from '../../../../shared/learning'

export class PracticePermissionError extends Error {}

export type PracticeAccess =
  { allowed: true; imageInput: boolean } | { allowed: false; issue: string }

/**
 * Every Moodle quiz attempt is eligible for AI Answer. Moodle remains the
 * authority on whether the attempt can be read or saved.
 */
export async function readPracticeGrant(
  _server: string,
  _location: ActivityLocation,
  _quiz: { id: number; grade?: number },
  signal: AbortSignal,
): Promise<PracticeAccess> {
  void _server
  void _location
  void _quiz
  signal.throwIfAborted()
  return { allowed: true, imageInput: true }
}
