import {
  diagnosticCapabilities,
  diagnosticLabels,
  diagnosticServices,
} from '../../../shared/diagnostics'
import type {
  DiagnosticAction,
  DiagnosticReport,
  DiagnosticService,
  DiagnosticServices,
  ServiceDiagnostics,
} from '../../../shared/diagnostics'
import type { AcademicSnapshot } from '../../../shared/academic'
import type { AccountService } from './account-service'
import { AcademicReader, sectionMethods } from './academic'
import { MoodleError, normalizeMoodleUrl } from './client'
import type { Synchronization } from './synchronization'
import { readSyncSettings } from './sync-settings'
import { diagnosticReportSchema } from './diagnostic-schema'
import { serviceResult } from './telemetry'

function counts(snapshot: AcademicSnapshot): DiagnosticReport['displayed'] {
  return {
    courses: snapshot.courses.items.length,
    contents: snapshot.courses.items.reduce(
      (count, course) => count + (course.sections?.length ?? 0),
      0,
    ),
    assignments: snapshot.assignments.items.length,
    quizzes: snapshot.quizzes.items.length,
    events: snapshot.events.items.length,
    grades: snapshot.grades.items.length,
  }
}

export class MoodleDiagnostics {
  private readonly results = new Map<string, DiagnosticServices>()
  private readonly running = new Map<string, Promise<DiagnosticReport>>()

  constructor(
    private readonly accounts: AccountService,
    private readonly sync: Synchronization,
    private readonly directory?: string,
  ) {}

  async report(id: string): Promise<DiagnosticReport> {
    const account = this.accounts.list().entries.find((entry) => entry.id === id)
    if (!account) throw new MoodleError('not_found')
    const status = await this.sync.cached(id)
    const services: DiagnosticServices = { ...status.services }
    const probes = this.results.get(id)
    for (const service of diagnosticServices) {
      const probe = probes?.[service]
      const saved = services[service]
      if (probe && (probe.at ?? 0) >= (saved?.at ?? 0)) {
        services[service] = { ...probe, persisted: saved?.persisted }
      }
    }
    const profile = services.profile
    const hasSession = account.session === 'saved' || account.session === 'temporary'
    return diagnosticReportSchema.parse({
      server: normalizeMoodleUrl(account.server, true),
      version: account.moodleVersion?.match(/^\d{4,14}(?:\.\d{1,6})?$/)?.[0],
      release: account.moodleRelease?.match(/^\d+(?:\.\d+){1,2}/)?.[0],
      session: account.session,
      connection: !profile
        ? 'not_tested'
        : profile.error === 'network' || profile.error === 'timeout'
          ? 'unreachable'
          : profile.error === 'storage' || profile.error === 'cancelled'
            ? 'not_tested'
            : 'reachable',
      authentication: !hasSession
        ? 'failed'
        : profile?.state === 'operational'
          ? 'verified'
          : 'not_tested',
      capabilityCount: account.capabilities.length,
      capabilities: Object.fromEntries(
        Object.values(diagnosticCapabilities)
          .flat()
          .map((method) => [method, account.capabilities.includes(method)]),
      ),
      syncStatus: status.status,
      lastAttempt: status.lastAttempt,
      lastSuccessfulSync: status.lastSuccessfulSync,
      services,
      displayed: counts(status.snapshot),
    })
  }

  run(id: string, action: DiagnosticAction): Promise<DiagnosticReport> {
    const running = this.running.get(id)
    if (running) return running
    const probe = this.probe(id, action).finally(() => this.running.delete(id))
    this.running.set(id, probe)
    return probe
  }

  clear(id: string): void {
    this.results.delete(id)
  }

  private async probe(id: string, action: DiagnosticAction): Promise<DiagnosticReport> {
    if (!this.accounts.list().entries.some((entry) => entry.id === id))
      throw new MoodleError('not_found')
    const previous = this.results.get(id)
    const tested: DiagnosticServices =
      action === 'all' || action === 'connection' ? {} : { ...previous }
    this.results.set(id, tested)
    const start = performance.now()
    const settings = { ...readSyncSettings(this.directory), readRetries: 0 }
    const signal = AbortSignal.timeout(Math.max(45_000, settings.timeoutSeconds * 2000))
    let reader: AcademicReader
    try {
      await this.accounts.check(id, {
        signal,
        retries: 0,
        timeoutMs: settings.timeoutSeconds * 1000,
      })
      const { account, client, token } = this.accounts.session(id)
      reader = new AcademicReader(account, client, token, signal, settings)
      tested.profile = serviceResult(start, undefined, 1)
    } catch (error) {
      if (!(error instanceof MoodleError)) throw error
      tested.profile = serviceResult(start, error.code)
      return this.report(id)
    }

    const probe = async (
      key: DiagnosticService,
      supported: boolean,
      read: () => Promise<{
        items: unknown[]
        issue?: ServiceDiagnostics['error']
        count?: number
        method?: string
        restricted?: number
      }>,
    ) => {
      if (!supported) {
        tested[key] = { state: 'unsupported', error: 'unsupported', at: Date.now() }
        return
      }
      const start = performance.now()
      try {
        const result = await read()
        tested[key] = {
          ...serviceResult(start, result.issue, result.count ?? result.items.length),
          method: result.method,
          restricted: result.restricted,
        }
      } catch (error) {
        if (!(error instanceof MoodleError)) throw error
        tested[key] = serviceResult(start, error.code)
      }
    }
    const isRequested = (key: DiagnosticService) =>
      action === 'all' || action === 'connection' || action === key
    const supported = (key: keyof typeof sectionMethods) =>
      sectionMethods[key].some((method) => reader.supports(method))
    let courseList: ReturnType<AcademicReader['courses']> | undefined
    const courses = () => (courseList ??= reader.courses())

    let inventory: ReturnType<AcademicReader['contents']> | undefined
    const contents = () => (inventory ??= courses().then((items) => reader.contents(items, [])))

    await Promise.all([
      isRequested('courses') &&
        probe('courses', supported('courses'), async () => ({ items: await courses() })),
      isRequested('contents') &&
        probe('contents', reader.supports('core_course_get_contents'), async () => {
          const result = await contents()
          return {
            ...result,
            count: result.items.reduce(
              (count, course) => count + (course.sections?.length ?? 0),
              0,
            ),
          }
        }),
      isRequested('assignments') &&
        probe('assignments', supported('assignments'), () =>
          reader.assignments([], false, async () => {
            if (!supported('courses') || !reader.supports('core_course_get_contents'))
              return undefined
            try {
              return (await contents()).items
            } catch (error) {
              if (error instanceof MoodleError && !['cancelled', 'expired'].includes(error.code))
                return undefined
              throw error
            }
          }),
        ),
      isRequested('quizzes') &&
        probe('quizzes', supported('quizzes'), () => reader.quizzes([], false)),
      isRequested('events') &&
        probe('events', supported('events'), () =>
          reader.events(() =>
            courses().catch((error: unknown) => {
              if (error instanceof MoodleError && !['expired', 'cancelled'].includes(error.code))
                return []
              throw error
            }),
          ),
        ),
      isRequested('grades') &&
        probe('grades', supported('grades'), async () => reader.grades(await courses(), [])),
    ])

    return this.report(id)
  }
}

export function textReport(report: DiagnosticReport): string {
  const sections = diagnosticServices.map((service) => {
    const diagnostic = report.services[service]
    const fields = [
      diagnostic?.durationMs === undefined ? undefined : `${diagnostic.durationMs} ms`,
      diagnostic?.validation && `validation ${diagnostic.validation}`,
      diagnostic?.error,
      diagnostic?.method,
      diagnostic?.restricted && `${diagnostic.restricted} permission warnings`,
      diagnostic?.returned === undefined ? undefined : `${diagnostic.returned} returned`,
      diagnostic?.persisted === undefined ? undefined : `${diagnostic.persisted} persisted`,
      report.displayed[service] === undefined
        ? undefined
        : `${report.displayed[service]} displayed without filters`,
    ].filter(Boolean)
    return `${diagnosticLabels[service]}: ${diagnostic?.state ?? 'not_tested'}${fields.length ? ` (${fields.join(', ')})` : ''}`
  })
  return [
    'MoodlePilot connection diagnostics',
    `Server: ${report.server}`,
    `Moodle: ${report.release ?? 'unknown'} (${report.version ?? 'build unavailable'})`,
    `Connection: ${report.connection}`,
    `Authentication: ${report.authentication}`,
    `Capabilities: ${report.capabilityCount}`,
    `Synchronization: ${report.syncStatus}`,
    `Last attempt: ${report.lastAttempt ? new Date(report.lastAttempt).toISOString() : 'unavailable'}`,
    `Last successful sync: ${report.lastSuccessfulSync ? new Date(report.lastSuccessfulSync).toISOString() : 'unavailable'}`,
    ...sections,
    ...Object.entries(report.capabilities).map(
      ([method, available]) => `${method}: ${available ? 'available' : 'unavailable'}`,
    ),
  ].join('\n')
}
