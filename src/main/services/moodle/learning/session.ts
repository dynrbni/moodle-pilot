import type { z } from 'zod'
import type { AccountService } from '../account-service'
import { MoodleError } from '../client'

export class LearningSession {
  private readonly controllers = new Map<string, AbortController>()

  constructor(private readonly accounts: AccountService) {}

  requireActive(id: string) {
    if (this.accounts.list().activeId !== id) throw new MoodleError('cancelled')
  }

  requireConnected(id: string) {
    this.requireActive(id)
    this.accounts.session(id)
  }

  pause() {
    for (const controller of this.controllers.values()) controller.abort()
    this.controllers.clear()
  }

  cancel(id: string) {
    this.controllers.get(id)?.abort()
    this.controllers.delete(id)
  }

  async run<T>(id: string, work: (context: LearningContext) => Promise<T>, signal?: AbortSignal) {
    this.requireActive(id)
    const { account, client, token } = this.accounts.session(id)
    let controller = this.controllers.get(id)
    if (!controller) {
      controller = new AbortController()
      this.controllers.set(id, controller)
    }
    const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal
    const check = () => {
      if (combined.aborted) throw new MoodleError('cancelled')
      this.requireActive(id)
    }
    try {
      let dateOffset = 0
      const context: LearningContext = {
        account,
        token,
        signal: combined,
        check,
        now: () => (Date.now() + dateOffset) / 1000,
        call: (method, fields, schema) => {
          check()
          if (!account.capabilities.includes(method)) throw new MoodleError('unsupported')
          return client.read(token, method, fields, schema, {
            signal: combined,
            retries: 0,
            onServerDate: (date) => {
              dateOffset = date + 1000 - Date.now()
            },
          })
        },
      }
      const result = await work(context)
      check()
      return result
    } catch (error) {
      if (error instanceof MoodleError && error.code === 'expired') {
        this.accounts.expire(id, token)
        this.cancel(id)
      }
      throw error
    }
  }
}

export interface LearningContext {
  account: ReturnType<AccountService['session']>['account']
  token: string
  signal: AbortSignal
  check(): void
  now(): number
  call<T>(method: string, fields: Record<string, string>, schema: z.ZodType<T>): Promise<T>
}
