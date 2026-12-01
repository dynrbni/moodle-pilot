import { RefreshCw } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { AcademicSection } from '../../../../shared/academic'
import { Page } from '../../components/page'
import { Button } from '../../components/ui/button'
import { moodleMessages } from '../accounts/accounts'
import { useAcademic, useSync } from './hooks'

type AcademicContext = ReturnType<typeof useAcademic>

export function AcademicPage({
  title,
  section,
  children,
}: {
  title: string
  section: AcademicSection
  children: (context: AcademicContext) => ReactNode
}) {
  const context = useAcademic()
  const { data, account, accounts } = context
  const dataset = data.data?.snapshot[section]
  return (
    <Page title={title}>
      {accounts.isPending && <p role="status">Loading Moodle accounts…</p>}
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
          <SyncBar />
          {data.isPending && <p role="status">Loading cached Moodle data…</p>}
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
          {dataset &&
            (dataset.state === 'ready' ||
              dataset.state === 'partial' ||
              (dataset.state === 'error' && dataset.updatedAt !== undefined)) &&
            children(context)}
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
    <div className="sync-bar">
      <p role="status">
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
        {lastSuccess && (
          <small>Last successful sync {new Date(lastSuccess).toLocaleString()}</small>
        )}
        {lastAttempt && !busy && (
          <small>Last attempt {new Date(lastAttempt).toLocaleString()}</small>
        )}
      </p>
      {connected ? (
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => sync.mutate(account.id)}
        >
          <RefreshCw size={15} aria-hidden /> Sync now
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
