import { aiSettingsInput, isAiConfigured, practiceRequestSchema } from '../../shared/ai'
import type { AiResult, PracticeRunResult } from '../../shared/ai'
import { AiConfigurationStore } from '../services/ai/config'
import { PracticeAi, practiceError } from '../services/ai/practice'
import { app, BrowserWindow, clipboard, ipcMain, shell } from 'electron'
import { z } from 'zod'
import { accountIdSchema, signInSchema } from '../../shared/account-schemas'
import { accountChannels } from '../../shared/accounts'
import type { AccountResult, Accounts } from '../../shared/accounts'
import { academicChannels } from '../../shared/academic'
import type { AcademicResult, AcademicStatus } from '../../shared/academic'
import { diagnosticActions, diagnosticChannels } from '../../shared/diagnostics'
import type { DiagnosticReport, DiagnosticResult } from '../../shared/diagnostics'
import { syncSettingsChannels } from '../../shared/sync-settings'
import { assignmentCommand } from '../../shared/assignment-workspace'
import { NativeAssignments } from '../services/moodle/learning/assignments'
import { quizCommand } from '../../shared/quiz-workspace'
import { NativeQuizzes } from '../services/moodle/learning/quiz'
import { learningChannels } from '../../shared/learning'
import type { LearningResult } from '../../shared/learning'
import { LearningSession } from '../services/moodle/learning/session'
import { LearningResources } from '../services/moodle/learning/resources'
import {
  aiChannels,
  appInfoChannel,
  repositoryUrl,
  windowChannels,
  windowCommands,
} from '../../shared/desktop'
import { isTrustedRenderer } from '../renderer-location'
import { AccountService } from '../services/moodle/account-service'
import { MoodleDiagnostics, textReport } from '../services/moodle/diagnostics'
import { MoodleError, normalizeMoodleUrl } from '../services/moodle/client'
import {
  readSyncSettings,
  saveSyncSettings,
  syncSettingsSchema,
} from '../services/moodle/sync-settings'
import { Synchronization } from '../services/moodle/synchronization'
import { ManagedAi } from '../platform/managed-ai'
import type { PlatformAccess } from '../platform/access'
import { aiPreferences, cloudRequest, loginProvider, platformChannels } from '../../shared/platform'

const noArgs = z.tuple([])

function registerTrusted<T, R>(
  rendererUrl: string,
  channel: string,
  schema: z.ZodType<T>,
  handle: (args: T, event: Electron.IpcMainInvokeEvent) => R,
) {
  ipcMain.handle(channel, (event, ...args: unknown[]) => {
    const frame = event.senderFrame
    if (!frame || frame.parent || !isTrustedRenderer(frame.url, rendererUrl)) {
      throw new Error('Invalid desktop sender.')
    }
    const parsed = schema.safeParse(args)
    if (!parsed.success) throw new Error('Invalid desktop request.')
    return handle(parsed.data, event)
  })
}

export function registerPlatformIpc(rendererUrl: string, access: PlatformAccess) {
  const simpleExamWindows = new WeakSet<BrowserWindow>()
  function register<T, R>(
    channel: string,
    schema: z.ZodType<T>,
    handle: (args: T, event: Electron.IpcMainInvokeEvent) => R,
  ) {
    registerTrusted(rendererUrl, channel, schema, handle)
  }
  register(platformChannels.read, noArgs, () => access.read())
  register(platformChannels.retry, noArgs, () => access.connection())
  register(platformChannels.connect, z.tuple([loginProvider]), ([provider]) =>
    access.startOAuth(provider),
  )
  register(platformChannels.cancel, noArgs, () => access.cancelOAuth())
  register(platformChannels.signOut, noArgs, () => access.signOut())
  register(platformChannels.claim, noArgs, () => access.claim())
  register(platformChannels.update, noArgs, () => access.openUpdate())
  register(appInfoChannel, noArgs, () => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    arch: process.arch,
  }))
  register(windowChannels.read, noArgs, (_args, { sender }) => ({
    fullscreen: BrowserWindow.fromWebContents(sender)?.isFullScreen() ?? false,
    canGoBack: sender.navigationHistory.canGoBack(),
    canGoForward: sender.navigationHistory.canGoForward(),
  }))
  register(windowChannels.run, z.tuple([z.enum(windowCommands)]), ([command], { sender }) => {
    switch (command) {
      case 'back':
        sender.navigationHistory.goBack()
        return
      case 'forward':
        sender.navigationHistory.goForward()
        return
      case 'repository':
        return shell.openExternal(repositoryUrl)
      case 'releases':
        return shell.openExternal(`${repositoryUrl}/releases`)
      case 'prepare-exam': {
        if (!access.ready()) return
        const window = BrowserWindow.fromWebContents(sender)
        if (
          process.platform === 'darwin' &&
          window &&
          !window.isFullScreen() &&
          !window.isSimpleFullScreen()
        ) {
          // Keep HTML fullscreen transitions independent of the macOS Spaces animation.
          window.setSimpleFullScreen(true)
          simpleExamWindows.add(window)
        }
        return
      }
      case 'restore-exam': {
        const window = BrowserWindow.fromWebContents(sender)
        if (window && simpleExamWindows.delete(window)) window.setSimpleFullScreen(false)
        return
      }
    }
  })
}

export function registerDesktopIpc(rendererUrl: string, access: PlatformAccess, directory: string) {
  const channels: string[] = []
  let epoch = 0
  let closed = false
  const ready = () => !closed && access.ready()
  const accounts = new AccountService(directory, ready)
  const learningSession = new LearningSession(accounts)
  const synchronization = new Synchronization(accounts, directory, ready)
  const resources = new LearningResources(
    learningSession,
    () => synchronization.background(true),
    directory,
  )
  const assignments = new NativeAssignments(
    learningSession,
    resources,
    () => synchronization.background(true),
    directory,
  )
  const quizzes = new NativeQuizzes(learningSession, resources, () =>
    synchronization.background(true),
  )
  const aiConfiguration = new AiConfigurationStore(directory)
  const managedAi = new ManagedAi(directory, access, () => isAiConfigured(aiConfiguration.get()))
  const practiceAi = new PracticeAi(quizzes, aiConfiguration, managedAi)
  const diagnostics = new MoodleDiagnostics(accounts, synchronization, directory)

  function register<T, R>(
    channel: string,
    schema: z.ZodType<T>,
    handle: (args: T, event: Electron.IpcMainInvokeEvent) => R,
  ) {
    channels.push(channel)
    registerTrusted(rendererUrl, channel, schema, async (args, event) => {
      if (!ready()) throw new Error('MoodlePilot access required.')
      const current = epoch
      const result = await handle(args, event)
      if (!ready() || current !== epoch) throw new Error('MoodlePilot access changed.')
      return result
    })
  }
  const accountId = z.tuple([accountIdSchema])
  register(platformChannels.dismiss, z.tuple([z.uuid()]), ([id]) => access.dismiss(id))
  register(platformChannels.deleteRequest, noArgs, () => access.requestDeletion())
  register(platformChannels.aiPreferences, noArgs, () => managedAi.preferences())
  register(platformChannels.aiSave, z.tuple([aiPreferences]), ([input]) => managedAi.save(input))
  register(platformChannels.aiCatalog, noArgs, () => managedAi.catalog())
  register(platformChannels.aiRun, z.tuple([cloudRequest]), ([input], { sender }) =>
    managedAi.run(sender.id, input),
  )
  register(platformChannels.aiCancel, z.tuple([z.uuid()]), ([id], { sender }) =>
    managedAi.cancel(sender.id, id),
  )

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

  account(accountChannels.list, noArgs, () => accounts.list())
  account(accountChannels.signIn, z.tuple([signInSchema]), async ([input]) => {
    const previous = accounts.list().activeId
    const data = await accounts.signIn(input)
    for (const id of new Set([previous, data.activeId])) {
      if (id) await Promise.all([synchronization.cancel(id), resources.cancel(id)])
    }
    if (accounts.list().activeId === data.activeId) synchronization.background(true)
    return data
  })
  account(accountChannels.select, accountId, async ([id]) => {
    const previous = accounts.list().activeId
    const data = accounts.select(id)
    if (previous && previous !== id)
      await Promise.all([synchronization.cancel(previous), resources.cancel(previous)])
    if (accounts.list().activeId === id) synchronization.background(true)
    return data
  })
  account(accountChannels.check, accountId, ([id]) => accounts.check(id))
  account(accountChannels.signOut, accountId, async ([id]) => {
    const data = accounts.signOut(id)
    diagnostics.clear(id)
    await Promise.all([synchronization.cancel(id), resources.clear(id, false)])
    return data
  })
  account(accountChannels.remove, accountId, async ([id]) => {
    const data = accounts.remove(id)
    assignments.clear(id)
    await Promise.all([synchronization.remove(id), resources.clear(id, false, false)])
    diagnostics.clear(id)
    return data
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
  register(syncSettingsChannels.read, noArgs, () => readSyncSettings(directory))
  register(syncSettingsChannels.write, z.tuple([syncSettingsSchema]), ([settings]) => {
    const saved = saveSyncSettings(settings, directory)
    synchronization.schedule()
    return saved
  })
  register(syncSettingsChannels.clearCache, accountId, async ([id]) => {
    if (accounts.list().activeId !== id) return false
    await Promise.all([synchronization.remove(id), resources.clear(id)])
    return true
  })
  function diagnostic<T>(
    channel: string,
    schema: z.ZodType<T>,
    action: (args: T) => Promise<DiagnosticReport>,
  ) {
    register(channel, schema, async (args): Promise<DiagnosticResult> => {
      try {
        return { ok: true, data: await action(args) }
      } catch (error) {
        return { ok: false, error: error instanceof MoodleError ? error.code : 'storage' }
      }
    })
  }

  diagnostic(diagnosticChannels.read, accountId, ([id]) => diagnostics.report(id))
  diagnostic(
    diagnosticChannels.run,
    z.tuple([accountIdSchema, z.enum(diagnosticActions)]),
    ([id, action]) => diagnostics.run(id, action),
  )
  diagnostic(diagnosticChannels.copy, accountId, async ([id]) => {
    const report = await diagnostics.report(id)
    clipboard.writeText(textReport(report))
    return report
  })
  register(academicChannels.online, noArgs, () => synchronization.reconnected())
  function learning<T, R>(
    channel: string,
    schema: z.ZodType<T>,
    action: (args: T, event: Electron.IpcMainInvokeEvent) => Promise<R>,
  ) {
    register(channel, schema, async (args, event): Promise<LearningResult<R>> => {
      try {
        return { ok: true, data: await action(args, event) }
      } catch (error) {
        return { ok: false, error: error instanceof MoodleError ? error.code : 'storage' }
      }
    })
  }

  const remoteId = z.int().positive()
  const location = z.object({ courseId: remoteId, moduleId: remoteId }).strict()
  async function aiResult<T>(execute: () => T | Promise<T>): Promise<AiResult<T>> {
    try {
      return { ok: true, data: await execute() }
    } catch (error) {
      return { ok: false, message: practiceError(error) }
    }
  }

  function enforcePersonalAi() {
    const state = access.read()
    if (state.state !== 'READY' || !state.personalAi) throw new Error('Personal AI is disabled.')
  }

  register(aiChannels.get, noArgs, () => aiResult(() => aiConfiguration.get()))
  register(aiChannels.save, z.tuple([aiSettingsInput]), ([input]) =>
    aiResult(() => aiConfiguration.save(input)),
  )
  register(aiChannels.reset, noArgs, () => aiResult(() => aiConfiguration.reset()))
  register(
    aiChannels.models,
    z.tuple([aiSettingsInput, z.boolean().optional()]),
    ([input, force]) =>
      aiResult(() => {
        enforcePersonalAi()
        return aiConfiguration.catalog(input, force)
      }),
  )
  register(aiChannels.cancelModels, noArgs, () => aiConfiguration.cancelCatalog())
  register(aiChannels.test, z.tuple([aiSettingsInput]), ([input]) =>
    aiResult(() => {
      enforcePersonalAi()
      return aiConfiguration.test(input)
    }),
  )
  register(aiChannels.cancel, z.tuple([z.uuid()]), ([request], { sender }) =>
    practiceAi.cancel(sender.id, request),
  )
  register(
    aiChannels.practice,
    z.tuple([accountIdSchema, location, practiceRequestSchema]),
    ([id, target, request], { sender }) =>
      aiResult(async () => {
        if (managedAi.preferences().provider === '9router') enforcePersonalAi()
        const senderId = sender.id
        const result: PracticeRunResult = { total: 0, outcomes: [] }
        const cancel = () => practiceAi.cancel(senderId, request.id)
        sender.once('destroyed', cancel)
        try {
          await practiceAi.run(senderId, id, target, request, (progress) => {
            result.total = progress.total
            if (progress.outcome) result.outcomes.push(progress.outcome)
            if (ready() && !sender.isDestroyed()) sender.send(aiChannels.progress, progress)
          })
          return result
        } finally {
          if (!sender.isDestroyed()) sender.removeListener('destroyed', cancel)
        }
      }),
  )
  register(
    aiChannels.review,
    z.tuple([accountIdSchema, location, remoteId, remoteId]),
    ([id, target, attemptId, slot], { sender }) =>
      aiResult(() => {
        if (managedAi.preferences().provider === '9router') enforcePersonalAi()
        return practiceAi.review(sender.id, id, target, attemptId, slot)
      }),
  )
  const resourceLocation = location.extend({ moduleId: z.int().nonnegative() })
  register(learningChannels.openQuiz, z.tuple([accountIdSchema, remoteId]), ([id, moduleId]) => {
    const state = accounts.list()
    const account = state.activeId === id && state.entries.find((entry) => entry.id === id)
    if (!account) throw new MoodleError('denied')
    const url = new URL(`${normalizeMoodleUrl(account.server, true)}/mod/quiz/view.php`)
    url.searchParams.set('id', String(moduleId))
    return shell.openExternal(url.href)
  })
  learning(
    learningChannels.completion,
    z.tuple([accountIdSchema, location, z.boolean()]),
    ([id, target, complete]) => resources.completion(id, target, complete),
  )
  learning(
    learningChannels.quiz,
    z.tuple([accountIdSchema, location, quizCommand]),
    ([id, target, command]) => quizzes.execute(id, target, command),
  )
  learning(
    learningChannels.assignment,
    z.tuple([accountIdSchema, location, assignmentCommand]),
    ([id, target, command], event) =>
      assignments.execute(id, target, command, (request, received, total) => {
        if (ready() && !event.sender.isDestroyed())
          event.sender.send(learningChannels.progress, request, received, total)
      }),
  )
  const uuid = z.uuid()
  const fileId = z.string().regex(/^[a-f0-9]{64}$/)
  learning(
    learningChannels.activity,
    z.tuple([accountIdSchema, resourceLocation]),
    ([id, target]) => resources.activity(id, target),
  )
  learning(
    learningChannels.chapter,
    z.tuple([accountIdSchema, location, fileId]),
    ([id, target, file]) => resources.chapter(id, target, file),
  )
  learning(
    learningChannels.prepareFile,
    z.tuple([accountIdSchema, resourceLocation, fileId, uuid]),
    ([id, target, file, request], event) =>
      resources.prepare(id, target, file, request, (received, total) => {
        if (ready() && !event.sender.isDestroyed())
          event.sender.send(learningChannels.progress, request, received, total)
      }),
  )
  learning(
    learningChannels.readFile,
    z.tuple([
      accountIdSchema,
      uuid,
      z.int().nonnegative(),
      z
        .int()
        .min(1)
        .max(1024 * 1024),
    ]),
    ([id, ticket, offset, length]) => resources.read(id, ticket, offset, length),
  )
  learning(learningChannels.download, z.tuple([accountIdSchema, uuid]), ([id, ticket]) =>
    resources.download(id, ticket),
  )
  learning(
    learningChannels.cache,
    z.tuple([accountIdSchema, z.int().min(0).max(4096).optional()]),
    ([id, limit]) => resources.cacheInfo(id, limit),
  )
  learning(learningChannels.clear, accountId, ([id]) => resources.clear(id))
  register(learningChannels.cancel, z.tuple([accountIdSchema, uuid]), ([id, request]) => {
    resources.cancelRequest(id, request)
    assignments.cancel(id, request)
  })
  register(learningChannels.release, z.tuple([accountIdSchema, uuid]), ([id, ticket]) =>
    resources.release(id, ticket),
  )
  function pauseAi() {
    practiceAi.pause()
    aiConfiguration.cancelCatalog()
    managedAi.pause()
  }

  function pause() {
    epoch++
    synchronization.pause()
    resources.pause()
    pauseAi()
  }

  return {
    start: () => synchronization.background(true),
    pauseAi,
    pause,
    dispose() {
      closed = true
      pause()
      for (const channel of channels) ipcMain.removeHandler(channel)
      void synchronization.dispose().catch(() => {})
    },
  }
}
