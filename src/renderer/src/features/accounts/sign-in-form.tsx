import { LoadingStatus } from '../../components/loading'
import type { FormEvent } from 'react'
import type { Account, SignInInput } from '../../../../shared/accounts'
import { Button } from '../../components/ui/button'

export function SignInForm({
  account,
  busy,
  onSubmit,
  onCancel,
}: {
  account?: Account
  busy: boolean
  onSubmit: (input: SignInInput) => void
  onCancel: () => void
}) {
  const localHttp = account?.server.startsWith('http://') ?? false

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const values = new FormData(form)
    const password = String(values.get('password') ?? '')
    const passwordField = form.elements.namedItem('password')
    if (passwordField instanceof HTMLInputElement) passwordField.value = ''
    onSubmit({
      server: String(values.get('server') ?? ''),
      username: String(values.get('username') ?? ''),
      password,
      allowLocalHttp: account ? localHttp : values.has('local-http'),
      reauthenticateId: account?.id,
    })
  }

  return (
    <form className="connection-panel sign-in" onSubmit={submit} aria-labelledby="sign-in-title">
      <h2 id="sign-in-title">
        {account ? 'Reconnect Moodle account' : 'Connect a Moodle account'}
      </h2>
      <p>Moodle Mobile Web Services must be enabled on your site.</p>
      <div className="form-fields">
        <label>
          Moodle server URL
          <input
            className="field"
            name="server"
            type="url"
            placeholder="https://moodle.example.edu"
            defaultValue={account?.server}
            maxLength={2048}
            readOnly={Boolean(account)}
            required
          />
        </label>
        <label>
          Username
          <input
            className="field"
            name="username"
            autoComplete="username"
            defaultValue={account?.username}
            maxLength={255}
            required
          />
        </label>
        <label>
          Password
          <input
            className="field"
            name="password"
            type="password"
            autoComplete="current-password"
            maxLength={4096}
            required
          />
        </label>
      </div>
      {!account && (
        <label className="checkbox-label">
          <input type="checkbox" name="local-http" />
          Allow HTTP for local Moodle development
        </label>
      )}
      <div className="form-actions">
        <Button type="submit" loading={busy}>
          Sign in
        </Button>
        {account && busy && <LoadingStatus>Reconnecting to Moodle…</LoadingStatus>}
        <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
