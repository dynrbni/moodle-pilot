import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, ChevronUp } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { notify } from '../../notifications'
import type { Accounts } from '../../../../shared/accounts'
import { accountsKey, unwrapAccounts } from './accounts'

type Entry = Accounts['entries'][number]

export function AccountSwitcher({
  active,
  entries,
  collapsed,
}: {
  active: Entry
  entries: Entry[]
  collapsed: boolean
}) {
  const queryClient = useQueryClient()
  const popup = useRef<HTMLDivElement>(null)
  function close() {
    if (popup.current?.matches(':popover-open')) popup.current.hidePopover()
  }
  useLayoutEffect(() => {
    if (collapsed) close()
  }, [collapsed])

  const selection = useMutation({
    mutationFn: async (id: string) => unwrapAccounts(await window.moodlePilot.selectAccount(id)),
    onSuccess: async (data) => {
      await queryClient.cancelQueries({ queryKey: accountsKey })
      queryClient.setQueryData(accountsKey, data)
      close()
      notify('success', 'Active Moodle account changed.')
    },
    onError: (error) => notify('error', error.message),
    networkMode: 'always',
  })

  return (
    <>
      <button
        type="button"
        className="sidebar-account"
        popoverTarget="sidebar-account-popup"
        aria-label={`Switch Moodle account, current account ${active.displayName}`}
      >
        <AccountLabel account={active} />
        <ChevronUp className="sidebar-account-chevron" size={14} aria-hidden />
      </button>
      <div
        ref={popup}
        id="sidebar-account-popup"
        className="account-popup"
        popover="auto"
        aria-label="Moodle accounts"
        role="group"
      >
        {entries.map((entry) => (
          <button
            key={entry.id}
            type="button"
            aria-current={entry.id === active.id ? 'true' : undefined}
            disabled={selection.isPending}
            onClick={() => {
              if (entry.id === active.id) close()
              else selection.mutate(entry.id)
            }}
          >
            <AccountLabel
              account={entry}
              showServer={entries.some(
                (other) =>
                  other.id !== entry.id &&
                  other.displayName === entry.displayName &&
                  other.institution === entry.institution,
              )}
            />
            {entry.id === active.id && (
              <Check size={15} className="account-popup-check" aria-hidden />
            )}
          </button>
        ))}
        <Link to="/connections" onClick={close}>
          Manage accounts
        </Link>
      </div>
    </>
  )
}

function AccountLabel({ account, showServer }: { account: Entry; showServer?: boolean }) {
  return (
    <>
      <span className="avatar-initial" aria-hidden>
        {Array.from(account.displayName)[0]?.toLocaleUpperCase()}
      </span>
      <span className="sidebar-account-text">
        <strong>{account.displayName}</strong>
        <small>{account.institution}</small>
        {showServer && <small>{new URL(account.server).host}</small>}
      </span>
    </>
  )
}
