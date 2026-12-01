import { app, ipcMain, shell } from 'electron'
import { z } from 'zod'
import { accountIdSchema, signInSchema } from '../../shared/account-schemas'
import { accountChannels } from '../../shared/accounts'
import type { AccountResult, Accounts } from '../../shared/accounts'
import { academicChannels } from '../../shared/academic'
import type { AcademicResult, AcademicStatus } from '../../shared/academic'
import { syncSettingsChannels } from '../../shared/sync-settings'
import { appInfoChannel } from '../../shared/desktop'
import { isTrustedRenderer } from '../renderer-location'
import { AccountService } from '../services/moodle/account-service'
import { MoodleError } from '../services/moodle/client'
import {
  readSyncSettings,
  saveSyncSettings,
  syncSettingsSchema,
} from '../services/moodle/sync-settings'
import { Synchronization } from '../services/moodle/synchronization'

export function registerDesktopIpc(rendererUrl: string): Synchronization {
  const accounts = new AccountService()
  const synchronization = new Synchronization(accounts)

  function register<T, R>(channel: string, schema: z.ZodType<T>, handle: (args: T) => R) {
    ipcMain.handle(channel, (event, ...args: unknown[]) => {
      const frame = event.senderFrame
      if (!frame || frame.parent || !isTrustedRenderer(frame.url, rendererUrl)) {
        throw new Error('Invalid desktop sender.')
      }
      const parsed = schema.safeParse(args)
      if (!parsed.success) throw new Error('Invalid desktop request.')
      return handle(parsed.data)
    })
  }

  function account<T>(
    channel: string,
    schema: z.ZodType<T>,
    handle: (args: T) => Accounts | Promise<Accounts>,
  ) {
    register(channel, schema, async (args): Promise<AccountResult> => {
      try {
        return { ok: true, data: await handle(args) }
      } catch (error) {
        return { ok: false, error: error instanceof MoodleError ? error.code : 'storage' }
      }
    })
  }

  const noArgs = z.tuple([])
  const accountId = z.tuple([accountIdSchema])
  register(appInfoChannel, noArgs, () => ({ version: app.getVersion() }))
  account(accountChannels.list, noArgs, () => accounts.list())
  account(accountChannels.signIn, z.tuple([signInSchema]), async ([input]) => {
    const previous = accounts.list().activeId
    const data = await accounts.signIn(input)
    for (const id of new Set([previous, data.activeId])) {
      if (id) await synchronization.cancel(id)
    }
    if (accounts.list().activeId === data.activeId) synchronization.background(true)
    return data
  })
  account(accountChannels.select, accountId, async ([id]) => {
    const previous = accounts.list().activeId
    const data = accounts.select(id)
    if (previous && previous !== id) await synchronization.cancel(previous)
    if (accounts.list().activeId === id) synchronization.background(true)
    return data
  })
  account(accountChannels.check, accountId, ([id]) => accounts.check(id))
  account(accountChannels.signOut, accountId, async ([id]) => {
    const data = accounts.signOut(id)
    await synchronization.cancel(id)
    return data
  })
  account(accountChannels.remove, accountId, async ([id]) => {
    await synchronization.remove(id)
    return accounts.remove(id)
  })

  function academic<T>(
    channel: string,
    schema: z.ZodType<T>,
    action: (args: T) => Promise<AcademicStatus>,
  ) {
    register(channel, schema, async (args): Promise<AcademicResult> => {
      try {
        return { ok: true, data: await action(args) }
      } catch (error) {
        return { ok: false, error: error instanceof MoodleError ? error.code : 'storage' }
      }
    })
  }

  academic(academicChannels.read, accountId, ([id]) => synchronization.current(id))
  academic(academicChannels.sync, accountId, ([id]) => synchronization.sync(id))
  register(syncSettingsChannels.read, noArgs, readSyncSettings)
  register(syncSettingsChannels.write, z.tuple([syncSettingsSchema]), ([settings]) => {
    const saved = saveSyncSettings(settings)
    synchronization.schedule()
    return saved
  })
  register(syncSettingsChannels.clearCache, accountId, async ([id]) => {
    if (accounts.list().activeId !== id) return false
    await synchronization.remove(id)
    return true
  })
  register(academicChannels.online, noArgs, () => synchronization.reconnected())
  register(
    academicChannels.open,
    z.tuple([accountIdSchema, z.enum(['course', 'module']), z.int().positive()]),
    async ([expectedId, kind, id]) => {
      const { activeId, entries } = accounts.list()
      const account = entries.find((entry) => entry.id === activeId)
      if (!account || account.id !== expectedId) return false
      const cached = await synchronization.current(account.id)
      const course = cached.snapshot.courses.items.find((item) => item.id === id)
      if (kind === 'course' && course) {
        await shell.openExternal(`${account.server}/course/view.php?id=${course.id}`)
        return true
      }
      if (kind !== 'module') return false
      const module = cached.snapshot.courses.items
        .flatMap((item) => item.sections ?? [])
        .flatMap(({ modules }) => modules)
        .find((item) => item.id === id)
      if (module && !module.available) return false
      const activity =
        module ??
        cached.snapshot.assignments.items.find((item) => item.moduleId === id) ??
        cached.snapshot.quizzes.items.find((item) => item.moduleId === id)
      if (!activity || (module && !/^[a-z][a-z0-9_]*$/.test(module.type))) return false
      const mod = module?.type ?? ('instructions' in activity ? 'assign' : 'quiz')
      await shell.openExternal(`${account.server}/mod/${mod}/view.php?id=${id}`)
      return true
    },
  )
  return synchronization
}
