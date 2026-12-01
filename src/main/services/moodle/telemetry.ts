import type { MoodleErrorCode } from '../../../shared/accounts'
import type { ServiceDiagnostics } from '../../../shared/diagnostics'

export function serviceResult(
  started: number,
  error?: MoodleErrorCode,
  returned?: number,
  persisted?: number,
): ServiceDiagnostics {
  const state =
    returned !== undefined
      ? error
        ? 'partial'
        : 'operational'
      : error === 'denied'
        ? 'restricted'
        : error === 'unsupported' || error === 'unsupported_version'
          ? 'unsupported'
          : 'failed'
  return {
    state,
    durationMs: Math.round(performance.now() - started),
    at: Date.now(),
    validation:
      error === 'response_schema' ? 'failed' : returned === undefined ? 'not_received' : 'passed',
    returned,
    persisted,
    error,
  }
}
