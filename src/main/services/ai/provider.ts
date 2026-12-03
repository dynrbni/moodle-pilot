import { setTimeout as wait } from 'node:timers/promises'
import { z } from 'zod'
import type { AiModel, AiSettings } from '../../../shared/ai'

export class AiError extends Error {
  constructor(
    message: string,
    readonly throttled = false,
  ) {
    super(message)
  }
}

const catalog = z.object({
  data: z
    .array(
      z.object({
        id: z
          .string()
          .min(1)
          .max(256)
          .refine((id) => Boolean(id.trim()) && !/\p{Cc}/u.test(id)),
        name: z.string().trim().min(1).max(256).optional().catch(undefined),
        display_name: z.string().trim().min(1).max(256).optional().catch(undefined),
        provider: z.string().trim().min(1).max(128).optional().catch(undefined),
        owned_by: z.string().trim().min(1).max(128).optional().catch(undefined),
        enabled: z.boolean().optional().catch(undefined),
        available: z.boolean().optional().catch(undefined),
        reasoning: z.boolean().optional().catch(undefined),
        capabilities: z
          .union([
            z.object({ reasoning: z.boolean().optional(), vision: z.boolean().optional() }),
            z.array(z.string()),
          ])
          .nullish()
          .catch(undefined),
        input_modalities: z.array(z.string()).optional().catch(undefined),
      }),
    )
    .max(10000),
})
const completion = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().max(30000) }) })).min(1),
  usage: z.object({ total_tokens: z.int().nonnegative() }).nullish().catch(undefined),
})

export function providerUrl(value: string) {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new AiError('Enter a valid 9Router URL.')
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (
    (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new AiError('Use HTTPS for remote 9Router URLs or HTTP on loopback.')
  const root = url.pathname.replace(/\/+$/, '').replace(/(?:\/v1)+$/u, '')
  return url.origin + root + '/v1'
}

export type AiPrompt =
  string | ({ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } })[]

export interface AiProvider {
  models(signal?: AbortSignal): Promise<AiModel[]>
  answer(
    instructions: string,
    input: AiPrompt,
    signal?: AbortSignal,
  ): Promise<{ content: string; tokens?: number }>
}

export class RouterProvider implements AiProvider {
  constructor(
    private readonly settings: AiSettings,
    private readonly key: string,
  ) {}

  async models(signal?: AbortSignal) {
    const parsed = catalog.safeParse(await this.request('models', undefined, signal))
    if (!parsed.success) throw new AiError('9Router returned an invalid model list.')
    const models = new Map<string, AiModel>()
    const disabled = new Set<string>()
    for (const model of parsed.data.data) {
      if (model.enabled === false || model.available === false) {
        disabled.add(model.id)
        continue
      }
      const separator = model.id.indexOf('/')
      models.set(model.id, {
        id: model.id,
        name: model.display_name ?? model.name ?? model.id,
        provider:
          model.provider ??
          model.owned_by ??
          (separator > 0 ? model.id.slice(0, separator) : undefined),
        reasoning: Array.isArray(model.capabilities)
          ? model.capabilities.includes('reasoning')
          : (model.capabilities?.reasoning ?? model.reasoning ?? false),
        vision:
          (Array.isArray(model.capabilities)
            ? model.capabilities.includes('vision')
            : model.capabilities?.vision) ??
          model.input_modalities?.includes('image') ??
          false,
      })
    }
    return [...models.values()].filter(({ id }) => !disabled.has(id))
  }

  async answer(instructions: string, input: AiPrompt, signal?: AbortSignal) {
    if (!this.settings.model) throw new AiError('Select a 9Router model in AI Configuration.')
    const style = {
      fast: 'Return the shortest valid answer.',
      balanced: 'Check your answer for accuracy.',
      deep: 'Check assumptions and verify the final answer.',
    }[this.settings.reasoning]
    const parsed = completion.safeParse(
      await this.request(
        'chat/completions',
        {
          model: this.settings.model,
          stream: false,
          ...(this.settings.outputTokens === undefined
            ? {}
            : { max_tokens: this.settings.outputTokens }),
          messages: [
            { role: 'system', content: instructions + ' ' + style },
            { role: 'user', content: input },
          ],
        },
        signal,
      ),
    )
    if (!parsed.success) throw new AiError('The model returned an unsupported response.')
    const first = parsed.data.choices[0]
    if (!first) throw new AiError('The model returned an empty answer.')
    return { content: first.message.content, tokens: parsed.data.usage?.total_tokens }
  }

  private async request(path: string, body?: unknown, signal?: AbortSignal): Promise<unknown> {
    const timeout = AbortSignal.timeout(this.settings.timeoutSeconds * 1000)
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
    try {
      for (let attempt = 0; ; attempt++) {
        const response = await fetch(providerUrl(this.settings.baseUrl) + '/' + path, {
          method: body ? 'POST' : 'GET',
          headers: { authorization: 'Bearer ' + this.key, 'content-type': 'application/json' },
          body: body ? JSON.stringify(body) : undefined,
          signal: combined,
          redirect: 'error',
          credentials: 'omit',
        })
        if (response.ok) {
          if (Number(response.headers.get('content-length')) > 2_000_000)
            throw new AiError('9Router returned an oversized response.')
          const raw = await response.text()
          if (raw.length > 2_000_000) throw new AiError('9Router returned an oversized response.')
          try {
            return JSON.parse(raw)
          } catch {
            throw new AiError('9Router returned invalid JSON.')
          }
        }
        await response.body?.cancel()
        if (response.status === 429 && !body && attempt === 0) {
          const delay = response.headers.get('retry-after')
          const seconds = delay === null ? 0.25 : /^\d+(\.\d+)?$/u.test(delay) ? Number(delay) : 4
          if (seconds <= 3) {
            await wait(seconds * 1000, undefined, { signal: combined })
            continue
          }
        }
        if (response.status === 401 || response.status === 403)
          throw new AiError('9Router rejected the API key.')
        if (response.status === 404)
          throw new AiError(
            body
              ? 'The selected 9Router model is unavailable.'
              : 'This 9Router model catalog is unavailable.',
          )
        if (response.status === 429)
          throw new AiError('9Router rate limit reached. Try again later.', true)
        if (response.status === 402) throw new AiError('9Router quota is exhausted.', true)
        if (response.status === 400 || response.status === 422)
          throw new AiError('The 9Router model rejected these settings.')
        throw new AiError('9Router could not complete the request.')
      }
    } catch (error) {
      if (signal?.aborted) throw new AiError('AI processing cancelled.')
      if (timeout.aborted) throw new AiError('The 9Router request timed out.')
      if (error instanceof AiError) throw error
      throw new AiError('Could not reach 9Router. Check the Base URL.')
    }
  }
}
