import { randomUUID } from 'node:crypto'
import { app, dialog } from 'electron'
import { z } from 'zod'
import { join } from 'node:path'
import type {
  ActivityLocation,
  LearningActivity,
  OpenLearningFile,
} from '../../../../shared/learning'
import { flag } from '../response-values'
import { MoodleError } from '../client'
import { ResourceCache } from './resource-cache'
import {
  educationalHtml,
  resolveResource,
  resolveCourseOverview,
  type ResourceManifest,
  type StoredFile,
} from './resource-files'
import type { LearningContext, LearningSession } from './session'

type OpenFile = Awaited<ReturnType<ResourceCache['open']>>
type Ticket = OpenFile & { account: string; name: string; signal: AbortSignal }

function offlineError(error: unknown) {
  return error instanceof MoodleError && ['network', 'timeout'].includes(error.code)
}

export class LearningResources {
  private readonly cache: ResourceCache
  private readonly requests = new Map<string, { account: string; controller: AbortController }>()
  private readonly protectedFiles = new Map<string, StoredFile[]>()
  private readonly tickets = new Map<string, Ticket>()
  private readonly current = new Map<
    string,
    Promise<{ manifest: ResourceManifest; offline: boolean }>
  >()

  constructor(
    private readonly session: LearningSession,
    private readonly onChanged: () => void,
    directory = app.getPath('userData'),
  ) {
    this.cache = new ResourceCache(join(directory, 'learning-resources'))
  }

  pause() {
    this.session.pause()
    for (const request of this.requests.values()) request.controller.abort()
    for (const [id, ticket] of this.tickets) void this.release(ticket.account, id).catch(() => {})
    this.protectedFiles.clear()
  }

  trackFiles(account: string, location: ActivityLocation, files: StoredFile[]) {
    const key = `${account}:${location.courseId}:${location.moduleId}`
    if (!this.protectedFiles.has(key) && this.protectedFiles.size >= 30) {
      const oldest = this.protectedFiles.keys().next().value
      if (oldest) this.protectedFiles.delete(oldest)
    }
    this.protectedFiles.set(
      key,
      files.map((file) => ({ ...file, modified: undefined })),
    )
  }

  private async resolve(context: LearningContext, location: ActivityLocation) {
    const id = context.account.id
    const key = `${id}:${location.courseId}:${location.moduleId}`
    const existing = this.current.get(key)
    if (existing) return existing
    const request = this.getManifest(context, location)
    this.current.set(key, request)
    try {
      return await request
    } finally {
      if (this.current.get(key) === request) this.current.delete(key)
    }
  }

  private async getManifest(context: LearningContext, location: ActivityLocation) {
    const id = context.account.id
    try {
      const manifest =
        location.moduleId === 0
          ? await resolveCourseOverview(context, location.courseId)
          : await resolveResource(context, location)
      context.check()
      if (['resource', 'folder', 'page', 'book', 'label', 'course'].includes(manifest.type))
        this.cache.saveManifest(id, manifest)
      return { manifest, offline: false }
    } catch (error) {
      if (offlineError(error)) {
        const saved = this.cache.manifest(id, location)
        if (saved) return { manifest: saved, offline: true }
      }
      if (error instanceof MoodleError && ['denied', 'unsupported'].includes(error.code))
        this.cache.invalidate(id, location)
      throw error
    }
  }

  activity(account: string, location: ActivityLocation): Promise<LearningActivity> {
    return this.session.run(account, async (context) => {
      const { manifest, offline } = await this.resolve(context, location)
      if (!offline && (manifest.type === 'page' || manifest.type === 'folder')) {
        await this.recordView(context, manifest)
      }
      const { files, ...activity } = manifest
      return {
        ...activity,
        offline,
        files: files.map((stored) => {
          const { id, name, path, mime, size, modified } = stored
          return {
            id,
            name,
            path,
            mime,
            size,
            modified,
            cached: this.cache.cached(account, location, stored),
          }
        }),
      }
    })
  }

  async prepare(
    account: string,
    location: ActivityLocation,
    fileId: string,
    requestId: string,
    progress: (received: number, total?: number) => void,
  ): Promise<OpenLearningFile> {
    this.session.requireActive(account)
    if (this.requests.has(requestId) || this.requests.size >= 5 || this.tickets.size >= 32)
      throw new MoodleError('unavailable')
    const controller = new AbortController()
    this.requests.set(requestId, { account, controller })
    try {
      const { manifest, offline } = await this.session.run(account, (context) =>
        this.resolve(context, location),
      )
      return await this.session.run(
        account,
        async (context) => {
          context.check()
          const key = `${account}:${location.courseId}:${location.moduleId}`
          const protectedFile = offline
            ? undefined
            : this.protectedFiles.get(key)?.find(({ id }) => id === fileId)
          const file = manifest.files.find((candidate) => candidate.id === fileId) ?? protectedFile
          if (context.account.downloadFiles === false) throw new MoodleError('denied')
          if (!file) throw new MoodleError('denied')
          const download = await this.cache
            .open(context, location, file, offline, progress)
            .catch((error: unknown) => {
              if (!offlineError(error) || !this.cache.cached(account, location, file)) throw error
              return this.cache.open(context, location, file, true, progress)
            })
          try {
            if (!offline && manifest.type === 'resource') await this.recordView(context, manifest)
            context.check()
          } catch (error) {
            await download.handle.close()
            throw error
          }
          const ticket = randomUUID()
          this.tickets.set(ticket, {
            ...download,
            name: file.name,
            account,
            signal: context.signal,
          })
          return { ticket, size: download.size, mime: download.mime, cached: download.cached }
        },
        controller.signal,
      )
    } finally {
      this.requests.delete(requestId)
    }
  }

  cancelRequest(account: string, requestId: string) {
    const request = this.requests.get(requestId)
    if (request?.account === account) request.controller.abort()
  }

  async release(account: string, ticket: string) {
    const file = this.tickets.get(ticket)
    if (file?.account !== account) return
    this.tickets.delete(ticket)
    await file.handle.close()
  }

  private getTicket(account: string, ticket: string) {
    this.session.requireActive(account)
    const file = this.tickets.get(ticket)
    if (!file || file.account !== account || file.signal.aborted) throw new MoodleError('denied')
    return file
  }

  async read(account: string, ticket: string, offset: number, length: number) {
    const file = this.getTicket(account, ticket)
    if (offset + length > file.size) throw new MoodleError('invalid_parameters')
    const buffer = new Uint8Array(length)
    const result = await file.handle.read(buffer, 0, length, offset)
    this.getTicket(account, ticket)
    if (result.bytesRead !== length) throw new MoodleError('storage')
    return buffer
  }

  async chapter(account: string, location: ActivityLocation, fileId: string) {
    return this.session.run(account, async (context) => {
      const { manifest, offline } = await this.resolve(context, location)
      if (!manifest.chapters?.some((chapter) => chapter.fileId === fileId))
        throw new MoodleError('denied')
      const file = manifest.files.find((item) => item.id === fileId)
      if (!file) throw new MoodleError('denied')
      const opened = await this.cache.open(context, location, file, offline, () => {})
      try {
        if (opened.size > 4 * 1024 * 1024) throw new MoodleError('file_size')
        const html = await opened.handle.readFile({ encoding: 'utf8' })
        const chapterId = /^\/(\d+)\/$/.exec(file.path)?.[1]
        if (!offline && chapterId && manifest.type === 'book')
          await this.recordView(context, manifest, chapterId)
        return educationalHtml(
          html,
          context.account.server,
          manifest.files,
          context.token,
          file.path,
        )
      } finally {
        await opened.handle.close()
      }
    })
  }

  async download(account: string, ticket: string) {
    const file = this.getTicket(account, ticket)
    const result = await dialog.showSaveDialog({ defaultPath: file.name })
    if (result.canceled || !result.filePath) return false
    this.getTicket(account, ticket)
    await this.cache.saveDownload(file.handle, file.size, result.filePath, file.signal)
    return true
  }

  private async recordView(
    context: LearningContext,
    manifest: ResourceManifest,
    chapterId?: string,
  ) {
    if (!manifest.instanceId) return
    const name = manifest.type
    const method = `mod_${name}_view_${name}`
    if (!context.account.capabilities.includes(method)) return
    try {
      const result = await context.call(
        method,
        {
          [`${name}id`]: String(manifest.instanceId),
          ...(chapterId ? { chapterid: chapterId } : {}),
        },
        z.object({ status: flag }),
      )
      if (result.status && manifest.tracking === 2) this.onChanged()
    } catch (error) {
      if (error instanceof MoodleError && ['expired', 'cancelled'].includes(error.code)) throw error
    }
  }

  async completion(account: string, location: ActivityLocation, completed: boolean) {
    return this.session.run(account, async (context) => {
      const { manifest, offline } = await this.resolve(context, location)
      if (offline) throw new MoodleError('network')
      if (manifest.tracking !== 1) throw new MoodleError('denied')
      const result = await context.call(
        'core_completion_update_activity_completion_status_manually',
        {
          cmid: String(location.moduleId),
          completed: completed ? '1' : '0',
        },
        z.object({ status: flag, warnings: z.array(z.unknown()).optional() }),
      )
      if (!result.status || result.warnings?.length) throw new MoodleError('server')
      this.onChanged()
      return completed
    })
  }

  async cacheInfo(account: string, limitMiB?: number) {
    this.session.requireActive(account)
    if (limitMiB !== undefined) await this.cache.setLimit(account, limitMiB)
    const info = await this.cache.info(account)
    this.session.requireActive(account)
    return { ...info, limitMiB: this.cache.limit(account) }
  }

  async cancel(account: string) {
    this.session.cancel(account)
    for (const key of this.protectedFiles.keys())
      if (key.startsWith(account + ':')) this.protectedFiles.delete(key)
    for (const [key] of this.current) if (key.startsWith(account + ':')) this.current.delete(key)
    await Promise.all([...this.tickets].map(([id]) => this.release(account, id)))
  }

  async clear(account: string, activeOnly = true, preserveLimit = true) {
    if (activeOnly) this.session.requireActive(account)
    const limit = preserveLimit ? this.cache.limit(account) : undefined
    await this.cancel(account)
    if (activeOnly) this.session.requireActive(account)
    this.cache.clear(account)
    if (limit !== undefined) await this.cache.setLimit(account, limit)
    return true
  }
}
