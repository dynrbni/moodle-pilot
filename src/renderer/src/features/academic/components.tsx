import { RefreshCw } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { AcademicSection } from '../../../../shared/academic'
import { Page } from '../../components/page'
import { Button } from '../../components/ui/button'
import { moodleMessages } from '../accounts/accounts'
import { useAcademic, useSync } from './hooks'
import { hasAcademicData } from './status'

type AcademicContext = ReturnType<typeof useAcademic>
const syncTimeFormat = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

export function AcademicPage({
  title,
  leading,
  section,
  search,
  children,
}: {
  title: string
  leading?: ReactNode
  section: AcademicSection
  search?: ComponentProps<typeof Page>['search']
  children: (context: AcademicContext) => ReactNode
}) {
  const context = useAcademic()
  const { data, account, accounts } = context
  const dataset = data.data?.snapshot[section]
  return (
    <Page
      title={title}
      leading={leading}
      search={account && dataset && hasAcademicData(dataset) ? search : undefined}
      actions={account && <SyncBar />}
    >
      {accounts.isPending && (
        <p className="loading-status" role="status">
          Loading Moodle accounts…
        </p>
      )}
      {accounts.isError && (
        <p role="alert" className="notice error-notice">
          {accounts.error.message}
        </p>
      )}
      {accounts.isSuccess && !account && (
        <div className="empty-panel">
          <p>Connect Moodle to view your academic workspace.</p>
          <Button asChild>
            <Link to="/connections">Connect Moodle</Link>
          </Button>
        </div>
      )}
      {account && (
        <>
          {data.isPending && (
            <p className="loading-status" role="status">
              Loading cached Moodle data…
            </p>
          )}
          {data.isError && (
            <p role="alert" className="notice error-notice">
              {data.error.message}
            </p>
          )}
          {dataset?.state === 'pending' && (
            <p className="notice">This section has not synchronized yet.</p>
          )}
          {dataset?.state === 'unsupported' && (
            <p className="notice">Your Moodle account does not expose this API capability.</p>
          )}
          {(dataset?.state === 'error' || dataset?.state === 'partial') && (
            <p role="status" className="notice">
              {dataset.state === 'partial'
                ? 'Partial results · '
                : dataset.updatedAt
                  ? 'Saved data · '
                  : ''}
              {dataset.state === 'partial' && dataset.error === 'denied'
                ? 'Moodle restricted access to some records.'
                : moodleMessages[dataset.error]}
            </p>
          )}
          {hasAcademicData(dataset) && children(context)}
        </>
      )}
    </Page>
  )
}

export function SyncBar() {
  const { account, data } = useAcademic()
  const sync = useSync()
  if (!account) return null
  const status = data.data?.status
  const connected = account.session === 'saved' || account.session === 'temporary'
  const busy = sync.isPending || status === 'syncing'
  const lastAttempt = data.data?.lastAttempt
  const lastSuccess = data.data?.lastSuccessfulSync
  return (
    <div
      className="sync-bar"
      data-status={connected ? (busy ? 'syncing' : status) : 'reauthenticate'}
    >
      <span className="sync-dot" aria-hidden />
      <p
        className="sync-label"
        role="status"
        title={
          [
            lastSuccess && `Last successful sync ${new Date(lastSuccess).toLocaleString()}`,
            lastAttempt && !busy && `Last attempt ${new Date(lastAttempt).toLocaleString()}`,
          ]
            .filter(Boolean)
            .join(' · ') || undefined
        }
      >
        {!connected
          ? 'Moodle sign-in required'
          : busy
            ? 'Synchronizing Moodle…'
            : status === 'offline'
              ? 'Offline · Showing cached data'
              : status === 'partial'
                ? 'Some Moodle data could not update'
                : status === 'synced'
                  ? 'Moodle synchronized'
                  : status === 'error'
                    ? 'Moodle synchronization failed'
                    : 'Ready to synchronize'}
        {!busy && connected && lastSuccess && (
          <time dateTime={new Date(lastSuccess).toISOString()}>
            {' · '}
            {syncTimeFormat.format(lastSuccess)}
          </time>
        )}
      </p>
      {connected ? (
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => sync.mutate(account.id)}
        >
          {busy && <RefreshCw size={13} aria-hidden />}
          {busy ? 'Syncing…' : 'Sync now'}
        </Button>
      ) : (
        <Button asChild variant="outline">
          <Link to="/connections">Manage connection</Link>
        </Button>
      )}
    </div>
  )
}

export function CourseFilter({
  courses,
  value,
  onChange,
}: {
  courses: { id: number; name: string }[]
  value: string
  onChange: (value: string) => void
}) {
  return (
    <label className="filter">
      Course
      <select
        className="field"
        aria-label="Course"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">All courses</option>
        {courses.map((course) => (
          <option key={course.id} value={course.id}>
            {course.name}
          </option>
        ))}
      </select>
    </label>
  )
}
