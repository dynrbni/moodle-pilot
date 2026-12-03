import { oauthRedirect } from './config'

export function parseOAuthCallback(
  raw: string,
): { code: string } | { cancelled: true } | undefined {
  if (raw.length > 4096 || !raw.startsWith(oauthRedirect + '?')) return
  try {
    const url = new URL(raw)
    if (
      url.protocol !== 'moodlepilot:' ||
      url.hostname !== 'auth' ||
      url.pathname !== '/callback' ||
      url.username ||
      url.password ||
      url.port ||
      url.hash
    )
      return
    const codes = url.searchParams.getAll('code')
    const errors = url.searchParams.getAll('error')
    if (!codes.length && errors.length === 1) return { cancelled: true }
    const [code] = codes
    if (codes.length !== 1 || errors.length || !code || !/^[\w-]{16,512}$/.test(code)) return
    if ([...url.searchParams.keys()].some((key) => key !== 'code')) return
    return { code }
  } catch {
    return undefined
  }
}
