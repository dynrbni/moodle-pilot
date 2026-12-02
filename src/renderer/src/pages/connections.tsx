import { PageSkeleton } from '../components/loading'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { diagnosticsPath } from '../features/accounts/diagnostics-route'
import { notify } from '../notifications'
import type { AccountResult, Accounts, SignInInput } from '../../../shared/accounts'
import { Page } from '../components/page'
import { Button } from '../components/ui/button'
import { accountsKey, unwrapAccounts, useAccounts } from '../features/accounts/accounts'
import { SignInForm } from '../features/accounts/sign-in-form'

type AccountEntry = Accounts['entries'][number]
type Dialog = { kind: 'connect' } | { kind: 'reconnect' | 'remove'; account: AccountEntry }

const sessionLabels: Record<AccountEntry['session'], string> = {
  saved: 'Signed in',
  temporary: 'Signed in for this session',
  signed_out: 'Signed out',
  unavailable: 'Credential storage unavailable',
}

export default function Connections() {
  const accounts = useAccounts()
  const queryClient = useQueryClient()
  const [dialog, setDialog] = useState<Dialog>()
  const lastError = useRef<HTMLParagraphElement>(null)
  const mutation = useMutation({
    mutationFn: async ({ run }: { run: () => Promise<AccountResult>; message: string }) =>
      unwrapAccounts(await run()),
    onSuccess: async (data, { message }) => {
      await queryClient.cancelQueries({ queryKey: accountsKey })
      queryClient.setQueryData(accountsKey, data)
      setDialog(undefined)
      notify('success', message)
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: accountsKey })
      requestAnimationFrame(() => lastError.current?.focus())
    },
    gcTime: 0,
    networkMode: 'always',
  })
  const busy = mutation.isPending

  function open(next: Dialog) {
    mutation.reset()
    setDialog(next)
  }

  function close() {
    mutation.reset()
    setDialog(undefined)
  }

  function signIn(input: SignInInput) {
    // Redact the mutable argument retained by the mutation cache after IPC has cloned it.
    mutation.mutate({
      run: () => {
        const pending = window.moodlePilot.signIn(input)
        input.password = ''
        return pending
      },
      message: 'Moodle account connected.',
    })
  }

  return (
    <Page title="Account">
      {mutation.isError && (
        <p className="notice error-notice" role="alert" tabIndex={-1} ref={lastError}>
          {mutation.error.message}
        </p>
      )}
      {accounts.isPending && <PageSkeleton kind="accounts" />}
      {accounts.isError && (
        <div className="notice error-notice" role="alert">
          <p>{accounts.error.message}</p>
          <Button type="button" variant="outline" onClick={() => void accounts.refetch()}>
            Retry
          </Button>
        </div>
      )}
      {accounts.data && (
        <>
          <div className="group-heading account-list-heading">
            <h2>Moodle accounts</h2>
            <Button
              type="button"
              onClick={() => open({ kind: 'connect' })}
              disabled={busy || dialog?.kind === 'connect'}
            >
              <Plus size={16} aria-hidden /> Add Moodle account
            </Button>
          </div>
          {(dialog?.kind === 'connect' || dialog?.kind === 'reconnect') && (
            <SignInForm
              key={dialog.kind === 'reconnect' ? dialog.account.id : 'new'}
              account={dialog.kind === 'reconnect' ? dialog.account : undefined}
              busy={busy}
              onSubmit={signIn}
              onCancel={close}
            />
          )}
          {dialog?.kind === 'remove' && (
            <section className="connection-panel" aria-labelledby="remove-title">
              <h2 id="remove-title">Remove {dialog.account.displayName}?</h2>
              <p>This removes the account and its stored credential from MoodlePilot.</p>
              <div className="form-actions">
                <Button type="button" variant="outline" disabled={busy} onClick={close}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    mutation.mutate({
                      run: async () => {
                        const removed = await window.moodlePilot.removeAccount(dialog.account.id)
                        if (removed.ok) {
                          const prefix = `moodlepilot:learning:${dialog.account.id}:`
                          for (const key of Object.keys(localStorage))
                            if (key.startsWith(prefix)) localStorage.removeItem(key)
                        }
                        return removed
                      },
                      message: 'Moodle account removed.',
                    })
                  }
                >
                  Remove account
                </Button>
              </div>
            </section>
          )}
          {accounts.data.entries.length === 0 && !dialog && (
            <p className="notice">Connect a Moodle account to add it to your workspace.</p>
          )}
          <ul className="account-list group-list" aria-label="Saved Moodle accounts">
            {accounts.data.entries.map((account) => {
              const active = accounts.data.activeId === account.id
              const connected = account.session === 'saved' || account.session === 'temporary'
              return (
                <li key={account.id} className="account-row">
                  <div className="account-heading">
                    <span className="avatar-initial" aria-hidden>
                      {Array.from(account.displayName)[0]?.toLocaleUpperCase()}
                    </span>
                    <div className="account-identity">
                      <h3>{account.displayName}</h3>
                      <p>
                        {account.institution} · {account.server}
                      </p>
                    </div>
                    <span className="account-status" data-connected={active && connected}>
                      {active ? 'Active · ' : ''}
                      {sessionLabels[account.session]}
                    </span>
                    <div className="form-actions account-actions">
                      {!active && (
                        <Button
                          type="button"
                          variant="outline"
                          disabled={busy}
                          onClick={() =>
                            mutation.mutate({
                              run: () => window.moodlePilot.selectAccount(account.id),
                              message: 'Active Moodle account changed.',
                            })
                          }
                        >
                          Use account
                        </Button>
                      )}
                      {connected ? (
                        <>
                          <Button asChild variant="outline">
                            <Link to={`${diagnosticsPath}?account=${account.id}&test=connection`}>
                              Test connection
                            </Link>
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            disabled={busy}
                            onClick={() =>
                              mutation.mutate({
                                run: () => window.moodlePilot.checkAccount(account.id),
                                message: 'Moodle authentication verified.',
                              })
                            }
                          >
                            Test authentication
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            disabled={busy}
                            onClick={() =>
                              mutation.mutate({
                                run: () => window.moodlePilot.signOut(account.id),
                                message: 'Signed out of MoodlePilot.',
                              })
                            }
                          >
                            Sign out
                          </Button>
                        </>
                      ) : (
                        <Button
                          type="button"
                          variant="outline"
                          disabled={busy}
                          onClick={() => open({ kind: 'reconnect', account })}
                        >
                          Reconnect
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => open({ kind: 'remove', account })}
                      >
                        Remove
                      </Button>
                    </div>
                  </div>
                  <details>
                    <summary>API capabilities ({account.capabilities.length})</summary>
                    {account.capabilities.length === 0 ? (
                      <p>Moodle has reported no API functions for this account.</p>
                    ) : (
                      <ul>
                        {account.capabilities.map((capability) => (
                          <li key={capability}>
                            <code>{capability}</code>
                          </li>
                        ))}
                      </ul>
                    )}
                  </details>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </Page>
  )
}
