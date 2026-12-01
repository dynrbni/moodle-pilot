import { app, BrowserWindow, Notification, powerMonitor } from 'electron'
import { join } from 'node:path'
import { academicChannels } from '../../../shared/academic'
import type {
  AcademicData,
  AcademicSection,
  AcademicStatus,
  Dataset,
} from '../../../shared/academic'
import type { MoodleErrorCode } from '../../../shared/accounts'
import { AcademicCache } from '../../database/academic-cache'
import type { AccountService } from './account-service'
import { AcademicReader, sectionMethods } from './academic'
import { MoodleError } from './client'
import { readSyncSettings } from './sync-settings'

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

  constructor(private readonly accounts: AccountService) {
    this.schedule()
    app.once('will-quit', () => clearInterval(this.interval))
    powerMonitor.on('resume', () => this.background())
  }

  schedule() {
    clearInterval(this.interval)
    try {
      const settings = readSyncSettings()
      if (!settings.automatic) return
      this.interval = setInterval(() => this.background(), settings.intervalMinutes * 60_000)
      this.interval.unref()
    } catch {
      this.notify()
    }
  }

  private database() {
    return (this.cache ??= new AcademicCache(join(app.getPath('userData'), 'academic.sqlite')))
  }

  async current(activeId: string): Promise<AcademicStatus> {
    if (this.accounts.list().activeId !== activeId) throw new MoodleError('cancelled')
    const cached = (await this.database().read(activeId)) ?? empty()
    return this.jobs.has(activeId) ? { ...cached, status: 'syncing' } : cached
  }

  sync(): Promise<AcademicStatus> {
    const activeId = this.accounts.list().activeId
    if (!activeId) throw new MoodleError('not_found')
    const existing = this.jobs.get(activeId)
    if (existing) return existing.pending
    const controller = new AbortController()
    const pending = this.run(activeId, controller.signal).finally(() => {
      this.jobs.delete(activeId)
      this.notify()
    })
    this.jobs.set(activeId, { controller, pending })
    this.notify()
    return pending
  }

  background(initial = false) {
    try {
      if (!initial && !readSyncSettings().automatic) return
      const { activeId, entries } = this.accounts.list()
      if (
        entries.some(
          ({ id, session }) => id === activeId && ['saved', 'temporary'].includes(session),
        )
      ) {
        void this.sync().catch(() => {})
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

  private notify() {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.webContents.isDestroyed()) window.webContents.send(academicChannels.changed)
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
    const settings = readSyncSettings()
    const previous = (await this.database().read(id)) ?? empty()
    const session = this.accounts.session(id)
    const snapshot = { ...previous.snapshot }
    const lastAttempt = Date.now()
    let sessionError: MoodleErrorCode | undefined
    let profile = session.account

    try {
      await this.accounts.check(id, {
        signal,
        retries: Math.min(1, settings.readRetries),
        timeoutMs: settings.timeoutSeconds * 1000,
      })
      profile = this.accounts.session(id).account
    } catch (error) {
      if (!(error instanceof MoodleError) || signal.aborted) throw error
      sessionError = error.code
    }

    const reader = new AcademicReader(profile, session.client, session.token, signal, settings)
    const refresh = async <K extends AcademicSection>(
      key: K,
      loader: () => Promise<AcademicData[K]>,
    ): Promise<Dataset<AcademicData[K]>> => {
      if (sessionError) return fail(previous.snapshot[key], sessionError)
      if (!reader.supports(sectionMethods[key]))
        return { state: 'unsupported', items: [] as AcademicData[K] }
      try {
        return { state: 'ready', items: await loader(), updatedAt: Date.now() }
      } catch (error) {
        if (!(error instanceof MoodleError) || signal.aborted) throw error
        if (error.code === 'expired') sessionError = 'expired'
        return fail(previous.snapshot[key], error.code)
      }
    }

    snapshot.courses = await refresh('courses', () => reader.courses())
    const courses = snapshot.courses.items
    async function byCourse<T>(load: () => Promise<T[]>): Promise<T[]> {
      if (snapshot.courses.state === 'error') throw new MoodleError(snapshot.courses.error)
      if (snapshot.courses.state === 'unsupported') throw new MoodleError('unavailable')
      return courses.length ? load() : []
    }

    snapshot.assignments = await refresh('assignments', () =>
      byCourse(() => reader.assignments(courses)),
    )
    snapshot.quizzes = await refresh('quizzes', () => byCourse(() => reader.quizzes(courses)))
    snapshot.events = await refresh('events', () => reader.events())
    snapshot.grades = await refresh('grades', () => byCourse(() => reader.grades(courses)))

    if (signal.aborted) throw new MoodleError('cancelled')
    if (sessionError === 'expired') this.accounts.expire(id, session.token)
    const datasets = Object.values(snapshot)
    const anyError = datasets.some(({ state }) => state === 'error')
    const status: AcademicStatus = {
      snapshot,
      lastAttempt,
      status:
        sessionError === 'expired'
          ? 'reauthenticate'
          : sessionError === 'network' || sessionError === 'timeout'
            ? 'offline'
            : sessionError
              ? 'error'
              : anyError
                ? 'partial'
                : 'synced',
    }
    await this.database().write(id, status)
    if (settings.deadlineNotifications && snapshot.events.state === 'ready')
      this.notifyDeadlines(id, snapshot.events.items)
    return status
  }
}
