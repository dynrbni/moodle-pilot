import { ErrorToast } from '../../components/error-toast'
import { LoadingStatus, Skeleton } from '../../components/loading'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { notify } from '../../notifications'
import type { SyncSettings } from '../../../../shared/sync-settings'
import { Button } from '../../components/ui/button'
import { useAccounts } from '../accounts/accounts'
import { academicKey } from './hooks'

export function SynchronizationSettings({
  theme,
  children,
}: {
  theme: ReactNode
  children: ReactNode
}) {
  const queryClient = useQueryClient()
  const accounts = useAccounts()
  const id = accounts.data?.activeId
  const [confirm, setConfirm] = useState(false)
  const queryKey = ['sync-settings']
  const settings = useQuery({
    queryKey,
    queryFn: () => window.moodlePilot.getSyncSettings(),
    retry: false,
  })
  const update = useMutation({
    mutationFn: (value: SyncSettings) => window.moodlePilot.saveSyncSettings(value),
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKey, saved)
      notify('success', 'Synchronization preferences saved.')
    },
  })
  const clear = useMutation({
    mutationFn: async (accountId: string) => {
      if (!(await window.moodlePilot.clearAcademicCache(accountId)))
        throw new Error('Account changed.')
    },
    onSuccess: () => {
      setConfirm(false)
      void queryClient.invalidateQueries({ queryKey: academicKey })
      notify('success', 'Saved academic data cleared.')
    },
  })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    update.mutate({
      automatic: fields.has('automatic'),
      deadlineNotifications: fields.has('notifications'),
      intervalMinutes: Number(fields.get('interval')),
      timeoutSeconds: Number(fields.get('timeout')),
      readRetries: Number(fields.get('retries')),
    })
  }

  return (
    <>
      <form onSubmit={submit}>
        <section className="settings-section settings-primary" aria-label="Workspace preferences">
          {theme}
          {settings.data && (
            <>
              <label className="setting-row">
                <span>
                  Automatic synchronization
                  <small>Every {settings.data.intervalMinutes} minutes</small>
                </span>
                <input
                  className="toggle"
                  name="automatic"
                  type="checkbox"
                  defaultChecked={settings.data.automatic}
                />
              </label>
              <label className="setting-row">
                Deadline reminders
                <input
                  className="toggle"
                  name="notifications"
                  type="checkbox"
                  defaultChecked={settings.data.deadlineNotifications}
                />
              </label>
            </>
          )}
          {children}
        </section>
        <section className="settings-section sync-settings" aria-labelledby="sync-settings-title">
          <h2 id="sync-settings-title">Synchronization</h2>
          {settings.isPending && (
            <div className="skeleton-lines" aria-busy="true">
              <span className="sr-only" role="status">
                Loading synchronization settings…
              </span>
              <Skeleton size="control" width="22ch" />
            </div>
          )}
          {settings.isError && <ErrorToast message="Synchronization settings could not load." />}
          {update.isPending && <LoadingStatus>Saving preferences…</LoadingStatus>}
          {update.isError && <ErrorToast message="Synchronization settings could not be saved." />}
          {settings.data && (
            <>
              <label className="setting-row">
                Sync interval in minutes
                <input
                  name="interval"
                  className="field"
                  type="number"
                  min={2}
                  max={120}
                  defaultValue={settings.data.intervalMinutes}
                  required
                />
              </label>
              <label className="setting-row">
                Request timeout in seconds
                <input
                  name="timeout"
                  className="field"
                  type="number"
                  min={5}
                  max={120}
                  defaultValue={settings.data.timeoutSeconds}
                  required
                />
              </label>
              <label className="setting-row">
                Maximum read retries
                <input
                  name="retries"
                  className="field"
                  type="number"
                  min={0}
                  max={5}
                  defaultValue={settings.data.readRetries}
                  required
                />
              </label>
              <Button className="save-settings" type="submit" loading={update.isPending}>
                Save synchronization settings
              </Button>
            </>
          )}
        </section>
      </form>
      {id && (
        <div className="form-actions">
          {confirm ? (
            <>
              <p>Clear the active account’s saved Moodle data?</p>
              <Button type="button" variant="ghost" onClick={() => setConfirm(false)}>
                Cancel
              </Button>
              <Button type="button" disabled={clear.isPending} onClick={() => clear.mutate(id)}>
                Clear saved data
              </Button>
            </>
          ) : (
            <Button type="button" variant="outline" onClick={() => setConfirm(true)}>
              Clear academic cache
            </Button>
          )}
          {clear.isError && <ErrorToast message="Saved data could not be cleared." />}
        </div>
      )}
    </>
  )
}
