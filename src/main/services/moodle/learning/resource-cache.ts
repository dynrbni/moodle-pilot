import { createHash, randomUUID } from 'node:crypto'
import { createWriteStream, mkdirSync, rmSync, statSync } from 'node:fs'
import { open, readdir, stat, utimes, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { z } from 'zod'
import { readLocalFile, writeLocalFile } from '../../../local-file'
import type { ActivityLocation, LearningCacheInfo } from '../../../../shared/learning'
import { MoodleError } from '../client'
import { manifestSchema, type ResourceManifest, type StoredFile } from './resource-files'
import type { LearningContext } from './session'

const MiB = 1024 * 1024
const maximumFileBytes = 256 * MiB
export const offlineRetentionMs = 7 * 24 * 60 * 60 * 1000
const cacheSettings = z.object({ limitMiB: z.int().min(0).max(4096) })

type Progress = (received: number, total?: number) => void
interface CachedFile {
  handle: Awaited<ReturnType<typeof open>>
  size: number
  mime: string
  cached: boolean
}

function cacheKey(location: ActivityLocation, file: StoredFile) {
  return createHash('sha256')
    .update(
      JSON.stringify([location.courseId, location.moduleId, file.id, file.modified, file.size]),
    )
    .digest('hex')
}

function cacheable(file: StoredFile) {
  return Boolean(file.modified)
}

export function fileMime(header: string | null, file: StoredFile, signature: Buffer) {
  const supplied = header?.split(';')[0]?.toLowerCase() || 'application/octet-stream'
  const indicated = file.mime?.split(';')[0]?.toLowerCase()
  if (supplied === 'application/json' && !/\.json$/i.test(file.name)) {
    if (/"errorcode"\s*:\s*"(invalidtoken|expiredtoken|invalidkey)"/i.test(signature.toString())) {
      throw new MoodleError('expired')
    }
    throw new MoodleError('denied')
  }
  if (supplied === 'text/html' && !/\.html?$/i.test(file.name)) throw new MoodleError('denied')
  if (
    supplied === 'application/pdf' ||
    indicated === 'application/pdf' ||
    /\.pdf$/i.test(file.name)
  ) {
    if (!signature.subarray(0, 1024).includes(Buffer.from('%PDF-')))
      throw new MoodleError('invalid_response')
    return 'application/pdf'
  }
  return supplied === 'application/octet-stream' ? (indicated ?? supplied) : supplied
}

export class ResourceCache {
  constructor(private readonly root: string) {}

  private directory(account: string) {
    return join(this.root, account)
  }

  private manifestPath(account: string, location: ActivityLocation) {
    return join(this.directory(account), `activity-${location.courseId}-${location.moduleId}.json`)
  }

  private settingsPath(account: string) {
    return join(this.directory(account), 'cache-settings.json')
  }

  limit(account: string) {
    return readLocalFile(this.settingsPath(account), cacheSettings)?.limitMiB ?? 512
  }

  async setLimit(account: string, limitMiB: number) {
    mkdirSync(this.directory(account), { recursive: true, mode: 0o700 })
    writeLocalFile(this.settingsPath(account), { limitMiB })
    await this.trim(account)
  }

  manifest(account: string, location: ActivityLocation) {
    const manifest = readLocalFile(this.manifestPath(account, location), manifestSchema)
    if (manifest && Date.now() - manifest.updated <= offlineRetentionMs) return manifest
  }

  saveManifest(account: string, manifest: ResourceManifest) {
    mkdirSync(this.directory(account), { recursive: true, mode: 0o700 })
    const path = this.manifestPath(account, manifest)
    const old = readLocalFile(path, manifestSchema)
    writeLocalFile(path, manifest)
    const current = new Set(manifest.files.map((file) => this.path(account, manifest, file)))
    for (const file of old?.files ?? []) {
      const path = this.path(account, manifest, file)
      if (!current.has(path)) rmSync(path, { force: true })
    }
  }

  invalidate(account: string, location: ActivityLocation) {
    const manifest = readLocalFile(this.manifestPath(account, location), manifestSchema)
    rmSync(this.manifestPath(account, location), { force: true })
    for (const file of manifest?.files ?? [])
      rmSync(this.path(account, location, file), { force: true })
  }

  private path(account: string, location: ActivityLocation, file: StoredFile) {
    return join(this.directory(account), `${cacheKey(location, file)}.bin`)
  }

  cached(account: string, location: ActivityLocation, file: StoredFile) {
    if (!cacheable(file)) return false
    const data = statSync(this.path(account, location, file), { throwIfNoEntry: false })
    return Boolean(data?.isFile() && Date.now() - data.mtimeMs <= offlineRetentionMs)
  }

  async info(account: string): Promise<Omit<LearningCacheInfo, 'limitMiB'>> {
    const files = await this.entries(account)
    return { files: files.length, bytes: files.reduce((sum, file) => sum + file.size, 0) }
  }

  clear(account: string) {
    rmSync(this.directory(account), { recursive: true, force: true })
  }

  private async entries(account: string) {
    const directory = this.directory(account)
    const names = await readdir(directory).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return []
      throw error
    })
    return (
      await Promise.all(
        names
          .filter((name) => /^[a-f0-9]{64}\.bin$/.test(name))
          .map(async (name) => {
            const path = join(directory, name)
            const info = await stat(path).catch((error: NodeJS.ErrnoException) => {
              if (error.code !== 'ENOENT') throw error
            })
            return info && { path, size: info.size, used: info.atimeMs, modified: info.mtimeMs }
          }),
      )
    ).filter((entry) => entry !== undefined)
  }

  private async trim(account: string, reserved = 0) {
    const limit = this.limit(account) * MiB
    const entries = await this.entries(account)
    let bytes = entries.reduce((sum, entry) => sum + entry.size, reserved)
    for (const entry of entries.sort((a, b) => a.used - b.used)) {
      if (bytes <= limit && Date.now() - entry.modified <= offlineRetentionMs) continue
      await rm(entry.path, { force: true })
      bytes -= entry.size
    }
  }

  async open(
    context: LearningContext,
    location: ActivityLocation,
    file: StoredFile,
    offline: boolean,
    progress: Progress,
  ): Promise<CachedFile> {
    const account = context.account.id
    const saved = this.path(account, location, file)
    if (offline) {
      if (!this.cached(account, location, file)) throw new MoodleError('network')
      const info = await stat(saved)
      const handle = await open(saved, 'r')
      try {
        const prefix = Buffer.alloc(Math.min(1024, info.size))
        await handle.read(prefix, 0, prefix.length, 0)
        await utimes(saved, new Date(), info.mtime)
        context.check()
        return { handle, size: info.size, mime: fileMime(null, file, prefix), cached: true }
      } catch (error) {
        await handle.close()
        throw error
      }
    }

    if (file.size && file.size > maximumFileBytes) throw new MoodleError('file_size')
    const url = new URL(file.url)
    url.searchParams.set('token', context.token)
    const deadline = AbortSignal.timeout(180_000)
    const signal = AbortSignal.any([context.signal, deadline])
    let response: Response
    try {
      const headers =
        this.cached(account, location, file) && file.modified
          ? { 'if-modified-since': new Date(file.modified * 1000).toUTCString() }
          : undefined
      response = await fetch(url, { redirect: 'manual', credentials: 'omit', signal, headers })
    } catch {
      if (context.signal.aborted) throw new MoodleError('cancelled')
      throw new MoodleError(deadline.aborted ? 'timeout' : 'network')
    }
    if (response.status === 304) return this.open(context, location, file, true, progress)
    if (!response.ok || !response.body) {
      await response.body?.cancel()
      if (response.status === 401) throw new MoodleError('expired')
      if (response.status >= 500) throw new MoodleError('network')
      throw new MoodleError('denied')
    }
    const total = Number(response.headers.get('content-length')) || file.size
    if (total && total > maximumFileBytes) {
      await response.body.cancel()
      throw new MoodleError('file_size')
    }

    const directory = this.directory(account)
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    const temporary = join(directory, `${randomUUID()}.part`)
    let bytes = 0
    let prefix = Buffer.alloc(0)
    let notifiedAt = 0
    const inspect = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        bytes += chunk.length
        if (bytes > maximumFileBytes) return callback(new MoodleError('file_size'))
        if (prefix.length < 1024)
          prefix = Buffer.concat([prefix, chunk.subarray(0, 1024 - prefix.length)])
        if (Date.now() - notifiedAt >= 120) {
          notifiedAt = Date.now()
          progress(bytes, total)
        }
        callback(null, chunk)
      },
    })
    try {
      try {
        await pipeline(
          response.body as AsyncIterable<Uint8Array>,
          inspect,
          createWriteStream(temporary, { mode: 0o600, flags: 'wx' }),
          { signal },
        )
      } catch (error) {
        if (error instanceof MoodleError) throw error
        if (context.signal.aborted) throw new MoodleError('cancelled')
        if (deadline.aborted) throw new MoodleError('timeout')
        if (
          error instanceof Error &&
          ['ENOSPC', 'EACCES', 'EROFS'].some((code) => 'code' in error && error.code === code)
        ) {
          throw new MoodleError('storage')
        }
        throw new MoodleError('network')
      }
      context.check()
      if (total && !response.headers.has('content-encoding') && bytes !== total)
        throw new MoodleError('invalid_response')
      const mime = fileMime(response.headers.get('content-type'), file, prefix)
      const retain = cacheable(file) && bytes <= this.limit(account) * MiB
      const handle = await open(temporary, 'r')
      try {
        if (retain) {
          await this.trim(account, bytes)
          context.check()
          await rename(temporary, saved)
          await this.trim(account)
        }
        context.check()
        progress(bytes, bytes)
        return { handle, size: bytes, mime, cached: retain }
      } catch (error) {
        await handle.close()
        throw error
      }
    } finally {
      await rm(temporary, { force: true })
    }
  }

  async saveDownload(
    handle: Awaited<ReturnType<typeof open>>,
    size: number,
    destination: string,
    signal: AbortSignal,
  ) {
    const temporary = `${destination}.${randomUUID()}.part`
    try {
      if (size === 0) {
        const file = await open(temporary, 'wx', 0o600)
        await file.close()
      } else {
        await pipeline(
          handle.createReadStream({ start: 0, end: size - 1, autoClose: false }),
          createWriteStream(temporary, { mode: 0o600, flags: 'wx' }),
          { signal },
        )
      }
      signal.throwIfAborted()
      await rename(temporary, destination)
    } finally {
      await rm(temporary, { force: true })
    }
  }
}
