import { setTimeout as wait } from 'node:timers/promises'
import { z } from 'zod'
import type { MoodleErrorCode, SignInInput } from '../../../shared/accounts'

export class MoodleError extends Error {
  constructor(
    readonly code: MoodleErrorCode,
    readonly retryAfter?: number,
  ) {
    super(code)
  }
}

const tokenSchema = z.object({ token: z.string().min(1).max(1024) })
const exceptionSchema = z.object({ errorcode: z.string() })
const siteInfoSchema = z.object({
  userid: z.int().positive(),
  username: z.string().min(1),
  fullname: z.string().optional(),
  sitename: z.string().min(1),
  functions: z.array(z.object({ name: z.string() })),
})

export function normalizeMoodleUrl(address: string, allowLocalHttp = false): string {
  let url: URL
  try {
    url = new URL(address.trim())
  } catch {
    throw new MoodleError('invalid_url')
  }

  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (
    (url.protocol !== 'https:' && !(url.protocol === 'http:' && allowLocalHttp && loopback)) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new MoodleError('invalid_url')
  }

  return url.origin + url.pathname.replace(/\/+$/, '')
}

function classifyException(code: string): MoodleErrorCode {
  switch (code) {
    case 'invalidlogin':
    case 'passwordisexpired':
    case 'usernotconfirmed':
    case 'restoredaccountresetpassword':
      return 'credentials'
    case 'invalidtoken':
    case 'invalidkey':
    case 'expiredtoken':
      return 'expired'
    case 'enablewsdescription':
    case 'servicenotavailable':
    case 'wsdisabled':
    case 'sitemaintenance':
      return 'unavailable'
    case 'accessexception':
    case 'webservice_access_exception':
    case 'nopermissions':
    case 'cannotcreatetoken':
      return 'denied'
    default:
      return 'server'
  }
}

function retryDelay(header: string | null): number | undefined {
  if (!header) return
  const milliseconds = /^\d+$/.test(header)
    ? Number(header) * 1000
    : Date.parse(header) - Date.now()
  return Number.isFinite(milliseconds) ? Math.max(0, milliseconds) : undefined
}

interface ReadOptions {
  signal?: AbortSignal
  timeoutMs?: number
  retries?: number
}

export class MoodleClient {
  private readonly base: string

  constructor(server: string, allowLocalHttp = false) {
    this.base = normalizeMoodleUrl(server, allowLocalHttp)
  }

  get server() {
    return this.base
  }

  async signIn(input: Pick<SignInInput, 'username' | 'password'>, signal?: AbortSignal) {
    const { token } = await this.request(
      '/login/token.php',
      { username: input.username, password: input.password, service: 'moodle_mobile_app' },
      tokenSchema,
      { signal },
    )
    return { token, site: await this.getSiteInfo(token, { signal }) }
  }

  getSiteInfo(token: string, options?: ReadOptions) {
    return this.read(token, 'core_webservice_get_site_info', {}, siteInfoSchema, options)
  }

  async read<T>(
    token: string,
    method: string,
    params: Record<string, string>,
    schema: z.ZodType<T>,
    options: ReadOptions = {},
  ): Promise<T> {
    const maxRetries = options.retries ?? 3
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.request(
          '/webservice/rest/server.php',
          { ...params, wstoken: token, wsfunction: method, moodlewsrestformat: 'json' },
          schema,
          options,
        )
      } catch (error) {
        const retryable =
          error instanceof MoodleError &&
          ['network', 'timeout', 'rate_limit'].includes(error.code) &&
          attempt < maxRetries &&
          !options.signal?.aborted &&
          (error.retryAfter ?? 0) <= 30_000
        if (!retryable) throw error
        try {
          await wait(error.retryAfter ?? 350 * 2 ** attempt, undefined, { signal: options.signal })
        } catch {
          throw new MoodleError('cancelled')
        }
      }
    }
  }

  private async request<T>(
    path: string,
    fields: Record<string, string>,
    schema: z.ZodType<T>,
    { timeoutMs = 30_000, signal }: ReadOptions,
  ): Promise<T> {
    const deadline = AbortSignal.timeout(timeoutMs)
    const combined = signal ? AbortSignal.any([deadline, signal]) : deadline
    let response: Response
    let data: unknown
    try {
      response = await fetch(this.base + path, {
        method: 'POST',
        body: new URLSearchParams(fields),
        headers: { accept: 'application/json' },
        signal: combined,
        redirect: 'manual',
        credentials: 'omit',
      })
      if (response.status >= 300 && response.status < 400) throw new MoodleError('redirect')
      if (response.status === 429) {
        throw new MoodleError('rate_limit', retryDelay(response.headers.get('retry-after')))
      }
      if (response.status === 404) throw new MoodleError('unavailable')
      if (response.status === 502 || response.status === 503 || response.status === 504) {
        throw new MoodleError('network', retryDelay(response.headers.get('retry-after')))
      }

      try {
        data = await response.json()
      } catch (error) {
        if (combined.aborted) throw error
        throw new MoodleError(response.status >= 500 ? 'server' : 'invalid_response')
      }
    } catch (error) {
      if (error instanceof MoodleError) throw error
      if (signal?.aborted) throw new MoodleError('cancelled')
      if (deadline.aborted) throw new MoodleError('timeout')
      throw new MoodleError('network')
    }

    const exception = exceptionSchema.safeParse(data)
    if (exception.success) throw new MoodleError(classifyException(exception.data.errorcode))
    if (!response.ok) throw new MoodleError(response.status === 403 ? 'denied' : 'server')

    const parsed = schema.safeParse(data)
    if (!parsed.success) throw new MoodleError('invalid_response')
    return parsed.data
  }
}
