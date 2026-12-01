import { describe, expect, it } from 'vitest'
import { isTrustedRenderer } from '../src/main/renderer-location'

describe('renderer IPC sender', () => {
  const renderer = 'file:///app/index.html'

  it('accepts the application document and its hash-routed pages', () => {
    expect(isTrustedRenderer(renderer, renderer)).toBe(true)
    expect(isTrustedRenderer(renderer + '#/courses', renderer)).toBe(true)
  })

  it.each(['', 'file:///app/other.html', 'file:///app/index.html?other', 'https://example.test'])(
    'rejects a different or invalid document (%s)',
    (source) => expect(isTrustedRenderer(source, renderer)).toBe(false),
  )

  it('checks the development origin as well as its path', () => {
    expect(isTrustedRenderer('http://localhost:5174/', 'http://localhost:5173/')).toBe(false)
  })
})
