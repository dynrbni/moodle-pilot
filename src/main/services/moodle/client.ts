import { setTimeout as wait } from 'node:timers/promises'
import { z } from 'zod'
import { flag, optionalText, remoteId, timestamp } from './response-values'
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
const exceptionSchema = z.union([
  z.object({
    errorcode: z.string().min(1),
    exception: z.string().optional(),
    message: z.unknown().optional(),
  }),
  z.object({
    exception: z.string().min(1),
    errorcode: z.string().optional(),
    message: z.unknown().optional(),
  }),
])
const siteInfoSchema = z.object({
  userid: remoteId,
  username: z.string().min(1),
  fullname: optionalText,
  sitename: z.string().min(1),
  functions: z.array(z.object({ name: z.string().min(1) })),
  version: z
    .union([z.string(), z.number()])
    .nullish()
    .transform((value) => (value == null ? undefined : String(value))),
  release: optionalText,
  uploadfiles: flag,
  downloadfiles: flag,
  usermaxuploadfilesize: timestamp,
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

function classifyException(
  code: string | undefined,
  exception: string | undefined,
): MoodleErrorCode {
  if (exception?.split('\\').at(-1) === 'required_capability_exception') return 'denied'
  if (exception === 'invalid_parameter_exception') return 'invalid_parameters'
  if (exception === 'invalid_response_exception') return 'response_schema'

  switch (code) {
    case 'invalidlogin':
    case 'passwordisexpired':
    case 'usernotconfirmed':
    case 'restoredaccountresetpassword':
      return 'credentials'
    case 'passworderror':
      return 'quiz_password'
    case 'notyourattempt':
    case 'noreview':
    case 'noreviewattempt':
    case 'attemptclosed':
    case 'attemptalreadyclosed':
    case 'stateoverdue':
    case 'attempterror':
    case 'errorcoursecontextnotvalid':
    case 'Out of sequence access':
      return 'denied'
    case 'submissionoutofsequencefriendlymessage':
      return 'conflict'
    case 'invalidtoken':
    case 'invalidkey':
    case 'expiredtoken':
      return 'expired'
    case 'invalidparameter':
      return 'invalid_parameters'
    case 'invalidresponse':
      return 'response_schema'
    case 'wsfunctionnotavailable':
    case 'nosuchfunction':
    case 'invalidfunction':
      return 'unsupported'
    case 'unsupportedversion':
      return 'unsupported_version'
    case 'enablewsdescription':
    case 'servicenotavailable':
    case 'wsdisabled':
      return 'unavailable'
    case 'accessexception':
    case 'webservice_access_exception':
    case 'nopermission':
    case 'nopermissions':
    case 'notavailable':
    case 'requireloginerror':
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
  onServerDate?: (date: number) => void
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
    { timeoutMs = 30_000, signal, onServerDate }: ReadOptions,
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
      const date = response.headers.get('date')
      if (date && Number.isFinite(Date.parse(date))) onServerDate?.(Date.parse(date))
      if (response.status >= 300 && response.status < 400) throw new MoodleError('redirect')
      if (response.status === 429) {
        throw new MoodleError('rate_limit', retryDelay(response.headers.get('retry-after')))
      }

      if (response.status === 502 || response.status === 503 || response.status === 504) {
        throw new MoodleError('network', retryDelay(response.headers.get('retry-after')))
      }

      try {
        data = await response.json()
      } catch (error) {
        if (combined.aborted) throw error
        if (response.status === 403) throw new MoodleError('denied')
        if (response.status === 404) throw new MoodleError('unavailable')
        throw new MoodleError(response.status >= 500 ? 'server' : 'invalid_response')
      }
    } catch (error) {
      if (error instanceof MoodleError) throw error
      if (signal?.aborted) throw new MoodleError('cancelled')
      if (deadline.aborted) throw new MoodleError('timeout')
      throw new MoodleError('network')
    }

    const exception = exceptionSchema.safeParse(data)
    if (exception.success) {
      const { errorcode, exception: kind, message } = exception.data
      // Some Moodle releases embed SEB instructions in a plain-text access field.
      if (
        fields.wsfunction === 'mod_quiz_get_quiz_access_information' &&
        errorcode === 'invalidresponse' &&
        typeof message === 'string' &&
        message.includes('preventaccessreasons =>') &&
        message.includes('/mod/quiz/accessrule/seb/config.php?')
      ) {
        throw new MoodleError('quiz_seb_required')
      }
      throw new MoodleError(classifyException(errorcode, kind))
    }
    if (!response.ok) {
      if (response.status === 403) throw new MoodleError('denied')
      if (response.status === 404) throw new MoodleError('unavailable')
      throw new MoodleError('server')
    }

    const parsed = schema.safeParse(data)
    if (!parsed.success) throw new MoodleError('response_schema')
    return parsed.data
  }
}
