import { app, ipcMain } from 'electron'
import { z } from 'zod'
import { accountIdSchema, signInSchema } from '../../shared/account-schemas'
import { accountChannels } from '../../shared/accounts'
import type { AccountResult, Accounts } from '../../shared/accounts'
import { appInfoChannel } from '../../shared/desktop'
import { isTrustedRenderer } from '../renderer-location'
import { AccountService } from '../services/moodle/account-service'
import { MoodleError } from '../services/moodle/client'

export function registerDesktopIpc(rendererUrl: string): void {
  const accounts = new AccountService()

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
  account(accountChannels.signIn, z.tuple([signInSchema]), ([input]) => accounts.signIn(input))
  account(accountChannels.select, accountId, ([id]) => accounts.select(id))
  account(accountChannels.check, accountId, ([id]) => accounts.check(id))
  account(accountChannels.signOut, accountId, ([id]) => accounts.signOut(id))
  account(accountChannels.remove, accountId, ([id]) => accounts.remove(id))
}
