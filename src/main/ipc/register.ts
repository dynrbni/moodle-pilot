import { aiSettingsInput, practiceRequestSchema } from '../../shared/ai'
import type { AiResult, PracticeRunResult } from '../../shared/ai'
import { AiConfigurationStore } from '../services/ai/config'
import { PracticeAi, practiceError } from '../services/ai/practice'
import { app, BrowserWindow, clipboard, ipcMain, shell } from 'electron'
import type { WebContents } from 'electron'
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

export function registerDesktopIpc(rendererUrl: string): Synchronization {
  const accounts = new AccountService()
  const learningSession = new LearningSession(accounts)
  const synchronization = new Synchronization(accounts)
  const resources = new LearningResources(learningSession, () => synchronization.background(true))
  const assignments = new NativeAssignments(learningSession, resources, () =>
    synchronization.background(true),
  )
  const quizzes = new NativeQuizzes(learningSession, resources, () =>
    synchronization.background(true),
  )
  const aiConfiguration = new AiConfigurationStore()
  const practiceAi = new PracticeAi(quizzes, aiConfiguration)
  const diagnostics = new MoodleDiagnostics(accounts, synchronization)
  const simpleExamWindows = new WeakSet<BrowserWindow>()

  function register<T, R>(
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
  register(syncSettingsChannels.read, noArgs, readSyncSettings)
  register(syncSettingsChannels.write, z.tuple([syncSettingsSchema]), ([settings]) => {
    const saved = saveSyncSettings(settings)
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

  register(aiChannels.get, noArgs, () => aiResult(() => aiConfiguration.get()))
  register(aiChannels.save, z.tuple([aiSettingsInput]), ([input]) =>
    aiResult(() => aiConfiguration.save(input)),
  )
  register(aiChannels.reset, noArgs, () => aiResult(() => aiConfiguration.reset()))
  register(
    aiChannels.models,
    z.tuple([aiSettingsInput, z.boolean().optional()]),
    ([input, force]) => aiResult(() => aiConfiguration.catalog(input, force)),
  )
  register(aiChannels.cancelModels, noArgs, () => aiConfiguration.cancelCatalog())
  register(aiChannels.test, z.tuple([aiSettingsInput]), ([input]) =>
    aiResult(() => aiConfiguration.test(input)),
  )
  register(aiChannels.cancel, z.tuple([z.uuid()]), ([request], { sender }) =>
    practiceAi.cancel(sender.id, request),
  )
  async function isQuizFullscreen(
    sender: WebContents,
    target: { courseId: number; moduleId: number },
  ) {
    if (sender.isDestroyed()) return false
    const selector = `[data-quiz-exam][data-course="${target.courseId}"][data-module="${target.moduleId}"]`
    const fullscreen = await sender
      .executeJavaScriptInIsolatedWorld(1004, [
        { code: 'document.fullscreenElement?.matches(' + JSON.stringify(selector) + ') === true' },
      ])
      .catch(() => false)
    return fullscreen === true
  }

  register(
    aiChannels.practice,
    z.tuple([accountIdSchema, location, practiceRequestSchema]),
    ([id, target, request], { sender }) =>
      aiResult(async () => {
        const senderId = sender.id
        const result: PracticeRunResult = { total: 0, outcomes: [] }
        const cancel = () => practiceAi.cancel(senderId, request.id)
        sender.once('destroyed', cancel)
        sender.on('leave-html-full-screen', cancel)
        try {
          await practiceAi.run(
            senderId,
            id,
            target,
            request,
            () => isQuizFullscreen(sender, target),
            (progress) => {
              result.total = progress.total
              if (progress.outcome) result.outcomes.push(progress.outcome)
              if (!sender.isDestroyed()) sender.send(aiChannels.progress, progress)
            },
          )
          return result
        } finally {
          if (!sender.isDestroyed()) {
            sender.removeListener('destroyed', cancel)
            sender.removeListener('leave-html-full-screen', cancel)
          }
        }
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
    ([id, target, command], { sender }) =>
      quizzes.execute(id, target, command, () => isQuizFullscreen(sender, target)),
  )
  learning(
    learningChannels.assignment,
    z.tuple([accountIdSchema, location, assignmentCommand]),
    ([id, target, command], event) =>
      assignments.execute(id, target, command, (request, received, total) => {
        if (!event.sender.isDestroyed())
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
        if (!event.sender.isDestroyed())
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
  return synchronization
}
