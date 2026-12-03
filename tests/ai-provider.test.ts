import { afterEach, describe, expect, it, vi } from 'vitest'
import { defaultAiSettings } from '../src/shared/ai'
import type { NativeQuestion } from '../src/shared/quiz-workspace'
import { providerUrl, RouterProvider } from '../src/main/services/ai/provider'
import { supportsPractice, validatePracticeAnswer } from '../src/main/services/ai/practice'

afterEach(() => vi.unstubAllGlobals())

describe('9Router', () => {
  it('normalizes provider URLs and requires TLS outside loopback', () => {
    expect(providerUrl('http://localhost:12345/v1/v1/')).toBe('http://localhost:12345/v1')
    expect(providerUrl('https://example.test/router')).toBe('https://example.test/router/v1')
    expect(() => providerUrl('http://example.test')).toThrow('Use HTTPS')
    expect(() => providerUrl('https://secret@example.test')).toThrow('Use HTTPS')
  })

  it('retries catalog rate limits without following redirects or retrying completions', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'retry-after': '0' } }))
      .mockResolvedValueOnce(Response.json({ data: [{ id: 'fixture', reasoning: true }] }))
      .mockResolvedValueOnce(new Response(null, { status: 429 }))
    vi.stubGlobal('fetch', fetcher)
    const provider = new RouterProvider({ ...defaultAiSettings, model: 'fixture' }, 'fixture-key')
    await expect(provider.models()).resolves.toMatchObject([{ id: 'fixture', reasoning: true }])
    await expect(provider.answer('Only JSON.', '{}')).rejects.toThrow('rate limit')
    expect(fetcher).toHaveBeenCalledTimes(3)
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ redirect: 'error', credentials: 'omit' })
  })

  it('normalizes timeout, cancellation and provider errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 401 })))
    const provider = new RouterProvider({ ...defaultAiSettings, model: 'fixture' }, 'fixture-key')
    await expect(provider.models()).rejects.toThrow('rejected the API key')
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url, options: RequestInit) =>
          new Promise((_resolve, reject) => {
            const signal = options.signal
            if (signal?.aborted) reject(signal.reason)
            else signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
          }),
      ),
    )
    const expiringProvider = new RouterProvider(
      { ...defaultAiSettings, timeoutSeconds: 0.01 },
      'fixture-key',
    )
    await expect(expiringProvider.models()).rejects.toThrow('timed out')
    await expect(provider.models(AbortSignal.abort())).rejects.toThrow('cancelled')
  })

  it('recognizes advertised image input without guessing model capabilities', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json({
          data: [
            { id: 'vision', capabilities: { vision: true } },
            { id: 'multimodal', input_modalities: ['text', 'image'] },
            { id: 'unknown' },
            { id: 'disabled-vision', input_modalities: ['image'], capabilities: { vision: false } },
          ],
        }),
      ),
    )
    const provider = new RouterProvider(defaultAiSettings, 'fixture-key')
    await expect(provider.models()).resolves.toMatchObject([
      { id: 'vision', vision: true },
      { id: 'multimodal', vision: true },
      { id: 'unknown', vision: false },
      { id: 'disabled-vision', vision: false },
    ])
  })
})

describe('validated practice answers', () => {
  const question: NativeQuestion = {
    slot: 3,
    number: '3',
    type: 'multichoice',
    html: 'Choose one',
    flagged: false,
    revision: 'x',
    controls: [
      {
        kind: 'radio',
        name: 'q1:3_answer',
        options: [
          { html: 'One', value: '0' },
          { html: 'Two', value: '1' },
        ],
      },
    ],
    values: {},
  }
  it('accepts only valid options for the current question', () => {
    expect(
      validatePracticeAnswer(question, '{"questionId":3,"type":"multichoice","answer":[1]}'),
    ).toEqual({ 'q1:3_answer': '0' })
    expect(() =>
      validatePracticeAnswer(question, '{"questionId":3,"type":"multichoice","answer":[9]}'),
    ).toThrow('unavailable')
    expect(() =>
      validatePracticeAnswer(question, '{"questionId":4,"type":"multichoice","answer":[1]}'),
    ).toThrow('invalid answer')
    expect(() => validatePracticeAnswer(question, 'invalid')).toThrow('invalid answer JSON')
    expect(supportsPractice({ ...question, html: '<img alt="figure">' })).toBe(false)
  })

  it('converts JSON numbers and scalar responses for written fields without guessing units', () => {
    const numeric = {
      ...question,
      slot: 18,
      type: 'numerical',
      controls: [{ kind: 'text' as const, name: 'q18_answer', label: 'Answer' }],
    }
    const written = { ...numeric, slot: 20, type: 'shortanswer' }
    expect(
      validatePracticeAnswer(numeric, '{"questionId":18,"type":"numerical","answer":[2048]}'),
    ).toEqual({ q18_answer: '2048' })
    expect(
      validatePracticeAnswer(numeric, '{"questionId":18,"type":"numerical","answer":[0.25]}'),
    ).toEqual({ q18_answer: '0.25' })
    expect(
      validatePracticeAnswer(written, '{"questionId":20,"type":"shortanswer","answer":12}'),
    ).toEqual({ q18_answer: '12' })
    for (const invalid of ['"2048 KiB"', 'true', '"12 or 13"', '1e309']) {
      expect(() =>
        validatePracticeAnswer(
          numeric,
          '{"questionId":18,"type":"numerical","answer":' + invalid + '}',
        ),
      ).toThrow()
    }
  })
})
