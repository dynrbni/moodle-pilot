import { ErrorToast } from '../../components/error-toast'
import { LoadingStatus } from '../../components/loading'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Bell, RefreshCw } from 'lucide-react'
import { notify } from '../../notifications'
import type { SyncSettings } from '../../../../shared/sync-settings'
import { Button } from '../../components/ui/button'
import { SettingsPanel } from '../../components/settings-panel'
import { academicKey } from './hooks'

const fields = [
  {
    name: 'interval',
    label: 'Sync interval in minutes',
    unit: 'min',
    min: 2,
    max: 120,
    key: 'intervalMinutes',
  },
  {
    name: 'timeout',
    label: 'Request timeout in seconds',
    unit: 'sec',
    min: 5,
    max: 120,
    key: 'timeoutSeconds',
  },
  {
    name: 'retries',
    label: 'Maximum read retries',
    unit: 'tries',
    min: 0,
    max: 5,
    key: 'readRetries',
  },
] as const

export function SynchronizationSettings() {
  const queryClient = useQueryClient()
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

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    update.mutate({
      automatic: values.has('automatic'),
      deadlineNotifications: values.has('notifications'),
      intervalMinutes: Number(values.get('interval')),
      timeoutSeconds: Number(values.get('timeout')),
      readRetries: Number(values.get('retries')),
    })
  }

  const saved = settings.data
  return (
    <form className="preferences-layout" onSubmit={submit}>
      <SettingsPanel
        id="settings-sync"
        title="Sync & data"
        description="How often Moodle data refreshes in the background."
        icon={<RefreshCw size={17} />}
      >
        {settings.isPending && (
          <div className="preferences-body">
            <LoadingStatus>Loading synchronization settings…</LoadingStatus>
          </div>
        )}
        {settings.isError && (
          <div className="preferences-body">
            <ErrorToast message="Synchronization settings could not load." />
            <Button type="button" variant="outline" onClick={() => void settings.refetch()}>
              Retry
            </Button>
          </div>
        )}
        {saved && (
          <>
            <label className="preferences-row">
              <span>
                <strong>Automatic synchronization</strong>
                <small>Refresh Moodle data while the app is open.</small>
              </span>
              <input
                className="toggle"
                name="automatic"
                type="checkbox"
                defaultChecked={saved.automatic}
              />
            </label>
            <div className="preferences-fields">
              {fields.map(({ name, label, key, unit, min, max }) => (
                <label key={name}>
                  <span>{label}</span>
                  <span className="ai-config-unit-field">
                    <input
                      name={name}
                      className="learning-field"
                      type="number"
                      required
                      min={min}
                      max={max}
                      defaultValue={saved[key]}
                    />
                    <small aria-hidden>{unit}</small>
                  </span>
                </label>
              ))}
            </div>
          </>
        )}
      </SettingsPanel>
      {saved && (
        <SettingsPanel
          id="settings-notifications"
          title="Notifications"
          description="Desktop alerts for Moodle deadlines."
          icon={<Bell size={17} />}
        >
          <label className="preferences-row">
            <span>
              <strong>Deadline reminders</strong>
              <small>Get notified when an assignment or quiz is due soon.</small>
            </span>
            <input
              className="toggle"
              name="notifications"
              type="checkbox"
              defaultChecked={saved.deadlineNotifications}
            />
          </label>
          <div className="preferences-footer">
            <span className="muted">Preferences are saved on this device.</span>
            <Button type="submit" loading={update.isPending}>
              Save synchronization settings
            </Button>
            {update.isError && (
              <ErrorToast message="Synchronization settings could not be saved." />
            )}
          </div>
        </SettingsPanel>
      )}
    </form>
  )
}

export function AcademicCacheActions({ account }: { account: string }) {
  const queryClient = useQueryClient()
  const [confirm, setConfirm] = useState(false)
  const clear = useMutation({
    mutationFn: async () => {
      if (!(await window.moodlePilot.clearAcademicCache(account)))
        throw new Error('Account changed.')
    },
    onSuccess: () => {
      setConfirm(false)
      void queryClient.invalidateQueries({ queryKey: academicKey })
      notify('success', 'Saved academic data cleared.')
    },
  })
  return (
    <>
      {confirm ? (
        <>
          <p>Clear the active account’s saved Moodle data?</p>
          <Button type="button" variant="ghost" onClick={() => setConfirm(false)}>
            Cancel
          </Button>
          <Button type="button" loading={clear.isPending} onClick={() => clear.mutate()}>
            Clear saved data
          </Button>
        </>
      ) : (
        <Button type="button" variant="outline" onClick={() => setConfirm(true)}>
          Clear academic cache
        </Button>
      )}
      {clear.isError && <ErrorToast message="Saved data could not be cleared." />}
    </>
  )
}
