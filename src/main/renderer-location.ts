export function isTrustedRenderer(source: string, expected: string): boolean {
  try {
    const sender = new URL(source)
    const renderer = new URL(expected)
    return (
      sender.protocol === renderer.protocol &&
      sender.host === renderer.host &&
      sender.pathname === renderer.pathname &&
      sender.search === renderer.search &&
      !sender.username &&
      !sender.password
    )
  } catch {
    return false
  }
}
