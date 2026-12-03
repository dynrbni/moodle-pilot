import { app, BrowserWindow, Notification, powerMonitor } from 'electron'
import { join } from 'node:path'
import { academicChannels } from '../../../shared/academic'
import type {
  AcademicData,
  AcademicSection,
  AcademicStatus,
  Dataset,
} from '../../../shared/academic'
import type { DiagnosticService, DiagnosticServices } from '../../../shared/diagnostics'
import type { MoodleErrorCode } from '../../../shared/accounts'
import { AcademicCache } from '../../database/academic-cache'
import type { AccountService } from './account-service'
import type { ReadSet } from './academic'
import { AcademicReader, sectionMethods } from './academic'
import { MoodleError } from './client'
import { readSyncSettings } from './sync-settings'
import { serviceResult } from './telemetry'

function empty(): AcademicStatus {
  return {
    status: 'idle',
    snapshot: {
      courses: { state: 'pending', items: [] },
      assignments: { state: 'pending', items: [] },
      quizzes: { state: 'pending', items: [] },
      events: { state: 'pending', items: [] },
      grades: { state: 'pending', items: [] },
    },
  }
}

function fail<T>(previous: Dataset<T>, error: MoodleErrorCode): Dataset<T> {
  const updatedAt = 'updatedAt' in previous ? previous.updatedAt : undefined
  return { state: 'error', items: previous.items, updatedAt, error }
}

export class Synchronization {
  private cache: AcademicCache | undefined
  private readonly jobs = new Map<
    string,
    { controller: AbortController; pending: Promise<AcademicStatus> }
  >()
  private lastOnlineCheck = 0
  private interval: ReturnType<typeof setInterval> | undefined
  private readonly notifiedDeadlines = new Map<string, number>()

  private readonly resume = () => this.background()

  constructor(
    private readonly accounts: AccountService,
    private readonly directory = app.getPath('userData'),
    private readonly enabled = () => true,
  ) {
    this.schedule()
    powerMonitor.on('resume', this.resume)
  }

  pause() {
    for (const job of this.jobs.values()) job.controller.abort()
  }

  async dispose() {
    clearInterval(this.interval)
    powerMonitor.removeListener('resume', this.resume)
    this.pause()
    await Promise.allSettled([...this.jobs.values()].map((job) => job.pending))
    await this.cache?.close()
  }

  schedule() {
    clearInterval(this.interval)
    try {
      const settings = readSyncSettings(this.directory)
      if (!settings.automatic) return
      this.interval = setInterval(() => this.background(), settings.intervalMinutes * 60_000)
      this.interval.unref()
    } catch {
      this.notify()
    }
  }

  private database() {
    return (this.cache ??= new AcademicCache(join(this.directory, 'academic.sqlite')))
  }

  async cached(accountId: string): Promise<AcademicStatus> {
    const cached = (await this.database().read(accountId)) ?? empty()
    return this.jobs.has(accountId) ? { ...cached, status: 'syncing' } : cached
  }

  async current(activeId: string): Promise<AcademicStatus> {
    if (this.accounts.list().activeId !== activeId) throw new MoodleError('cancelled')
    const cached = await this.cached(activeId)
    if (this.accounts.list().activeId !== activeId) throw new MoodleError('cancelled')
    return cached
  }

  sync(activeId: string): Promise<AcademicStatus> {
    if (this.accounts.list().activeId !== activeId) throw new MoodleError('cancelled')
    const existing = this.jobs.get(activeId)
    if (existing) return existing.pending
    const controller = new AbortController()
    const pending = this.run(activeId, controller.signal).finally(() => {
      this.jobs.delete(activeId)
      this.notify(activeId)
    })
    this.jobs.set(activeId, { controller, pending })
    this.notify(activeId)
    return pending
  }

  background(initial = false) {
    if (!this.enabled()) return
    try {
      if (!initial && !readSyncSettings(this.directory).automatic) return
      const { activeId, entries } = this.accounts.list()
      if (
        entries.some(
          ({ id, session }) => id === activeId && ['saved', 'temporary'].includes(session),
        )
      ) {
        if (activeId) void this.sync(activeId).catch(() => this.notify(activeId))
      }
    } catch {
      this.notify()
    }
  }

  reconnected() {
    if (Date.now() - this.lastOnlineCheck < 15_000) return
    this.lastOnlineCheck = Date.now()
    this.background()
  }

  async cancel(id: string) {
    const job = this.jobs.get(id)
    job?.controller.abort()
    await job?.pending.catch(() => {})
  }

  async remove(id: string) {
    await this.cancel(id)
    await this.database().remove(id)
  }

  private notify(accountId?: string) {
    if (!this.enabled()) return
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.webContents.isDestroyed())
        window.webContents.send(academicChannels.changed, accountId)
    }
  }

  private notifyDeadlines(accountId: string, events: AcademicData['events']) {
    if (!Notification.isSupported()) return
    const now = Date.now() / 1000
    for (const [key, date] of this.notifiedDeadlines) {
      if (date < now) this.notifiedDeadlines.delete(key)
    }
    const soon = events.filter(({ id, date }) => {
      const key = `${accountId}:${id}`
      if (date < now || date > now + 3600 || this.notifiedDeadlines.get(key) === date) return false
      this.notifiedDeadlines.set(key, date)
      return true
    })
    if (soon.length)
      new Notification({
        title: 'MoodlePilot',
        body:
          soon.length === 1
            ? 'A Moodle deadline is due within an hour.'
            : `${soon.length} Moodle deadlines are due within an hour.`,
      }).show()
  }

  private async run(id: string, signal: AbortSignal): Promise<AcademicStatus> {
    const settings = readSyncSettings(this.directory)
    const previous = (await this.database().read(id)) ?? empty()
    const snapshot = { ...previous.snapshot }
    const services: DiagnosticServices = {}
    const lastAttempt = Date.now()
    const session = this.accounts.session(id)
    const ensureActive = () => {
      if (signal.aborted || this.accounts.list().activeId !== id) throw new MoodleError('cancelled')
    }
    let writes = Promise.resolve()
    const publish = (
      status: AcademicStatus['status'],
      lastSuccessfulSync = previous.lastSuccessfulSync,
    ) => {
      const state: AcademicStatus = {
        status: status === 'syncing' ? 'partial' : status,
        snapshot: { ...snapshot },
        lastAttempt,
        lastSuccessfulSync,
        services: { ...services },
      }
      writes = writes.then(async () => {
        ensureActive()
        await this.database().write(id, state)
        this.notify(id)
      })
      return writes.then(() => state)
    }

    ensureActive()
    const started = performance.now()
    let profile = session.account
    try {
      const checked = await this.accounts.check(id, {
        signal,
        retries: Math.min(1, settings.readRetries),
        timeoutMs: settings.timeoutSeconds * 1000,
      })
      ensureActive()
      profile = checked.entries.find((entry) => entry.id === id) ?? profile
      services.profile = serviceResult(started, undefined, 1, 1)
    } catch (error) {
      ensureActive()
      if (!(error instanceof MoodleError)) throw error
      services.profile = serviceResult(started, error.code)
      snapshot.courses = failedDataset(snapshot.courses, error.code)
      snapshot.assignments = failedDataset(snapshot.assignments, error.code)
      snapshot.quizzes = failedDataset(snapshot.quizzes, error.code)
      snapshot.events = failedDataset(snapshot.events, error.code)
      snapshot.grades = failedDataset(snapshot.grades, error.code)
      return publish(
        error.code === 'expired'
          ? 'reauthenticate'
          : ['network', 'timeout'].includes(error.code)
            ? 'offline'
            : 'error',
      )
    }

    const reader = new AcademicReader(profile, session.client, session.token, signal, settings)
    const measure = async <T>(
      service: DiagnosticService,
      supported: boolean,
      loader: () => Promise<ReadSet<T>>,
      count: (items: T[]) => number = (items) => items.length,
    ) => {
      const start = performance.now()
      if (!supported) {
        services[service] = { state: 'unsupported', error: 'unsupported' }
        return { failure: 'unsupported' as const }
      }
      try {
        const data = await loader()
        ensureActive()
        services[service] = {
          ...serviceResult(
            start,
            data.issue,
            data.received ?? count(data.items),
            count(data.items),
          ),
          method: data.method,
          restricted: data.restricted,
        }
        return { data }
      } catch (error) {
        ensureActive()
        if (!(error instanceof MoodleError)) throw error
        services[service] = serviceResult(start, error.code)
        return { failure: error.code }
      }
    }
    const has = (key: AcademicSection) =>
      sectionMethods[key].some((method) => reader.supports(method))

    async function refresh<T>(
      key: AcademicSection,
      cached: Dataset<T[]>,
      loader: () => Promise<ReadSet<T>>,
      set: (value: Dataset<T[]>) => void,
    ) {
      const { data, failure } = await measure(key, has(key), loader)
      if (data) set(dataset(data.items, Date.now(), data.issue))
      else if (failure) {
        set(failedDataset(cached, failure))
        const diagnostic = services[key]
        if (diagnostic) diagnostic.persisted = cached.items.length
      }
      await publish('syncing')
    }

    const courses = measure('courses', has('courses'), async () => ({
      items: await reader.courses(),
    })).then(async ({ data, failure }) => {
      if (!data) {
        if (failure) snapshot.courses = failedDataset(snapshot.courses, failure)
        await publish('syncing')
        return
      }
      const previousCourses = new Map(
        previous.snapshot.courses.items.map((course) => [course.id, course]),
      )
      snapshot.courses = dataset(
        data.items.map((course) => ({
          ...course,
          sections: previousCourses.get(course.id)?.sections,
        })),
        Date.now(),
      )
      await publish('syncing')
      return data.items
    })

    const inventory = courses.then(async (items) => {
      if (!items) return
      const { data } = await measure(
        'contents',
        reader.supports('core_course_get_contents'),
        () => reader.contents(items, previous.snapshot.courses.items),
        (rows) => rows.reduce((total, course) => total + (course.sections?.length ?? 0), 0),
      )
      if (data) snapshot.courses = dataset(data.items, Date.now(), data.issue)
      else if (services.contents?.state === 'unsupported')
        snapshot.courses = dataset(items, Date.now())
      await publish('syncing')
      return data?.items ?? items
    })

    const tasks = [
      inventory,
      refresh(
        'assignments',
        snapshot.assignments,
        () => reader.assignments(previous.snapshot.assignments.items, true, () => inventory),
        (value) => {
          snapshot.assignments = value
        },
      ),
      refresh(
        'quizzes',
        snapshot.quizzes,
        () => reader.quizzes(previous.snapshot.quizzes.items),
        (value) => {
          snapshot.quizzes = value
        },
      ),
      refresh(
        'events',
        snapshot.events,
        () => reader.events(async () => (await courses) ?? []),
        (value) => {
          snapshot.events = value
        },
      ),
      refresh(
        'grades',
        snapshot.grades,
        async () => {
          const items = await courses
          if (!items) throw new MoodleError('course_dependency')
          return reader.grades(items, previous.snapshot.grades.items)
        },
        (value) => {
          snapshot.grades = value
        },
      ),
    ]
    for (const result of await Promise.allSettled(tasks)) {
      if (result.status === 'rejected') throw result.reason
    }
    ensureActive()

    const results = Object.values(services)
    const expired = results.some(({ error }) => error === 'expired')
    if (expired) this.accounts.expire(id, session.token)
    const hasFailure = results.some(({ state }) =>
      ['partial', 'failed', 'restricted'].includes(state),
    )
    const status = expired ? 'reauthenticate' : hasFailure ? 'partial' : 'synced'
    const saved = await publish(
      status,
      status === 'synced' ? Date.now() : previous.lastSuccessfulSync,
    )
    if (settings.deadlineNotifications && snapshot.events.state === 'ready')
      this.notifyDeadlines(id, snapshot.events.items)
    return saved
  }
}

function dataset<T>(items: T, updatedAt: number, issue?: MoodleErrorCode): Dataset<T> {
  return issue
    ? { state: 'partial', items, updatedAt, error: issue }
    : { state: 'ready', items, updatedAt }
}

function failedDataset<T>(previous: Dataset<T>, error: MoodleErrorCode): Dataset<T> {
  if (error === 'unsupported' && !('updatedAt' in previous))
    return { state: 'unsupported', items: previous.items }
  return fail(previous, error)
}
